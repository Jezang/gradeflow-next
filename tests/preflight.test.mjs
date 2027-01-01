import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 LEGACY_MAX_ROWS,
 MAX_BYTES,
 MAX_COLLECTION_ROWS,
 MAX_ROWS,
 backupScope,
 inspectBackup,
 normalizeBackupScope,
} from '../lib/backup.ts';
import {
 evaluateProductionPreflight,
 sanitizePreflightReport,
} from '../lib/preflight.ts';

function baseInput(){
 return {
  students:[
   {id:'S001',active:true},
   {id:'S002',active:true},
   {id:'S003',active:false},
  ],
  rooms:[{id:'M1_1',active:true}],
  subjects:[{id:'MATH',active:true}],
  terms:[{id:'2569_2',active:true},{id:'2569_1',active:false}],
  profiles:[{id:'T1',active:true,role:'teacher'}],
  courses:[
   {id:'T1__M1_1__MATH__2569_2',active:true,teacherUid:'T1',roomId:'M1_1',subjectId:'MATH',termId:'2569_2'},
  ],
  rosters:[
   {courseId:'T1__M1_1__MATH__2569_2',studentId:'S001',fieldStudentId:'S001',active:true},
   {courseId:'T1__M1_1__MATH__2569_2',studentId:'S002',fieldStudentId:'S002',active:true},
   {courseId:'T1__M1_1__MATH__2569_2',studentId:'S003',fieldStudentId:'S003',active:false},
  ],
  totalDocuments:1200,
  maxCollectionCount:300,
  largestCollectionPath:'students',
 };
}

test('G5.1 preflight returns GO_FOR_RULES when all active roster entries have active global students',()=>{
 const report=evaluateProductionPreflight(baseInput());
 assert.equal(report.verdict,'GO_FOR_RULES');
 assert.deepEqual(report.blockers,[]);
 assert.deepEqual(report.warnings,[]);
 assert.equal(report.counts.activeRosterEntriesInActiveCourses,2);
 assert.equal(report.counts.missingGlobalStudents,0);
 assert.equal(report.counts.inactiveGlobalStudents,0);
 assert.equal(report.counts.legacyBackupLimitPct,24);
 assert.equal(report.counts.backupLimitPct,5);
});

test('G5.1 preflight blocks when active roster points to missing or inactive global student',()=>{
 const input=baseInput();
 input.rosters.push(
  {courseId:'T1__M1_1__MATH__2569_2',studentId:'S003',fieldStudentId:'S003',active:true},
  {courseId:'T1__M1_1__MATH__2569_2',studentId:'S999',fieldStudentId:'S999',active:true},
  {courseId:'T1__M1_1__MATH__2569_2',studentId:'S002',fieldStudentId:'WRONG',active:true},
 );
 const report=evaluateProductionPreflight(input);
 assert.equal(report.verdict,'BLOCKED_FIX_DATA_FIRST');
 assert.equal(report.counts.inactiveGlobalStudents,1);
 assert.equal(report.counts.missingGlobalStudents,1);
 assert.equal(report.counts.rosterStudentIdMismatches,1);
 const codes=report.blockers.map(b=>b.code);
 assert.ok(codes.includes('INACTIVE_GLOBAL_STUDENT'));
 assert.ok(codes.includes('MISSING_GLOBAL_STUDENT'));
 assert.ok(codes.includes('ROSTER_STUDENT_ID_MISMATCH'));
});

test('G5.1 preflight blocks when active course has inactive teacher or missing master reference',()=>{
 const input=baseInput();
 input.profiles=[{id:'T1',active:false,role:'teacher'}];
 input.subjects=[];
 const report=evaluateProductionPreflight(input);
 assert.equal(report.verdict,'BLOCKED_FIX_DATA_FIRST');
 assert.equal(report.counts.courseTeacherIssues,1);
 assert.equal(report.counts.courseMasterRefIssues,1);
});

test('G5.1 preflight warns (not blocks) for inactive courses and backup capacity thresholds',()=>{
 const input=baseInput();
 input.courses.push({
  id:'T1__M1_1__MATH__2569_1',
  active:false,
  teacherUid:'T1',
  roomId:'M1_1',
  subjectId:'MATH',
  termId:'2569_1',
 });
 input.rosters.push({
  courseId:'T1__M1_1__MATH__2569_1',
  studentId:'S003',
  fieldStudentId:'S003',
  active:true,
 });
 input.totalDocuments=6500;
 input.maxCollectionCount=MAX_COLLECTION_ROWS+1;
 const report=evaluateProductionPreflight(input);
 assert.equal(report.verdict,'GO_FOR_RULES');
 const wCodes=report.warnings.map(w=>w.code);
 assert.ok(wCodes.includes('INACTIVE_COURSE_WITH_ACTIVE_ROSTER_ISSUE'));
 assert.ok(wCodes.includes('LEGACY_BACKUP_LIMIT_EXCEEDED'));
 assert.ok(wCodes.includes('OVER_BACKUP_LIMIT'));
 assert.equal(report.counts.legacyBackupLimitPct,Math.round((6500/LEGACY_MAX_ROWS)*100));
});

test('sanitizePreflightReport produces PII-free export summary',()=>{
 const input=baseInput();
 input.rosters.push({courseId:'T1__M1_1__MATH__2569_2',studentId:'S003',fieldStudentId:'S003',active:true});
 const report=evaluateProductionPreflight(input);
 const exported=sanitizePreflightReport(report,{project:'radeflow-next-staging',checkedAt:'2027-01-02T00:00:00.000Z'});
 assert.equal(exported.format,'gradeflow-g5-preflight-v1');
 assert.equal(exported.verdict,'BLOCKED_FIX_DATA_FIRST');
 assert.equal(exported.blockerSummary.INACTIVE_GLOBAL_STUDENT,1);
 assert.equal(JSON.stringify(exported).includes('@'),false);
});

test('upgraded V1 backup capacity supports 25,000 rows, 25 MB, and Term-scoped validation',()=>{
 assert.equal(LEGACY_MAX_ROWS,5000);
 assert.equal(MAX_ROWS,25000);
 assert.equal(MAX_BYTES,25*1024*1024);
 assert.deepEqual(normalizeBackupScope(undefined),{mode:'full'});
 assert.deepEqual(normalizeBackupScope({mode:'term',termId:'2569_2'}),{mode:'term',termId:'2569_2'});
 assert.throws(()=>normalizeBackupScope({mode:'term',termId:'../bad'}));

 const rows=[
  {path:'profiles/T',data:{role:'teacher',active:true}},
  {path:'rooms/R',data:{code:'R',name:'Room',active:true}},
  {path:'subjects/ENG',data:{code:'ENG',name:'English',active:true}},
  {path:'terms/2569_2',data:{code:'2569_2',name:'2/2569',active:true}},
  {path:'terms/2569_1',data:{code:'2569_1',name:'1/2569',active:false}},
  {path:'students/S',data:{code:'S',name:'Student',active:true}},
  {path:'teachingAssignments/C2',data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'2569_2',active:true}},
 ];
 const termBackup={format:'gradeflow-firestore-v1',project:'gradeflow-next',scope:{mode:'term',termId:'2569_2'},rows};
 const okReport=inspectBackup(termBackup);
 assert.deepEqual(okReport.issues,[]);
 assert.deepEqual(backupScope(termBackup),{mode:'term',termId:'2569_2'});

 const crossTerm={
  ...termBackup,
  rows:[...rows,{path:'teachingAssignments/C1',data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'2569_1',active:true}}],
 };
 const badReport=inspectBackup(crossTerm);
 assert.ok(badReport.issues.some(i=>i.includes('พบรายวิชานอกภาคเรียนที่ระบุ')));

 const tooManyRows=Array.from({length:MAX_ROWS+1},(_,i)=>({path:`students/S${i}`,data:{code:`S${i}`,name:`N${i}`,active:true}}));
 assert.throws(()=>inspectBackup({format:'gradeflow-firestore-v1',project:'gradeflow-next',rows:tooManyRows}));
});
