import {collection,doc,getDocFromServer,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {defaultGradingProfile,gradingProfileFromStored,gradingProfileWritePlan,type StoredGradingProfile,type GradingProfile} from './grading-profile.ts';
function reference(db:Firestore,cid:string){if(!cid||cid.includes('/')||cid==='.'||cid==='..')throw Error('รหัสรายวิชาไม่ถูกต้อง');return doc(db,'teachingAssignments',cid,'gradingSettings','profile')}
export async function loadGradingProfile(db:Firestore,cid:string){
 const snap=await getDocFromServer(reference(db,cid));
 if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)throw Error('ข้อมูลจากเซิร์ฟเวอร์ยังไม่พร้อม');
 if(!snap.exists())return {revision:0,profile:defaultGradingProfile()};
 const d=snap.data();if(d.courseId!==cid||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('ข้อมูลเกณฑ์ไม่ถูกต้อง');
 return {revision:d.revision as number,profile:gradingProfileFromStored(d.values as StoredGradingProfile)};
}
export async function saveGradingProfile(db:Firestore,cid:string,actor:string,expectedRevision:number,profile:GradingProfile){
 if(!actor)throw Error('กรุณาเข้าสู่ระบบ');
 const ref=reference(db,cid),audit=doc(collection(ref,'history'));
 return runTransaction(db,async tx=>{
  const snap=await tx.get(ref),d=snap.data();
  if(snap.exists()&&(!d||d.courseId!==cid))throw Error('รายวิชาไม่ตรงกัน');
  const plan=gradingProfileWritePlan(snap.exists()?{revision:d!.revision,values:d!.values}:null,expectedRevision,profile);
  if(plan.kind==='unchanged')return {revision:plan.revision,changed:false};
  const record={courseId:cid,values:plan.values,revision:plan.revision,updatedBy:actor,updatedAt:serverTimestamp()};
  if(plan.kind==='create')tx.set(ref,record);
  else{tx.set(ref,{...record,auditId:audit.id});tx.set(audit,{before:plan.before,after:plan.values,revision:plan.revision,actor,at:serverTimestamp()})}
  return {revision:plan.revision,changed:true};
 });
}
