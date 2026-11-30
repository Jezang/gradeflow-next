import type {Firestore,DocumentReference,Query} from 'firebase-admin/firestore';
import {staffGradeLookupEnabled,staffTrialEnabled} from './student-staff-results.ts';
import {validStudentProjectionId,validStudentProjectionLabel} from './student-projection-document.ts';
import {viewingWindowPath,viewingWindowStatus} from './student-viewing-window.ts';
import {adminSourceAdapter} from './student-admin-source-adapter.ts';
import {readStudentProjectionSource} from './student-projection-source.ts';
import {planStudentProjection} from './student-projection-plan.ts';
import {publishedStudentSummary} from './student-published-results.ts';
import {readStaffHall} from './student-staff-hall.ts';
export function schoolGoogleEnabled(env:NodeJS.ProcessEnv){
 return staffTrialEnabled(env)||(staffGradeLookupEnabled(env)&&env.VERCEL_ENV==='production'&&env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED==='true'&&env.STUDENT_SCHOOL_GOOGLE_PRODUCTION_ENABLED==='true');
}
// School-confirmed format: three-digit school prefix followed by the five-digit student code.
function schoolEmail(email:unknown):string|null{
 return typeof email==='string'&&/^(?:[0-9]{3})?[0-9]{5}@spw\.ac\.th$/i.test(email)?email.toLowerCase():null;
}
export function schoolStudentNumber(email:unknown):string|null{
 const verified=schoolEmail(email);
 return verified?verified.split('@')[0].slice(-5):null;
}
type VerifiedGoogleToken={uid:unknown;email?:unknown;email_verified?:unknown;firebase?:{sign_in_provider?:unknown;identities?:Record<string,unknown>}};
type CurrentGoogleUser={uid:unknown;email?:unknown;emailVerified?:unknown;disabled?:unknown;providerData?:readonly {providerId:string;uid:string;email?:string}[]};
export function verifiedSchoolNumber(token:VerifiedGoogleToken,user:CurrentGoogleUser):string|null{
 const number=schoolStudentNumber(token.email),email=schoolEmail(token.email),identities=token.firebase?.identities?.['google.com'];
 if(!number||!validStudentProjectionId(token.uid)||user.uid!==token.uid||token.email_verified!==true||token.firebase?.sign_in_provider!=='google.com'||user.disabled!==false||user.emailVerified!==true||schoolEmail(user.email)!==email||!Array.isArray(identities)||!user.providerData?.some(p=>p.providerId==='google.com'&&identities.includes(p.uid)&&schoolEmail(p.email)===email))return null;
 return number;
}
export async function readSchoolGoogleResults(db:Firestore,number:string,termId?:string,statusOnly=false,clock=Date.now,ranksOnly=false,previewAdminUid?:string){
 if((previewAdminUid!==undefined&&!validStudentProjectionId(previewAdminUid))||!/^[0-9]{5}$/.test(number)||(termId!==undefined&&!validStudentProjectionId(termId))||(statusOnly&&termId!==undefined)||(ranksOnly&&(statusOnly||termId===undefined)))return null;
 return db.runTransaction(async tx=>{
  if(previewAdminUid!==undefined){const profile=await tx.get(db.doc('profiles/'+previewAdminUid));if(profile.get('active')!==true||!['admin','super_admin'].includes(profile.get('role')))return null;}
  const [config,window]=await tx.getAll(db.doc('portalConfig/student'),db.doc(viewingWindowPath));
  const schedule=viewingWindowStatus(window.data(),clock());
  if(config.get('enabled')!==true||schedule.state!=='open'||schedule.closesAt===null)return null;
  const expiresAt=schedule.closesAt;
  const students=await tx.get(db.collection('students').where('code','==',number).limit(2));
  if(students.size!==1||students.docs[0].get('active')!==true||!validStudentProjectionId(students.docs[0].id))return null;
  const studentId=students.docs[0].id;
  if(statusOnly)return clock()<expiresAt?{expiresAt}:null;
  let terms:{id:string;label:string}[]|undefined;
  if(termId===undefined){
   const all=await tx.get(db.collection('terms').limit(101));if(all.size>100)throw Error('Too many terms');
   terms=all.docs.map(d=>{const label=d.get('name');if(!validStudentProjectionId(d.id)||!validStudentProjectionLabel(label))throw Error('Invalid term');return {id:d.id,label}}).sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}));
   termId=terms[0]?.id;
   if(!termId)return clock()<expiresAt?{terms,selectedTerm:'',initialResult:null,expiresAt}:null;
  }
  const term=await tx.get(db.doc('terms/'+termId));if(!term.exists)return null;
  if(ranksOnly){const hall=await readStaffHall(db,tx,studentId,termId);return clock()<expiresAt?{hall,expiresAt}:null;}
  const source=adminSourceAdapter(db,{getDocument:ref=>tx.get(ref as DocumentReference),getDocuments:refs=>tx.getAll(...refs as DocumentReference[]),getQuery:query=>tx.get(query as unknown as Query)});
  const result=await readStudentProjectionSource(source,studentId,termId),works=planStudentProjection(studentId,termId,result.rows);
  if(clock()>=expiresAt)return null;
  const dates=new Map(result.rows.map(row=>[row.id,row.recordedAt]));
  const output={summary:publishedStudentSummary(works),works:works.map(({id,title,course,subjectName,score,maxScore,submitted,attendance,deadline,revisionDeadline})=>({id,title,subject:subjectName??course,subjectId:course,score,maxScore,submitted,deadline,revisionDeadline,recordedAt:dates.get(id),...(attendance?{attendance}:{})})),standings:null,expiresAt};
  return terms?{terms,selectedTerm:termId,initialResult:output,expiresAt}:output;
 },{readOnly:true});
}
