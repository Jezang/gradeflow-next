import type {Firestore} from 'firebase-admin/firestore';
import {parseStudentProjectionWork,validStudentProjectionId,validStudentProjectionLabel} from './student-projection-document.ts';
import {viewingWindowStatus,viewingWindowPath} from './student-viewing-window.ts';
import {publishedStudentSummary} from './student-published-results.ts';
import type {StudentLoginVerifier} from './student-sign-in.ts';

export async function readVerifiedStudentScores(db:Firestore,proof:Pick<StudentLoginVerifier,'uid'|'version'>,clock=Date.now){
 if(!validStudentProjectionId(proof.uid)||! /^[a-f0-9]{32}$/.test(proof.version))return null;
 return db.runTransaction(async tx=>{
  const [config,window,binding]=await tx.getAll(db.doc('portalConfig/student'),db.doc(viewingWindowPath),db.doc('studentPortalBindings/'+proof.uid));
  const schedule=viewingWindowStatus(window.data(),clock());
  const sid=binding.get('studentId');
  if(config.get('enabled')!==true||schedule.state!=='open'||schedule.closesAt===null||binding.get('active')!==true||binding.get('uid')!==proof.uid||binding.get('credentialVersion')!==proof.version||!validStudentProjectionId(sid))return null;
  const [owner,student]=await tx.getAll(db.doc('studentPortalOwners/'+sid),db.doc('students/'+sid));
  if(owner.get('uid')!==proof.uid||owner.get('studentId')!==sid||student.get('active')!==true)return null;
  const terms=await tx.get(db.collection('studentPortalViews/'+proof.uid+'/terms').limit(13));
  if(terms.size>12)throw Error('Too many terms');
  const results=[];
  let total=0;
  for(const term of terms.docs){
   const label=term.get('label');
   if(!validStudentProjectionId(term.id)||!validStudentProjectionLabel(label))throw Error('Invalid term');
   const snap=await tx.get(term.ref.collection('works').limit(451));
   total+=snap.size;
   if(snap.size>450||total>1000)throw Error('Too many works');
   const works=snap.docs.map(doc=>parseStudentProjectionWork(doc.id,doc.data()!));
   results.push({id:term.id,label,summary:publishedStudentSummary(works),works:works.map(({id,title,course,subjectName,score,maxScore,submitted,attendance,deadline,revisionDeadline})=>({id,title,subject:subjectName??course,score,maxScore,submitted,...(attendance&&{attendance}),deadline,revisionDeadline}))});
  }
  const now=clock();
  if(now>=schedule.closesAt)return null;
  return {expiresAt:Math.min(schedule.closesAt,now+5*60_000),terms:results.sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}))};
 },{readOnly:true});
}
