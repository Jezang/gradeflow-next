import {academicBackupPath,validAcademicValues} from './academic-backup.ts';
import {inspectBackup,equalBackup,type BackupRow} from './backup.ts';
export type AcademicRecoveryItem={path:string;identityField:'studentId'|'courseId'|'workId';identity:string;values:Record<string,unknown>;parents:BackupRow[]};
export function planAcademicRecovery(source:BackupRow[],live:BackupRow[]){
 const inspected=inspectBackup({format:'gradeflow-firestore-v1',project:'gradeflow-next',rows:source});
 if(inspected.issues.length)throw Error('ไฟล์สำรองไม่ผ่านการตรวจสอบ');
 const old=new Map(source.map(r=>[r.path,r.data])),current=new Map(live.map(r=>[r.path,r.data]));
 if(current.size!==live.length)throw Error('ข้อมูลปลายทางซ้ำ');
 const eligible:AcademicRecoveryItem[]=[],excluded:{path:string;reason:string}[]=[];
 for(const row of source){
  const kind=academicBackupPath(row.path);if(!kind||current.has(row.path))continue;
  const p=row.path.split('/'),base=p.slice(0,2).join('/');
  const reject=(reason:string)=>excluded.push({path:row.path,reason});
  if(p.length!==4||row.data.revision!==1){reject('ประวัติหรือ revision มากกว่า 1 ต้องกู้ในระบบแยก');continue}
  if([...current.keys()].some(path=>path.startsWith(row.path+'/history/'))){reject('พบประวัติเดิมที่ปลายทาง');continue}
  const field=kind==='qualitativeAssessments'||kind==='termBonusDrafts'?'studentId':kind==='assignmentCategories'?'workId':'courseId';
  const paths=[base,...(field==='studentId'?['students/'+p[3],base+'/roster/'+p[3]]:field==='workId'?[base+'/work/'+p[3]]:[])];
  const parents:BackupRow[]=[];
  let valid=true;
  for(const path of paths){
   const before=old.get(path),now=current.get(path);
   if(!before||!now||before.active!==true||now.active!==true||!equalBackup(before,now)){valid=false;break}
   parents.push({path,data:now});
  }
  if(!valid){reject('ข้อมูลอ้างอิงเปลี่ยนหรือไม่เปิดใช้งาน');continue}
  if(field==='studentId'&&(parents[1].data.code!==p[3]||parents[2].data.studentId!==p[3])){reject('รหัสนักเรียนไม่ตรง');continue}
  if(!validAcademicValues(kind,row.data.values)){reject('ค่าฉบับร่างไม่ถูกต้อง');continue}
  eligible.push({path:row.path,identityField:field,identity:field==='courseId'?p[1]:p[3],values:row.data.values as Record<string,unknown>,parents});
 }
 return {eligible,excluded};
}
