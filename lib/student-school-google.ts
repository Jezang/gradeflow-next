import type {Firestore} from 'firebase-admin/firestore';
import {staffGradeLookupEnabled,staffTrialEnabled} from './student-staff-results.ts';
import {parseStudentProjectionWork,validStudentProjectionId,validStudentProjectionLabel} from './student-projection-document.ts';
import {viewingWindowPath,viewingWindowStatus} from './student-viewing-window.ts';
import {publishedStudentSummary} from './student-published-results.ts';
export function schoolGoogleEnabled(env:NodeJS.ProcessEnv){
 return staffTrialEnabled(env)||(staffGradeLookupEnabled(env)&&env.VERCEL_ENV==='production'&&env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED==='true'&&env.STUDENT_SCHOOL_GOOGLE_PRODUCTION_ENABLED==='true');
}
// Match the canonical five-digit roster number without dropping any prefix.
function schoolEmail(email:unknown):string|null{
 return typeof email==='string'&&/^[0-9]{5}@spw\.ac\.th$/i.test(email)?email.toLowerCase():null;
}
export function schoolStudentNumber(email:unknown):string|null{
 const verified=schoolEmail(email);
 return verified?verified.split('@')[0]:null;
}
type VerifiedGoogleToken={uid:unknown;email?:unknown;email_verified?:unknown;firebase?:{sign_in_provider?:unknown;identities?:Record<string,unknown>}};
type CurrentGoogleUser={uid:unknown;email?:unknown;emailVerified?:unknown;disabled?:unknown;providerData?:readonly {providerId:string;uid:string;email?:string}[]};
export function verifiedSchoolNumber(token:VerifiedGoogleToken,user:CurrentGoogleUser):string|null{
 const number=schoolStudentNumber(token.email),email=schoolEmail(token.email),identities=token.firebase?.identities?.['google.com'];
 if(!number||!validStudentProjectionId(token.uid)||user.uid!==token.uid||token.email_verified!==true||token.firebase?.sign_in_provider!=='google.com'||user.disabled!==false||user.emailVerified!==true||schoolEmail(user.email)!==email||!Array.isArray(identities)||!user.providerData?.some(p=>p.providerId==='google.com'&&identities.includes(p.uid)&&schoolEmail(p.email)===email))return null;
 return number;
}
export async function readSchoolGoogleResults(db:Firestore,number:string,termId?:string,statusOnly=false,clock=Date.now){
 if(!/^[0-9]{5}$/.test(number)||(termId!==undefined&&!validStudentProjectionId(termId)))return null;
 return db.runTransaction(async tx=>{
  const [config,window]=await tx.getAll(db.doc('portalConfig/student'),db.doc(viewingWindowPath));
  const schedule=viewingWindowStatus(window.data(),clock());
  if(config.get('enabled')!==true||schedule.state!=='open'||schedule.closesAt===null)return null;
  const expiresAt=schedule.closesAt;
  const students=await tx.get(db.collection('students').where('code','==',number).limit(2));
  if(students.size!==1||students.docs[0].get('active')!==true||!validStudentProjectionId(students.docs[0].id))return null;
  const studentId=students.docs[0].id;
  const owner=await tx.get(db.doc('studentPortalOwners/'+studentId));
  const uid=owner.get('uid');
  if(owner.get('studentId')!==studentId||!validStudentProjectionId(uid))return null;
  const binding=await tx.get(db.doc('studentPortalBindings/'+uid));
  if(binding.get('active')!==true||binding.get('uid')!==uid||binding.get('studentId')!==studentId)return null;
  const publications=db.collection('studentPortalViews/'+uid+'/terms');
  let terms:{id:string;label:string}[]|undefined;
  if(termId===undefined){
   const all=await tx.get(publications.limit(101));
   if(all.size>100)throw Error('Too many published terms');
   terms=all.docs.map(term=>{
    const label=term.get('label');
    if(!validStudentProjectionId(term.id)||!validStudentProjectionLabel(label))throw Error('Invalid published term');
    return {id:term.id,label};
   }).sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}));
   termId=terms[0]?.id;
   if(!termId)return !statusOnly&&clock()<expiresAt?{terms,selectedTerm:'',initialResult:null,expiresAt}:null;
  }
  const term=await tx.get(publications.doc(termId));
  if(!term.exists)return null;
  if(statusOnly)return clock()<expiresAt?{expiresAt}:null;
  const published=await tx.get(term.ref.collection('works').limit(451));
  if(published.size>450)throw Error('Too many published works');
  const works=published.docs.map(work=>parseStudentProjectionWork(work.id,work.data()));
  if(clock()>=expiresAt)return null;
  const output={summary:publishedStudentSummary(works),works:works.map(({id,title,course,subjectName,score,maxScore,submitted,attendance,deadline,revisionDeadline})=>({id,title,subject:subjectName??course,subjectId:course,score,maxScore,submitted,deadline,revisionDeadline,...(attendance?{attendance}:{})})),standings:null,expiresAt};
  return terms?{terms,selectedTerm:termId,initialResult:output,expiresAt}:output;
 },{readOnly:true});
}
