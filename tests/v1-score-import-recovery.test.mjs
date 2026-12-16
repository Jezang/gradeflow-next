import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Timestamp} from 'firebase-admin/firestore';
import {exportRecovery,validateManifest,applyRecovery,rollbackRecovery,previewRecovery,convertLegacyRecovery} from '../scripts/recovery-v2.mjs';

const course='teachingAssignments/SYN-T__SYN-R__SYN-S__SYN-Term',work=course+'/work/SYN-Work';
const receipt=work+'/importReceipts/SYN-Op',student='SYN-A',submission=work+'/submissions/'+student;
const history=submission+'/history/import_SYN-Op';
const at=new Timestamp(1700000000,123000);
function fixture(){
 return new Map([
  [course,{teacherUid:'SYN-T',roomId:'SYN-R',subjectId:'SYN-S',termId:'SYN-Term',active:true}],
  [work,{maxScore:20,active:true}],['students/'+student,{active:true}],
  [course+'/roster/'+student,{studentId:student,active:true}],
  [submission,{studentId:student,submitted:true,score:0,updatedBy:'SYN-T',updatedAt:at,auditId:'import_SYN-Op'}],
  [history,{beforeScore:5,beforeSubmitted:true,afterScore:0,afterSubmitted:true,actor:'SYN-T',at}],
  [receipt,{version:1,digest:'a'.repeat(64),actor:'SYN-T',count:1,rowIds:[student],updatedIds:[student],state:'committed',committedAt:at}],
 ]);
}
// In-memory read adapter: no Firestore instance, no network, no credentials.
function source(rows,projectId='demo-gradeflow-import'){
 const snapshot=path=>({ref:{path},exists:rows.has(path),data:()=>rows.get(path),readTime:at});
 return {projectId,doc:path=>({path,collection:name=>({limit:()=>({path:path+'/'+name})})}),
  runTransaction:async(fn,options)=>{
   assert.equal(options.readOnly,true);
   return fn({getAll:async(...refs)=>refs.map(r=>snapshot(r.path)),
    get:async query=>({docs:[...rows.keys()].filter(path=>path.startsWith(query.path+'/')&&path.split('/').length===6).map(snapshot)})});
  }};
}
async function local(fn){
 const prior=process.env.FIRESTORE_EMULATOR_HOST;process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
 try{return await fn()}finally{if(prior===undefined)delete process.env.FIRESTORE_EMULATOR_HOST;else process.env.FIRESTORE_EMULATOR_HOST=prior;}
}
test('receipt archive validates complete linked scores, audit and timestamp',()=>local(async()=>{
 const rows=fixture(), manifest=await exportRecovery(source(rows),[...rows.keys()]);
 assert.deepEqual(validateManifest(manifest,'demo-gradeflow-import'),manifest);
 assert.equal(manifest.rows.find(r=>r.path===submission).data.score,0);
 assert.deepEqual(manifest.rows.find(r=>r.path===receipt).data.committedAt,{$type:'timestamp',seconds:at.seconds,nanoseconds:at.nanoseconds});
}));
test('receipt archive refuses omitted receipt, score or audit and missing historic receipt',()=>local(async()=>{
 const rows=fixture(),paths=[...rows.keys()];
 await assert.rejects(exportRecovery(source(rows),paths.filter(p=>p!==receipt)),/Incomplete import receipt/);
 await assert.rejects(exportRecovery(source(rows),paths.filter(p=>p!==submission)),/Incomplete import receipt score/);
 await assert.rejects(exportRecovery(source(rows),paths.filter(p=>p!==history)),/history mismatch/);
 rows.delete(receipt);
 await assert.rejects(exportRecovery(source(rows),[...rows.keys()]),/Missing matching import receipt/);
}));
test('receipt archive refuses old, malformed and inconsistent receipts',()=>local(async()=>{
 for(const mutate of [
  r=>delete r.version, r=>r.count=2, r=>r.rowIds=[student,student],
  r=>r.updatedIds=['SYN-other'],r=>r.actor='SYN-other',r=>r.digest=['a'.repeat(64)],
  r=>r.committedAt=new Timestamp(at.seconds+1,at.nanoseconds),
 ]){
  const rows=fixture();mutate(rows.get(receipt));
  await assert.rejects(exportRecovery(source(rows),[...rows.keys()]),/receipt/i);
 }
 const rows=fixture();rows.get(history).afterScore=1;
 await assert.rejects(exportRecovery(source(rows),[...rows.keys()]),/history mismatch/);
}));
test('receipt archive rejects non-demo or non-loopback target before calls',()=>local(async()=>{
 const rows=fixture(),paths=[...rows.keys()];
 const prod=source(rows,'gradeflow-next');prod.runTransaction=()=>assert.fail('must not call database');
 await assert.rejects(exportRecovery(prod,paths),/isolated loopback emulator/);
 delete process.env.FIRESTORE_EMULATOR_HOST;
 const mock=source(rows);mock.runTransaction=()=>assert.fail('must not call database');
 await assert.rejects(exportRecovery(mock,paths),/isolated loopback emulator/);
}));

test('legacy production export refuses live import receipt even for a newly created score without audit',async()=>{
 const rows=fixture();
 delete rows.get(submission).auditId;
 rows.delete(history);
 const mock=source(rows,'gradeflow-next');
 await assert.rejects(exportRecovery(mock,[course,work,submission]),/Production import evidence/);
 // V1.0-only selection remains exportable when no import evidence is present.
 rows.delete(receipt);
 const archive=await exportRecovery(mock,[course,work,submission]);
 assert.equal(archive.count,3);
 // A receipt created after export makes a later preview unsafe.
 rows.set(receipt,fixture().get(receipt));
 await assert.rejects(previewRecovery(mock,archive),/Production import evidence/);
});
test('legacy production archive refuses orphaned import audit even with no live receipt',async()=>{
 const rows=fixture();rows.delete(receipt);
 await assert.rejects(exportRecovery(source(rows,'gradeflow-next'),[...rows.keys()]),/Production import evidence/);
 const row={path:submission,data:{...rows.get(submission),updatedAt:{$type:'timestamp',seconds:at.seconds,nanoseconds:at.nanoseconds}}};
 assert.throws(()=>convertLegacyRecovery('gradeflow-next',{format:'gradeflow-firestore-v1',project:'gradeflow-next',rows:[row]}),/Production import evidence/);
});
test('legacy recovery library refuses production writes before reading any database',()=>local(async()=>{
 const mock={projectId:'gradeflow-next',runTransaction:()=>assert.fail('must not access database'),doc:()=>assert.fail('must not access database')};
 await assert.rejects(applyRecovery(mock,{},'a'.repeat(64)),/Recovery writes require isolated loopback emulator/);
 await assert.rejects(rollbackRecovery(mock,'a'.repeat(64)),/Recovery writes require isolated loopback emulator/);
 delete process.env.FIRESTORE_EMULATOR_HOST;
 const demo={...mock,projectId:'demo-gradeflow-import'};
 await assert.rejects(applyRecovery(demo,{},'a'.repeat(64)),/Recovery writes require isolated loopback emulator/);
 await assert.rejects(rollbackRecovery(demo,'a'.repeat(64)),/Recovery writes require isolated loopback emulator/);
}));
