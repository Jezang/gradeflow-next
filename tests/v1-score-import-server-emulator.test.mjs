import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {commitServerImportEmulator} from '../lib/v1-score-import-server-emulator.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/);
const app=initializeApp({projectId:'demo-gradeflow-import'},'v1-import-test');
const db=getFirestore(app);
after(async()=>{await db.terminate();await deleteApp(app)});
const teacher='SYN-owner-teacher',other='SYN-other-teacher',admin='SYN-admin',student='SYN-student-user';
async function seed(tag,n,editCount=0){
 const courseId='SYN-'+tag,workId='SYN-work',roomId='SYN-room',subjectId='SYN-eng',termId='SYN-term',operationId='SYN-op';
 const course=db.doc('teachingAssignments/'+courseId),work=course.collection('work').doc(workId),receipt=work.collection('importReceipts').doc(operationId);
 const batch=db.batch();
 for(const [id,role] of [[teacher,'teacher'],[other,'teacher'],[admin,'admin'],[student,'student']])batch.set(db.doc('profiles/'+id),{role,active:true});
 batch.set(course,{active:true,teacherUid:teacher,roomId,subjectId,termId});
 batch.set(work,{active:true,maxScore:20,title:'Synthetic midterm'});
 const rows=[];
 for(let i=0;i<n;i++){
  const id='SYN-'+tag+'-'+String(i+1).padStart(3,'0'),existing=i<editCount;
  batch.set(db.doc('students/'+id),{active:true,name:'Synthetic only'});
  batch.set(course.collection('roster').doc(id),{studentId:id,active:true});
  if(existing)batch.set(work.collection('submissions').doc(id),{studentId:id,submitted:true,score:5,updatedBy:teacher,updatedAt:Timestamp.fromMillis(1000),legacy:{note:'synthetic legacy'}});
  rows.push({id,score:i%21,expected:existing?{submitted:true,score:5,auditId:null,updatedAt:{seconds:1,nanoseconds:0}}:null});
 }
 await batch.commit();
 return {course,work,receipt,input:{courseId,workId,roomId,subjectId,termId,maxScore:20,operationId,allowUpdates:editCount>0,rows}};
}
const commit=(f,actor=teacher,input=f.input)=>commitServerImportEmulator(app,actor,input);
async function assertUnchanged(f){
 assert.equal((await f.receipt.get()).exists,false);
 for(const row of f.input.rows){
  const ref=f.work.collection('submissions').doc(row.id),s=await ref.get();
  assert.equal(s.exists,row.expected!==null);
  if(s.exists)assert.equal(s.get('score'),5);
  assert.equal((await ref.collection('history').get()).size,0);
 }
}
test('server emulator: 50 new scores atomic including zero and full score; durable replay',async()=>{
 const f=await seed('create50',50);
 assert.deepEqual(await commit(f),{committed:50,replayed:false});
 assert.equal((await f.receipt.get()).get('count'),50);
 for(const r of f.input.rows)assert.equal((await f.work.collection('submissions').doc(r.id).get()).get('score'),r.score);
 assert.deepEqual(await commit(f,teacher,{...f.input,rows:[...f.input.rows].reverse()}),{committed:50,replayed:true});
 await assert.rejects(commit(f,teacher,{...f.input,rows:f.input.rows.map((r,i)=>i? r:{...r,score:1})}),/operation conflict/);
 assert.equal((await f.work.collection('submissions').doc(f.input.rows[0].id).get()).get('score'),0);
});
test('server emulator: 50 updates with matching history and legacy preservation; no duplicate history on replay',async()=>{
 const f=await seed('edit50',50,50);assert.deepEqual(await commit(f,admin),{committed:50,replayed:false});
 for(const row of f.input.rows){
  const ref=f.work.collection('submissions').doc(row.id),s=await ref.get(),h=await ref.collection('history').get();
  assert.equal(s.get('score'),row.score);assert.equal(s.get('legacy.note'),'synthetic legacy');assert.equal(h.size,1);assert.equal(h.docs[0].get('beforeScore'),5);assert.equal(h.docs[0].get('afterScore'),row.score);assert.equal(h.docs[0].get('actor'),admin);
 }
 assert.deepEqual(await commit(f,admin),{committed:50,replayed:true});
 assert.equal((await f.work.collection('submissions').doc(f.input.rows[0].id).collection('history').get()).size,1);
 await assert.rejects(commit(f),/operation conflict/);
});
test('server emulator: mixed create/edit transaction rejects stale last row with zero writes',async()=>{
 const f=await seed('stale50',50,25),last=f.input.rows[24];
 await f.work.collection('submissions').doc(last.id).update({updatedAt:Timestamp.fromMillis(2000)});
 await assert.rejects(commit(f),/stale record/);await assertUnchanged(f);
});
test('server emulator: mixed 25 creates and 25 edits all commit',async()=>{
 const f=await seed('mixed50',50,25);
 assert.deepEqual(await commit(f),{committed:50,replayed:false});
 assert.equal((await f.work.collection('submissions').get()).size,50);
 assert.equal((await f.receipt.get()).get('count'),50);
});
test('server emulator: authorization, inactive student and scope failures are atomic',async()=>{
 const f=await seed('deny',2,1);
 for(const actor of [other,student,'SYN-missing'])await assert.rejects(commit(f,actor),/forbidden actor/);
 await assert.rejects(commit(f,teacher,{...f.input,roomId:'SYN-other-room'}),/stale scope/);
 await assert.rejects(commit(f,teacher,{...f.input,allowUpdates:false}),/invalid import/);
 await db.doc('profiles/'+teacher).update({active:false});
 await assert.rejects(commit(f,admin),/inactive course teacher/);
 await assert.rejects(commit(f),/forbidden actor/);
 await db.doc('profiles/'+teacher).update({active:true});
 await db.doc('students/'+f.input.rows[1].id).update({active:false});
 await assert.rejects(commit(f),/inactive or unknown student/);await assertUnchanged(f);
});
test('server emulator: duplicate ids, out-of-range, over 50, wrong project fail closed',async()=>{
 const f=await seed('invalid',1);
 for(const rows of [[...f.input.rows,...f.input.rows],[{...f.input.rows[0],score:21}],Array.from({length:51},(_,i)=>({...f.input.rows[0],id:'SYN-extra-'+i}))])await assert.rejects(commit(f,teacher,{...f.input,rows}),/invalid import/);
 const wrong=initializeApp({projectId:'demo-gradeflow'},'wrong-import-project');
 try{await assert.rejects(commitServerImportEmulator(wrong,teacher,f.input),/isolated loopback emulator only/)}finally{await deleteApp(wrong)}
 await assertUnchanged(f);
});
