import {collection,doc,getDocFromServer,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {defaultAssessmentSelection,type AssessmentSelection} from './assessment-review.ts';
import {presetFromStored,presetWritePlan,type StoredPreset} from './assessment-preset.ts';
function reference(db:Firestore,cid:string){if(!cid||cid.includes('/')||cid==='.'||cid==='..')throw Error('รหัสรายวิชาไม่ถูกต้อง');return doc(db,'teachingAssignments',cid,'assessmentSettings','preset')}
export async function loadPreset(db:Firestore,cid:string){
 const snap=await getDocFromServer(reference(db,cid));
 if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)throw Error('ข้อมูลจากเซิร์ฟเวอร์ยังไม่พร้อม');
 if(!snap.exists())return {revision:0,selection:defaultAssessmentSelection()};
 const d=snap.data();if(d.courseId!==cid||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('ข้อมูลแม่แบบไม่ถูกต้อง');
 return {revision:d.revision as number,selection:presetFromStored(d.values as StoredPreset)};
}
export async function savePreset(db:Firestore,cid:string,actor:string,expectedRevision:number,selection:AssessmentSelection){
 if(!actor)throw Error('กรุณาเข้าสู่ระบบ');
 const ref=reference(db,cid),audit=doc(collection(ref,'history'));
 return runTransaction(db,async tx=>{
  const snap=await tx.get(ref),d=snap.data();
  if(snap.exists()&&(!d||d.courseId!==cid))throw Error('รายวิชาไม่ตรงกัน');
  const plan=presetWritePlan(snap.exists()?{revision:d!.revision,values:d!.values}:null,expectedRevision,selection);
  if(plan.kind==='unchanged')return {revision:plan.revision,changed:false};
  const record={courseId:cid,values:plan.values,revision:plan.revision,updatedBy:actor,updatedAt:serverTimestamp()};
  if(plan.kind==='create')tx.set(ref,record);
  else{tx.set(ref,{...record,auditId:audit.id});tx.set(audit,{before:plan.before,after:plan.values,revision:plan.revision,actor,at:serverTimestamp()})}
  return {revision:plan.revision,changed:true};
 });
}
