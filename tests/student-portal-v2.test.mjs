import assert from 'node:assert/strict';
import {test} from 'node:test';
import {StudentSyncForbidden,syncPublishedStudentWork} from '../lib/student-auto-sync.ts';
import {privateRankBand,projectedCourseId} from '../lib/student-private-rank.ts';
import {sakuraHistory} from '../lib/student-sakura-progress.ts';
import {mapTeacherWork} from '../lib/student-source-mapper.ts';
import {readTeacherSource} from '../lib/student-source-reader.ts';

const course='assignment_1';
const student='TEST001';
const work='test_1';
const base='teachingAssignments/'+course;
const source=base+'/work/'+work;
const term='studentPortalViews/student-uid/terms/term';
const projected=term+'/works/12_assignment_1_test_1';

function fakeDb(overrides={}) {
  const rows = {
    'portalConfig/student':{enabled:true},
    'profiles/teacher':{role:'teacher',active:true},
    [base]:{teacherUid:'teacher',termId:'term',subjectId:'subject',active:true},
    [source]:{active:true,title:'Quiz',maxScore:20},
    [base+'/roster/'+student]:{active:true,studentId:student},
    ['students/'+student]:{active:true},
    ['studentPortalOwners/'+student]:{uid:'student-uid',studentId:student},
    'studentPortalBindings/student-uid':{uid:'student-uid',studentId:student,active:true},
    [term]:{label:'Term'},
    [projected]:{score:10},
    [source+'/submissions/'+student]:{studentId:student,submitted:true,score:15},
    'subjects/subject':{name:'English'},
    ...overrides,
  };
  const writes=[];
  const reads=[];
  const ref=(path)=>({path,collection:(suffix)=>ref(path+'/'+suffix),doc:(suffix)=>ref(path+'/'+suffix)});
  const get=async ({path})=>{
    assert.equal(writes.length,0,'all transaction reads precede writes');
    reads.push(path);
    return {exists:rows[path]!=null,data:()=>rows[path]};
  };
  const db={doc:ref,collection:ref,runTransaction:run=>run({
    get,getAll:(...refs)=>Promise.all(refs.map(get)),
    set:(target,value)=>writes.push([target.path,value]),
    delete:(target)=>writes.push([target.path,null]),
  })};
  return {db,writes,reads};
}

test('teacher sync updates only the scoped work with the latest score and subject name',async()=>{
  const {db,writes,reads}=fakeDb();
  await syncPublishedStudentWork(db,'teacher',course,work,student);
  assert.ok(reads.includes(term));
  assert.deepEqual(writes,[[projected,{
    id:'12_assignment_1_test_1',title:'Quiz',course:'subject',subjectName:'English',
    maxScore:20,score:15,submitted:true,deadline:null,revisionDeadline:null,
  }]]);
});

test('sync leaves an unpublished or withdrawn term untouched',async()=>{
  const {db,writes,reads}=fakeDb({[term]:null});
  await syncPublishedStudentWork(db,'teacher',course,work,student);
  assert.deepEqual(writes,[]);
  assert.ok(!reads.includes(source+'/submissions/'+student));
});

test('teacher sync refuses a different teacher, a disabled teacher and an advisor-only profile',async()=>{
  const cases=[
    {'profiles/outsider':{role:'teacher',active:true}},
    {'profiles/outsider':{role:'teacher',active:false},[base]:{teacherUid:'outsider',termId:'term',active:true}},
    {'profiles/outsider':{role:'advisor',active:true},[base]:{teacherUid:'outsider',termId:'term',active:true}},
  ];
  for(const overrides of cases){
    const {db,writes}=fakeDb(overrides);
    await assert.rejects(syncPublishedStudentWork(db,'outsider',course,work,student),StudentSyncForbidden);
    assert.deepEqual(writes,[]);
  }
});

test('suspended bindings and inactive rosters cannot be synced',async()=>{
  for (const overrides of [
    {'studentPortalBindings/student-uid':{uid:'student-uid',studentId:student,active:false}},
    {[base+'/roster/'+student]:{active:false,studentId:student}},
  ]) {
    const {db,writes}=fakeDb(overrides);
    await syncPublishedStudentWork(db,'teacher',course,work,student);
    assert.deepEqual(writes,[]);
  }
});

test('attendance can replace a missing status without providing a score',async()=>{
  const {db,writes}=fakeDb({
    [source+'/submissions/'+student]:null,
    [source+'/attendance/'+student]:{studentId:student,status:'leave'},
  });
  await syncPublishedStudentWork(db,'teacher',course,work,student);
  assert.equal(writes[0][1].attendance,'leave');
  assert.equal(writes[0][1].score,null);
});

test('manual publication retains stable subject ids and includes display names',async()=>{
  const rows={
    'terms/term':{name:'Term'},
    'subjects/subject':{name:'ภาษาอังกฤษ'},
    [base+'/roster/'+student]:{active:true,studentId:student},
  };
  const result=await readTeacherSource({
    get:async path=>rows[path]??null,
    listTermCourses:async()=>({complete:true,docs:[{id:course,data:{subjectId:'subject',termId:'term'}}]}),
    listWorks:async()=>({complete:true,docs:[{id:work,data:{title:'Quiz',active:true,maxScore:20}}]}),
    membershipWindows:async()=>undefined,attendance:async()=>undefined,
  },student,'term');
  assert.equal(result.rows[0].course,'subject');
  assert.equal(result.rows[0].subjectName,'ภาษาอังกฤษ');
});

test('comparable cohorts return broad bands and small or fully tied cohorts return no band',()=>{
  assert.equal(privateRankBand(15,[2,4,6,8,9,12,14,15]),null);
  assert.equal(privateRankBand(15,[2,4,6,8,9,12,14,15,18]),'top-quarter');
  assert.equal(privateRankBand(15,[2,4,6,8,9,12,16,18,20]),'top-half');
  assert.equal(privateRankBand(5,[2,4,6,8,9,12,16,18,20]),'lower-half');
  assert.equal(privateRankBand(15,Array(9).fill(15)),null);
  assert.equal(projectedCourseId('12_assignment_1_test_1'),course);
  assert.equal(projectedCourseId('9_assignment_1_test_1'),null);
  assert.equal(projectedCourseId('TEST001'),null);
});

test('Sakura Hybrid demo: partial progress, full bloom, empty term and production denial',async()=>{
 const {POST}=await import('../app/api/student/grades/route.ts');
 const keys=['VERCEL','VERCEL_ENV','STUDENT_PORTAL_SERVER_ENABLED','STUDENT_PORTAL_PROJECT_ID'];
 const original=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 const request=(studentNumber,ranks=false)=>new Request('http://localhost/api/student/grades',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({studentNumber,termId:'demo-term',ranks})});
 try{
  Object.assign(process.env,{VERCEL:'1',VERCEL_ENV:'preview',STUDENT_PORTAL_SERVER_ENABLED:'true',STUDENT_PORTAL_PROJECT_ID:'radeflow-next-staging'});
  const partial=await POST(request('00001'));assert.equal(partial.status,200);const a=await partial.json();assert.equal(a.works.filter(w=>w.submitted).length,3);assert.ok(a.works.some(w=>w.score===0&&w.submitted));
  const full=await POST(request('00003',true));assert.equal(full.status,200);const b=await full.json();assert.equal(b.works.length,4);assert.ok(b.works.every(w=>w.submitted&&w.score!==null));assert.equal(b.summary.champions,3);
  assert.equal(b.hall.room.rank,1);
  assert.deepEqual(b.hall.room.podium.map(item=>item.rank),[1,1,3]);
  assert.ok(b.hall.room.podium.some(item=>item.own));
  assert.ok(b.hall.room.podium.every(item=>Object.keys(item).sort().join(',')==='own,percent,rank'));
  const empty=await POST(request('00004',true));assert.equal(empty.status,200);const e=await empty.json();assert.deepEqual(e.works,[]);assert.deepEqual(e.standings,{room:null,overall:null});assert.equal(e.summary.champions,0);
  assert.equal((await POST(request('123456'))).status,403);
  process.env.VERCEL_ENV='production';assert.equal((await POST(request('00003'))).status,503);
 }finally{for(const key of keys){if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key]}}
});

test('Sakura history uses Bangkok dates and preserves recently recorded zero scores',()=>{
 const now=Date.parse('2026-11-23T02:00:00Z'); // Monday in Bangkok
 const works=[
  {id:'first',submitted:true,score:0,recordedAt:Date.parse('2026-11-22T17:01:00Z')},
  {id:'second',submitted:true,score:5,recordedAt:Date.parse('2026-11-22T16:59:00Z')},
  {id:'third',submitted:true,score:null,recordedAt:Date.parse('2026-11-22T00:00:00Z')},
  {id:'fourth',submitted:false,score:null},
 ];
 assert.deepEqual(sakuraHistory(works,now),{weekly:1,streak:2,recentGraded:works.slice(0,2)});
 assert.deepEqual(sakuraHistory([...works,{submitted:true,score:12}],now),{weekly:null,streak:null,recentGraded:works.slice(0,2)});
 assert.deepEqual(sakuraHistory([],now),{weekly:null,streak:null,recentGraded:[]});
});

test('original result timestamp excludes imports, later edits and missing dates',()=>{
 const baseInput={courseId:course,workId:work,studentId:student,termId:'term',
  course:{termId:'term',subjectId:'subject'},roster:{active:true,studentId:student},
  work:{title:'Quiz',active:true,maxScore:20}};
 const result={studentId:student,score:0,submitted:true,updatedAt:{toMillis:()=>123}};
 const row=submission=>mapTeacherWork({...baseInput,submission});
 assert.equal(row(result).recordedAt,123);
 for(const update of [{legacy:{}},{auditId:'edit'},{updatedAt:undefined},{updatedAt:{toMillis:()=>Infinity}}]){
  assert.equal(row({...result,...update}).recordedAt,undefined);
 }
});

test('multi-class creation is limited to active unambiguous rooms for one subject, term and teacher',async()=>{
 const {assignmentTargets,assignmentDraft,validateAssignmentSelection,matchesCreatedAssignment}=await import('../lib/multi-class-assignment.ts');
 const row=(id,roomId,patch={})=>({id,data:{active:true,teacherUid:'teacher',subjectId:'ENG',termId:'T1',roomId,...patch}});
 const anchor=row('c1','R1');
 const rows=[anchor,row('c2','R2'),row('c3','R3'),row('c3b','R3'),row('c4','R4',{termId:'T2'}),row('c5','R5',{teacherUid:'other'}),row('c6','R6',{subjectId:'MATH'}),row('c7','R7',{active:false})];
 const targets=assignmentTargets(rows,anchor,'teacher',false);
 assert.deepEqual(targets.map(t=>t.id),['c1','c2']);
 assert.deepEqual(assignmentTargets(rows,anchor,'other',false),[]);
 assert.deepEqual(assignmentTargets(rows,anchor,'admin',true).map(t=>t.id),['c1','c2']);
 assert.deepEqual(validateAssignmentSelection(['c2','c1'],targets).map(t=>t.id),['c2','c1']);
 for(const ids of [[],['c1','c1'],['c5'],['c3']])assert.throws(()=>validateAssignmentSelection(ids,targets));
 const draft=assignmentDraft('  Worksheet 1  ','10');
 assert.deepEqual(draft,{title:'Worksheet 1',maxScore:10});
 for(const args of [['','10'],['X','0'],['X','1001'],['X','NaN'],['X','']])assert.throws(()=>assignmentDraft(...args));
 assert.equal(matchesCreatedAssignment({...draft,active:true,createdBy:'teacher'},draft,'teacher'),true);
 assert.equal(matchesCreatedAssignment({...draft,active:true,createdBy:'teacher',maxScore:11},draft,'teacher'),false);
 assert.equal(matchesCreatedAssignment({...draft,active:false,createdBy:'teacher'},draft,'teacher'),false);
 assert.equal(matchesCreatedAssignment({...draft,active:true,createdBy:'other'},draft,'teacher'),false);
});

test('group deadline editing never matches legacy or unrelated work and rechecks course scope',async()=>{
 const {isMultiAssignmentId,sameAssignmentGroup,sameCourseScope}=await import('../lib/multi-class-assignment.ts');
 const id='multi_AbCdEf0123456789GhIj',work={title:'Worksheet',maxScore:10,active:true,createdBy:'teacher'};
 assert.equal(isMultiAssignmentId(id),true);
 for(const wrong of ['legacy_a123','W1','multi_short'])assert.equal(sameAssignmentGroup(wrong,work,work),false);
 assert.equal(sameAssignmentGroup(id,work,{...work,deadline:123}),true);
 for(const patch of [{createdBy:'other'},{active:false},{legacyId:'x'},{importPending:true}])assert.equal(sameAssignmentGroup(id,work,{...work,...patch}),false);
 assert.equal(sameAssignmentGroup(id,work,{...work,title:'Other',maxScore:20}),true);
 const data={active:true,subjectId:'ENG',termId:'T1',teacherUid:'teacher',roomId:'R1'},target={id:'course',data};
 assert.equal(sameCourseScope(data,target,'teacher',false),true);
 assert.equal(sameCourseScope(data,target,'other',false),false);
 assert.equal(sameCourseScope(data,target,'admin',true),true);
 for(const patch of [{active:false},{termId:'T2'},{roomId:'R2'},{subjectId:'OTHER'},{teacherUid:'other'}])assert.equal(sameCourseScope({...data,...patch},target,'teacher',false),false);
});

test('group metadata changes preserve existing scores by refusing any reduction',async()=>{
 const {planMultiAssignmentMetadata}=await import('../lib/multi-class-assignment.ts');
 const baseline=[{title:'Worksheet',maxScore:10},{title:'Worksheet',maxScore:20}];
 assert.deepEqual(planMultiAssignmentMetadata('New title','20',baseline),{title:'New title',maxScore:20});
 assert.deepEqual(planMultiAssignmentMetadata('New title','30',baseline),{title:'New title',maxScore:30});
 for(const score of ['19','0','1001',''])assert.throws(()=>planMultiAssignmentMetadata('New title',score,baseline));
 assert.throws(()=>planMultiAssignmentMetadata('New title','30',[]));
});
