import {collection,doc,getDocFromServer,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {validateWorkCategory,workCategoryWritePlan,type WorkCategory} from './assignment-memory.ts';
function reference(db:Firestore,cid:string,wid:string){for(const id of [cid,wid])if(!id||id.includes('/')||id==='.'||id==='..')throw Error('รหัสงานไม่ถูกต้อง');return doc(db,'teachingAssignments',cid,'assignmentCategories',wid)}
export async function loadWorkCategory(db:Firestore,cid:string,wid:string){
 const snap=await getDocFromServer(reference(db,cid,wid));
 if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)throw Error('ข้อมูลจากเซิร์ฟเวอร์ยังไม่พร้อม');
 if(!snap.exists())return {revision:0,category:null as WorkCategory};
 const d=snap.data();if(d.workId!==wid||!Number.isSafeInteger(d.revision)||d.revision<1)throw Error('ข้อมูลเกณฑ์ไม่ถูกต้อง');
 return {revision:d.revision as number,category:validateWorkCategory(d.values?.category)};
}
export async function saveWorkCategory(db:Firestore,cid:string,wid:string,actor:string,expectedRevision:number,category:WorkCategory){
 if(!actor)throw Error('กรุณาเข้าสู่ระบบ');
 const ref=reference(db,cid,wid),audit=doc(collection(ref,'history'));
 return runTransaction(db,async tx=>{
  const snap=await tx.get(ref),d=snap.data();
  if(snap.exists()&&(!d||d.workId!==wid))throw Error('รายวิชาไม่ตรงกัน');
  const plan=workCategoryWritePlan(snap.exists()?{revision:d!.revision,values:d!.values}:null,expectedRevision,category);
  if(plan.kind==='unchanged')return {revision:plan.revision,changed:false};
  const record={workId:wid,values:plan.values,revision:plan.revision,updatedBy:actor,updatedAt:serverTimestamp()};
  if(plan.kind==='create')tx.set(ref,record);
  else{tx.set(ref,{...record,auditId:audit.id});tx.set(audit,{before:plan.before,after:plan.values,revision:plan.revision,actor,at:serverTimestamp()})}
  return {revision:plan.revision,changed:true};
 });
}
