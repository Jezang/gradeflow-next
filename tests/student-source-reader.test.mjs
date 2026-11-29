import test from 'node:test';
import assert from 'node:assert/strict';
import {readTeacherSource} from '../lib/student-source-reader.ts';
const docs={'terms/t1':{name:'Demo'},'teachingAssignments/c1/roster/s1':{studentId:'s1',active:true},'teachingAssignments/c1/work/w1/submissions/s1':{studentId:'s1',submitted:true,score:0}};
const reader={get:async p=>docs[p]??null,listTermCourses:async()=>({complete:true,docs:[{id:'c1',data:{termId:'t1',subjectId:'math'}}]}),listWorks:async()=>({complete:true,docs:[{id:'w1',data:{active:true,title:'Demo work',maxScore:10}}]}),membershipWindows:async()=>undefined,attendance:async()=>undefined};
test('complete source retains zero score and term label',async()=>{const result=await readTeacherSource(reader,'s1','t1');assert.equal(result.complete,true);assert.equal(result.label,'Demo');assert.equal(result.rows.length,1);assert.equal(result.rows[0].score,0)});
test('incomplete course or work list rejects publication',async()=>{await assert.rejects(readTeacherSource({...reader,listTermCourses:async()=>({complete:false,docs:[]})},'s1','t1'),/Incomplete courses/);await assert.rejects(readTeacherSource({...reader,listWorks:async()=>({complete:false,docs:[]})},'s1','t1'),/Incomplete work list/)});
test('student outside roster receives no work',async()=>{const result=await readTeacherSource(reader,'s2','t1');assert.deepEqual(result.rows,[])});

test('portal subject overview preserves zero, separates same-label subjects and excludes ungraded work from points',async()=>{
 const {summarizeSubjects}=await import('../lib/student-portal-overview.ts');
 const works=[{id:'a',title:'A',subject:'Math',subjectId:'m1',submitted:true,score:0,maxScore:10},{id:'b',title:'B',subject:'Math',subjectId:'m1',submitted:true,score:null,maxScore:20},{id:'c',title:'C',subject:'Math',subjectId:'m2',submitted:false,score:null,maxScore:5}];
 const rows=summarizeSubjects(works);
 assert.deepEqual(rows,[{id:'m1',label:'Math',total:2,submitted:2,graded:1,points:0,possible:10},{id:'m2',label:'Math',total:1,submitted:0,graded:0,points:0,possible:0}]);
});
test('portal deadlines show only real known dates, respect revision and attendance',async()=>{
 const {workDeadlineState,deadlineLabel}=await import('../lib/student-portal-overview.ts');
 const now=Date.UTC(2026,10,29),day=86400000,w={id:'a',title:'A',subject:'Math',submitted:false,score:null,maxScore:10};
 assert.equal(workDeadlineState(w,now),null);
 assert.equal(workDeadlineState({...w,deadline:now+day},now),'soon');
 assert.equal(workDeadlineState({...w,deadline:now+4*day},now),null);
 assert.equal(workDeadlineState({...w,deadline:now-day},now),'overdue');
 assert.equal(workDeadlineState({...w,deadline:now-day,revisionDeadline:now+day},now),'revision');
 assert.equal(workDeadlineState({...w,deadline:now-day,attendance:'leave'},now),null);
 assert.equal(workDeadlineState({...w,deadline:now-day,submitted:true},now),null);
 assert.equal(deadlineLabel(null),null);assert.equal(deadlineLabel(NaN),null);assert.ok(deadlineLabel(now));
});
