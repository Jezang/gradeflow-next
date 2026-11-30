import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteApp,initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {classroomNumbers} from '../lib/classroom-numbering-server.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^(127\.0\.0\.1|localhost):\d+$/);
const app=initializeApp({projectId:'demo-gradeflow'},'classroom-numbering-test');
const db=getFirestore(app);after(()=>deleteApp(app));
test('room/term numbers are shared across subjects but never leak other rosters or terms; edits do not change submissions',async()=>{
 const data={
  'profiles/admin':{role:'admin',active:true},'profiles/teacher':{role:'teacher',active:true},'profiles/outsider':{role:'teacher',active:true},'profiles/disabled':{role:'admin',active:false},
  'teachingAssignments/a':{active:true,roomId:'r',termId:'t',teacherUid:'teacher'},
  'teachingAssignments/b':{active:true,roomId:'r',termId:'t',teacherUid:'outsider'},
  'teachingAssignments/c':{active:true,roomId:'r2',termId:'t',teacherUid:'teacher'},
  'teachingAssignments/d':{active:true,roomId:'r',termId:'t2',teacherUid:'teacher'},
  'teachingAssignments/a/roster/s1':{studentId:'s1',active:true},'teachingAssignments/a/roster/s2':{studentId:'s2',active:true},
  'teachingAssignments/b/roster/s2':{studentId:'s2',active:true},'teachingAssignments/b/roster/s3':{studentId:'s3',active:true},
  'teachingAssignments/c/roster/s1':{studentId:'s1',active:true},'teachingAssignments/d/roster/s1':{studentId:'s1',active:true},
  'teachingAssignments/a/work/w/submissions/s1':{studentId:'s1',submitted:true,score:7}
 };
 const batch=db.batch();for(const [path,row] of Object.entries(data))batch.set(db.doc(path),row);await batch.commit();
 const initial=[{id:'s2',no:1},{id:'s1',no:2}];
 assert.equal((await classroomNumbers(db,'teacher','a',initial,[])).status,403);
 assert.equal((await classroomNumbers(db,'disabled','a',initial,[])).status,403);
 assert.equal((await classroomNumbers(db,'outsider','a')).status,403);
 assert.equal((await classroomNumbers(db,'admin','a',[{id:'s3',no:3}],[])).status,400);
 assert.deepEqual((await classroomNumbers(db,'admin','a',initial,[])).body,{numbers:initial});
 assert.deepEqual((await classroomNumbers(db,'teacher','a')).body,{numbers:initial});
 assert.deepEqual((await classroomNumbers(db,'outsider','b')).body,{numbers:[{id:'s2',no:1}]});
 assert.deepEqual((await classroomNumbers(db,'teacher','c')).body,{numbers:[]});
 assert.deepEqual((await classroomNumbers(db,'teacher','d')).body,{numbers:[]});
 assert.equal((await classroomNumbers(db,'admin','b',[{id:'s3',no:2}],[{id:'s2',no:1}])).status,409);
 assert.equal((await classroomNumbers(db,'admin','a',[{id:'s1',no:4}],[])).status,409);
 assert.equal((await classroomNumbers(db,'admin','b',[{id:'s3',no:3}],[{id:'s2',no:1}])).status,200);
 assert.deepEqual((await classroomNumbers(db,'teacher','a')).body,{numbers:initial});
 assert.equal((await db.doc('teachingAssignments/a/work/w/submissions/s1').get()).get('score'),7);
});
