import {collection,doc,getDocFromServer,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {assessmentFromStored,assessmentWritePlan,type StoredAssessment} from './assessment-persistence.ts';
import {blankAssessment,type AssessmentDraft} from './assessment-review.ts';
function checkId(id:string){if(typeof id!=='string'||!id||id.length>1500||id.includes('/')||id==='.'||id==='..')throw Error('รหัสภายในระบบไม่ถูกต้อง');}
function reference(db:Firestore,cid:string,sid:string){checkId(cid);checkId(sid);return doc(db,'teachingAssignments',cid,'qualitativeAssessments',sid)}
export async function loadAssessment(db:Firestore,cid:string,sid:string){
 const snap=await getDocFromServer(reference(db,cid,sid));
 if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)throw Error('ข้อมูลจากเซิร์ฟเวอร์ยังไม่พร้อม');
 if(!snap.exists())return {revision:0,draft:blankAssessment()};
 const d=snap.data();if(d.studentId!==sid||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('ข้อมูลผลประเมินไม่ถูกต้อง');
 return {revision:d.revision as number,draft:assessmentFromStored(d.values as StoredAssessment)};
}
/** caller supplies canonical roster document ID, authenticated actor, and loaded revision.
 * Firestore rules enforce active course, student and staff authorization. */
export async function saveAssessment(db:Firestore,cid:string,sid:string,actor:string,expectedRevision:number,draft:AssessmentDraft){
 checkId(actor);const ref=reference(db,cid,sid),audit=doc(collection(ref,'history'));
 return runTransaction(db,async tx=>{
  const snap=await tx.get(ref),d=snap.data();
  if(snap.exists()&&(!d||d.studentId!==sid))throw Error('ข้อมูลนักเรียนไม่ตรงกัน');
  const plan=assessmentWritePlan(snap.exists()?{revision:d!.revision,values:d!.values}:null,expectedRevision,draft);
  if(plan.kind==='unchanged')return {revision:plan.revision,changed:false};
  const record={studentId:sid,values:plan.values,revision:plan.revision,updatedBy:actor,updatedAt:serverTimestamp()};
  if(plan.kind==='create')tx.set(ref,record);
  else{tx.set(ref,{...record,auditId:audit.id});tx.set(audit,{before:plan.before,after:plan.values,revision:plan.revision,actor,at:serverTimestamp()})}
  return {revision:plan.revision,changed:true};
 });
}
