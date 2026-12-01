import {planAcademicRecovery} from '../lib/academic-recovery.ts';
import {academicRecoveryPreview} from '../lib/academic-backup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectBackup,allowedPath,compareBackup,backupRows,planMasterRecovery} from '../lib/backup.ts';
const payload=rows=>({format:'gradeflow-firestore-v1',project:'gradeflow-next',rows});
test('allow only known paths and reject duplicates',()=>{assert.equal(allowedPath('teachingAssignments/C/work/W/submissions/S/history/H'),true);assert.equal(allowedPath('legacyArchives/C/assignments/A/students/S'),true);assert.equal(allowedPath('secrets/S'),false);const row={path:'students/S',data:{name:'Example'}};assert.throws(()=>inspectBackup(payload([row,row])));assert.throws(()=>inspectBackup(payload([{path:'secrets/S',data:{}}])));});
test('detect missing links and invalid scores',()=>{const rows=[{path:'teachingAssignments/C',data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'1'}},{path:'teachingAssignments/C/work/W',data:{maxScore:10}},{path:'teachingAssignments/C/work/W/submissions/S',data:{studentId:'S',score:11,submitted:true}}];assert.ok(inspectBackup(payload(rows)).issues.length>=6);});
test('valid references and zero score',()=>{const rows=['profiles/T','rooms/R','subjects/ENG','terms/1','students/S'].map(path=>({path,data:{}}));rows.push({path:'teachingAssignments/C',data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'1'}},{path:'teachingAssignments/C/roster/S',data:{}},{path:'teachingAssignments/C/work/W',data:{maxScore:10}},{path:'teachingAssignments/C/work/W/submissions/S',data:{studentId:'S',score:0,submitted:true}});assert.deepEqual(inspectBackup(payload(rows)).issues,[]);});

test('recovery comparison detects changed, missing and additional documents without mutating input',()=>{const a=[{path:'students/A',data:{name:'A',active:true}},{path:'students/B',data:{name:'B'}},{path:'students/C',data:{name:'C'}}];const b=[{path:'students/A',data:{active:true,name:'A'}},{path:'students/B',data:{name:'New B'}},{path:'students/D',data:{name:'D'}}];assert.deepEqual(compareBackup(a,b),{equal:1,missing:['students/C'],changed:['students/B'],extra:['students/D']});assert.equal(a[1].data.name,'B');assert.equal(backupRows(payload(a)).length,3);});

test('recovery selects missing active master records only, no privilege or score restoration',()=>{const rows=[{path:'students/001',data:{code:'001',name:'Example',active:true}},{path:'students/002',data:{code:'002',name:'Existing',active:true}},{path:'rooms/R',data:{code:'R',name:'Archived',active:false}},{path:'profiles/T',data:{role:'super_admin'}},{path:'teachingAssignments/C/work/W/submissions/S',data:{score:10}},{path:'subjects/E',data:{code:'wrong',name:'English',active:true}}];const plan=planMasterRecovery(rows,rows.filter(r=>r.path!=='students/002').map(r=>r.path));assert.deepEqual(plan.eligible,[{path:'students/001',code:'001',name:'Example'}]);assert.equal(plan.excluded.length,4);});

test('academic draft backup includes all five collections, preserves null and zero, and rejects broken audit chains',()=>{
 const rows=['profiles/T','rooms/R','subjects/ENG','terms/1','students/S'].map(path=>({path,data:{}}));
 const base='teachingAssignments/C',stamp={$type:'timestamp',seconds:1796094000,nanoseconds:0};
 rows.push({path:base,data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'1'}},{path:base+'/roster/S',data:{}},{path:base+'/work/W',data:{maxScore:10}});
 const values={character:[null,0,null,3,2,null,null,null],reading:[null,2,null,0,3],characterOverall:null,readingOverall:0,planned:20,attended:18};
 const old={midCents:null,finalCents:0},next={midCents:125,finalCents:0},bonus=base+'/termBonusDrafts/S';
 rows.push(
  {path:base+'/qualitativeAssessments/S',data:{studentId:'S',values,revision:1,updatedBy:'T',updatedAt:stamp}},
  {path:bonus,data:{studentId:'S',values:next,revision:2,updatedBy:'T',updatedAt:stamp,auditId:'H1'}},
  {path:bonus+'/history/H1',data:{before:old,after:next,revision:2,actor:'T',at:stamp}},
  {path:base+'/assessmentSettings/preset',data:{courseId:'C',values:{characterMask:26,readingMask:26},revision:1,updatedBy:'T',updatedAt:stamp}},
  {path:base+'/gradingSettings/profile',data:{courseId:'C',values:{template:'30-20-30-20',criteria:[8000,7500,7000,6500,6000,5500,5000],mode:'custom',decimals:0,thresholdCents:75,bonusEnabled:true},revision:1,updatedBy:'T',updatedAt:stamp}},
  {path:base+'/assignmentCategories/W',data:{workId:'W',values:{category:0},revision:1,updatedBy:'T',updatedAt:stamp}});
 const raw=payload(rows),report=inspectBackup(raw);
 assert.deepEqual(report.issues,[]);for(const k of ['qualitativeAssessments','termBonusDrafts','assessmentSettings','gradingSettings','assignmentCategories'])assert.equal(report.counts[k],1);
 assert.deepEqual(backupRows(raw),rows);
 assert.equal(allowedPath(base+'/assessmentSettings/other'),false);assert.equal(allowedPath(base+'/gradingSettings/profile/history/H/other/X'),false);
 for(const missing of [bonus+'/history/H1',base+'/roster/S',base+'/work/W'])assert.ok(inspectBackup(payload(rows.filter(r=>r.path!==missing))).issues.length);
 for(const invalid of [
  [bonus,{values:{midCents:5001,finalCents:0}}],
  [bonus,{auditId:'different'}],
  [bonus+'/history/H1',{revision:3}],
  [bonus+'/history/H1',{after:old}],
  [base+'/assessmentSettings/preset',{values:{characterMask:256,readingMask:26}}],
  [base+'/gradingSettings/profile',{values:{template:'wrong'}}],
  [base+'/assignmentCategories/W',{workId:'other'}],
  [base+'/qualitativeAssessments/S',{values:{...values,reading:[0,1,2,3,4]}}]
 ])assert.ok(inspectBackup(payload(rows.map(r=>r.path===invalid[0]?{...r,data:{...r.data,...invalid[1]}}:r))).issues.length);
 const diff=compareBackup(rows,rows.filter(r=>r.path!==bonus&&r.path!==bonus+'/history/H1'));
 assert.deepEqual(academicRecoveryPreview(diff.missing,diff.changed),{missing:[bonus,bonus+'/history/H1'],changed:[]});
 assert.equal(planMasterRecovery(rows,diff.missing).eligible.length,0);
});

test('safe academic recovery only plans missing revision-one drafts with exact active references',()=>{
 const base='teachingAssignments/C',stamp={$type:'timestamp',seconds:1796094000,nanoseconds:0};
 const parents=['profiles/T','rooms/R','subjects/ENG','terms/1'].map(path=>({path,data:{active:true}}));
 parents.push({path:'students/S',data:{code:'S',active:true,name:'Synthetic'}},{path:base,data:{teacherUid:'T',roomId:'R',subjectId:'ENG',termId:'1',active:true}},{path:base+'/roster/S',data:{studentId:'S',active:true}},{path:base+'/work/W',data:{active:true,title:'Demo',maxScore:10}});
 const row=(path,identity,values)=>({path:base+'/'+path,data:{...identity,values,revision:1,updatedBy:'T',updatedAt:stamp}});
 const bonus=row('termBonusDrafts/S',{studentId:'S'},{midCents:0,finalCents:null}),preset=row('assessmentSettings/preset',{courseId:'C'},{characterMask:26,readingMask:26}),work=row('assignmentCategories/W',{workId:'W'},{category:0});
 const source=[...parents,bonus,preset,work];
 const plan=planAcademicRecovery(source,[...parents,preset]);
 assert.deepEqual(plan.eligible.map(r=>r.path),[bonus.path,work.path]);assert.deepEqual(plan.eligible[0].values,{midCents:0,finalCents:null});
 assert.equal(planAcademicRecovery(source,source).eligible.length,0);
 const changed=parents.map(r=>r.path==='students/S'?{...r,data:{...r.data,name:'Changed'}}:r);
 assert.ok(planAcademicRecovery(source,changed).excluded.some(r=>r.path===bonus.path));
 const inactive=parents.map(r=>r.path===base?{...r,data:{...r.data,active:false}}:r);
 assert.equal(planAcademicRecovery(source,inactive).eligible.length,0);
 assert.ok(planAcademicRecovery(source,[...parents,{path:bonus.path+'/history/H',data:{}}]).excluded.some(r=>r.path===bonus.path));
 const v2={...bonus,data:{...bonus.data,revision:2,auditId:'H'}},history={path:bonus.path+'/history/H',data:{before:{midCents:null,finalCents:null},after:bonus.data.values,revision:2,actor:'T',at:stamp}};
 assert.equal(planAcademicRecovery([...parents,v2,history],parents).eligible.length,0);
 assert.throws(()=>planAcademicRecovery([...parents,v2],parents));
 assert.throws(()=>planAcademicRecovery(source,[...parents,parents[0]]));
});
