import {collection,doc,getDocsFromServer,limit,query,runTransaction,serverTimestamp,Timestamp,type Firestore} from 'firebase/firestore';
import {academicBackupPath,validAcademicValues} from './academic-backup.ts';
import {equalBackup} from './backup.ts';
import type {AcademicRecoveryItem} from './academic-recovery.ts';
export function serializeBackupValue(v:unknown):unknown{
 if(v instanceof Timestamp)return {$type:'timestamp',seconds:v.seconds,nanoseconds:v.nanoseconds};
 if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return v;
 if(Array.isArray(v))return v.map(serializeBackupValue);
 if(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,serializeBackupValue(x)]));
 throw Error('พบชนิดข้อมูลที่ไม่รองรับ');
}
/** Create only one pre-reviewed missing draft. No replay of source audit metadata.
 * History preflight is not transactional; privileged concurrent deletes/restores are unsupported. */
export async function restoreMissingAcademicDraft(db:Firestore,row:AcademicRecoveryItem,actor:string,currentActor:()=>string|undefined):Promise<'created'|'exists'|'history'>{
 const kind=academicBackupPath(row.path),p=row.path.split('/');
 if(!kind||p.length!==4||!validAcademicValues(kind,row.values))throw Error('ข้อมูลฉบับร่างไม่ถูกต้อง');
 const field=kind==='qualitativeAssessments'||kind==='termBonusDrafts'?'studentId':kind==='assignmentCategories'?'workId':'courseId';
 const base=p.slice(0,2).join('/'),identity=field==='courseId'?p[1]:p[3];
 const expected=[base,...(field==='studentId'?['students/'+p[3],base+'/roster/'+p[3]]:field==='workId'?[base+'/work/'+p[3]]:[])];
 if(row.identityField!==field||row.identity!==identity||row.parents.length!==expected.length||row.parents.some((r,i)=>r.path!==expected[i]||r.data.active!==true))throw Error('ข้อมูลอ้างอิงไม่ถูกต้อง');
 if(field==='studentId'&&(row.parents[1].data.code!==identity||row.parents[2].data.studentId!==identity))throw Error('รหัสนักเรียนไม่ตรง');
 const checkActor=()=>{if(!actor||currentActor()!==actor)throw Error('บัญชีเปลี่ยน')};
 checkActor();
 const ref=doc(db,row.path),history=await getDocsFromServer(query(collection(ref,'history'),limit(1)));
 if(history.metadata.fromCache||history.metadata.hasPendingWrites)throw Error('ตรวจสอบประวัติไม่ได้');
 if(!history.empty)return 'history';
 return runTransaction(db,async tx=>{
  checkActor();
  const target=await tx.get(ref);if(target.exists())return 'exists' as const;
  for(const parent of row.parents){const snap=await tx.get(doc(db,parent.path));if(!snap.exists()||!equalBackup(serializeBackupValue(snap.data()),parent.data))throw Error('ข้อมูลอ้างอิงเปลี่ยน กรุณาเปรียบเทียบใหม่')}
  checkActor();
  tx.set(ref,{[field]:identity,values:row.values,revision:1,updatedBy:actor,updatedAt:serverTimestamp()});
  return 'created' as const;
 });
}
