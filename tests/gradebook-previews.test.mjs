import {prepareBonusSaveBatch} from '../lib/bonus-persistence.ts';
import {restoreWorkCategories,changedWorkCategories,workCategoryWritePlan,validateWorkCategory} from '../lib/assignment-memory.ts';
import {gradingProfileToStored,gradingProfileFromStored,gradingProfileWritePlan} from '../lib/grading-profile.ts';
import {blankBonus,bonusToStored,bonusFromStored,bonusWritePlan} from '../lib/bonus-persistence.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeWeightedGrades, weightedGradePreview } from '../lib/weighted-grade-preview.ts';
import { previewBulkRoster } from '../lib/bulk-roster-preview.ts';
import { matchesScoreFilter, parseQuickScore } from '../lib/quick-score.ts';

const students = [{ id: 'TEST001', name: 'Synthetic One' }, { id: 'TEST002', name: 'Synthetic Two' }];
const works = [
 { id: 'homework', title: 'Homework', maxScore: 20, scores: new Map([['TEST001', 0]]) },
 { id: 'exam', title: 'Exam', maxScore: 50, scores: new Map([['TEST001', 45], ['TEST002', 45]]) },
];

test('weighted grades preserve a real zero and defer grades when scores are missing', () => {
 const rows = summarizeWeightedGrades(students, works, [
  { weight: 40, workIds: ['homework'] }, { weight: 60, workIds: ['exam'] },
 ]);
 assert.deepEqual(rows.map(row => row.percent), [54, null]);
 assert.deepEqual(rows.map(row => row.scores[0].graded), [1, 0]);
});

test('weighted grades reject invalid weights and overlapping or omitted work', () => {
 assert.equal(summarizeWeightedGrades(students, works, [{ weight: 90, workIds: ['homework', 'exam'] }]), null);
 assert.equal(summarizeWeightedGrades(students, works, [{ weight: 100, workIds: ['exam', 'exam'] }]), null);
 assert.equal(summarizeWeightedGrades(students, works, [
  { weight: 90, workIds: ['homework', 'exam'] }, { weight: 10, workIds: [] },
 ]), null);
 const rows = summarizeWeightedGrades(students, works, [
  { weight: 0, workIds: ['homework'] }, { weight: 100, workIds: ['exam'] },
 ]);
 assert.deepEqual(rows.map(row => row.percent), [90, 90]);
});

test('bulk preview considers only explicit unique IDs and reflects active server records', () => {
 const master = [...students.map(row => ({ ...row, active: true })),
  { id: 'TEST003', name: 'Synthetic Three', active: false },
  { id: 'TEST004', name: 'Synthetic Four', active: true },
  { id: 'TEST005', name: 'Synthetic Five', active: true }];
 const roster = [{ id: 'TEST002', active: true }, { id: 'TEST004', active: false }];
 const result = previewBulkRoster('TEST001, TEST002\nTEST001 TEST003\nTEST004 TEST999 bad/id', master, roster);
 assert.deepEqual(result.map(({ id, status }) => [id, status]), [
  ['TEST001', 'new'], ['TEST002', 'enrolled'], ['TEST003', 'unavailable'],
  ['TEST004', 'reactivate'], ['TEST999', 'unavailable'], ['bad/id', 'invalid'],
 ]);
 assert.equal(previewBulkRoster(Array.from({ length: 501 }, (_, index) => 'T' + index).join(','), master, roster), null);
});

test('weighted previews reject malformed maximum scores even in zero-weight categories', () => {
 const categories = [{ weight: 0, workIds: ['homework'] }, { weight: 100, workIds: ['exam'] }];
 for (const maxScore of [-1, NaN, Infinity]) {
  assert.equal(summarizeWeightedGrades(students, [{ ...works[0], maxScore }, works[1]], categories), null);
 }
 assert.equal(weightedGradePreview([{ weight: 100, earned: Number.MAX_VALUE, possible: Number.MAX_VALUE, complete: true }]), 100);
});


test('bulk preview fails closed for ambiguous master or roster IDs without hiding valid peers', () => {
 const master = students.map(row => ({ ...row, active: true }));
 const duplicateMaster = [...master, { id: 'TEST001', name: 'Conflicting synthetic record', active: false }];
 assert.deepEqual(previewBulkRoster('TEST001 TEST002', duplicateMaster, []), [
  { id: 'TEST001', status: 'unavailable' },
  { id: 'TEST002', name: 'Synthetic Two', status: 'new' },
 ]);
 assert.deepEqual(previewBulkRoster('TEST001 TEST002', master, [
  { id: 'TEST001', active: true }, { id: 'TEST001', active: false },
 ]), [
  { id: 'TEST001', status: 'unavailable' },
  { id: 'TEST002', name: 'Synthetic Two', status: 'new' },
 ]);
});


test('quick score preserves zero and blank and rejects invalid maximums or score drafts', () => {
 assert.deepEqual(parseQuickScore('0', 10), {ok: true, value: 0});
 assert.deepEqual(parseQuickScore('  ', 10), {ok: true, value: null});
 assert.deepEqual(parseQuickScore('7.5', 10), {ok: true, value: 7.5});
 assert.deepEqual(parseQuickScore('10', 10), {ok: true, value: 10});
 for (const raw of ['-1', '10.1', 'Infinity', 'NaN', '0xA', '1e999', '1,5']) {
  assert.deepEqual(parseQuickScore(raw, 10), {ok: false});
 }
 for (const max of [0, -1, NaN, Infinity]) assert.deepEqual(parseQuickScore('', max), {ok: false});
});


test('score table filters distinguish zero, pending and absent scores and search by student', () => {
 const student = {id: 'TEST001', name: 'นักเรียน ตัวอย่าง'};
 const zero = {submitted: true, score: 0};
 const pending = {submitted: true, score: null};
 assert.equal(matchesScoreFilter(student, zero, 'test001', 'graded'), true);
 assert.equal(matchesScoreFilter(student, zero, '', 'ungraded'), false);
 assert.equal(matchesScoreFilter(student, pending, 'ตัวอย่าง', 'ungraded'), true);
 assert.equal(matchesScoreFilter(student, undefined, '', 'unsubmitted'), true);
 assert.equal(matchesScoreFilter(student, {submitted: false, score: 0}, '', 'graded'), false);
 assert.equal(matchesScoreFilter(student, {submitted: true, score: NaN}, '', 'ungraded'), true);
 assert.equal(matchesScoreFilter(student, pending, 'missing', 'all'), false);
});

test('persistent bonus drafts retain blank, explicit zero and exact hundredths with revision checks',()=>{
 const blank=blankBonus();assert.deepEqual(bonusToStored(blank),{midCents:null,finalCents:null});
 const draft={mid:'1.25',final:'0'},stored=bonusToStored(draft);assert.deepEqual(stored,{midCents:125,finalCents:0});assert.deepEqual(bonusFromStored(stored),draft);
 assert.equal(bonusWritePlan(null,0,blank).kind,'unchanged');assert.equal(bonusWritePlan(null,0,draft).kind,'create');
 const old={revision:1,values:stored};
 assert.equal(bonusWritePlan(old,1,{mid:'1.250'.slice(0,4),final:'0.00'}).kind,'unchanged');
 const plan=bonusWritePlan(old,1,{mid:'',final:'50'});assert.equal(plan.kind,'update');assert.equal(plan.revision,2);assert.deepEqual(plan.before,stored);assert.deepEqual(plan.values,{midCents:null,finalCents:5000});
 for(const mid of ['-1','50.01','1.234','NaN','abc'])assert.throws(()=>bonusToStored({mid,final:''}));
 for(const midCents of [5001,-1,0.1,undefined])assert.throws(()=>bonusFromStored({midCents,finalCents:0}));
 assert.throws(()=>bonusWritePlan(old,0,draft));assert.throws(()=>bonusWritePlan(null,1,draft));
});

test('standard grading profile preserves criteria, custom rounding and bonus choice with revision checks',()=>{
 const p={criteria:'80.25, 75, 70, 65, 60, 55, 50',policy:{mode:'custom',decimals:0,threshold:.75},bonusEnabled:true};
 const v=gradingProfileToStored(p);assert.deepEqual(v,{template:'30-20-30-20',criteria:[8025,7500,7000,6500,6000,5500,5000],mode:'custom',decimals:0,thresholdCents:75,bonusEnabled:true});
 assert.deepEqual(gradingProfileFromStored(v),p);
 assert.equal(gradingProfileWritePlan(null,0,p).kind,'create');
 const old={revision:1,values:v};assert.equal(gradingProfileWritePlan(old,1,p).kind,'unchanged');
 const change=gradingProfileWritePlan(old,1,{...p,bonusEnabled:false});assert.equal(change.revision,2);assert.equal(change.before.bonusEnabled,true);
 for(const criteria of ['80,80,70,65,60,55,50','80.123,75,70,65,60,55,50','101,75,70,65,60,55,50','80,75,70,65,60,55,0'])assert.throws(()=>gradingProfileToStored({...p,criteria}));
 for(const bad of [{...v,thresholdCents:0},{...v,thresholdCents:101},{...v,decimals:3},{...v,mode:'bad'},{...v,criteria:[8000,7500,7000,6500,6000,5500,5500]},{...v,bonusEnabled:'true'}])assert.throws(()=>gradingProfileFromStored(bad));
 assert.throws(()=>gradingProfileWritePlan(old,0,p));
});

test('assignment memory restores only active work IDs and never infers categories for new work',()=>{
 const saved={a:0,b:1,archived:3,c:null};
 assert.deepEqual(restoreWorkCategories(['b','a','new','c'],saved),{b:1,a:0});
 assert.deepEqual(changedWorkCategories(['a','b','new','c'],{a:0,b:2,new:3},saved),['b','new']);
 assert.deepEqual(changedWorkCategories(['a','b'],{},saved),['a','b']);
 assert.equal(workCategoryWritePlan(null,0,0).kind,'create');
 assert.equal(workCategoryWritePlan(null,0,null).kind,'unchanged');
 const old={revision:1,values:{category:0}};
 assert.equal(workCategoryWritePlan(old,1,0).kind,'unchanged');
 const cleared=workCategoryWritePlan(old,1,null);assert.equal(cleared.kind,'update');assert.equal(cleared.revision,2);assert.equal(cleared.before.category,0);
 assert.throws(()=>workCategoryWritePlan(old,0,2));
 for(const bad of [-1,4,1.5,'0',undefined])assert.throws(()=>validateWorkCategory(bad));
 assert.throws(()=>restoreWorkCategories(['a','a'],saved));assert.throws(()=>restoreWorkCategories(['a/b'],saved));
 assert.throws(()=>changedWorkCategories(['a'],{a:4},saved));
 const special=restoreWorkCategories(['__proto__'],JSON.parse('{"__proto__":0}'));assert.equal(Object.getPrototypeOf(special),Object.prototype);assert.equal(special['__proto__'],0);
});

test('bonus autosave batch preflight requires loaded revisions and validates all drafts before writing',()=>{
 const drafts={a:{mid:'1.25',final:'0'},b:{mid:'',final:'2'}},revisions={a:0,b:3};
 const batch=prepareBonusSaveBatch(['a','b'],drafts,revisions);
 assert.deepEqual(batch,[{id:'a',revision:0,draft:{mid:'1.25',final:'0'}},{id:'b',revision:3,draft:{mid:'',final:'2'}}]);
 drafts.a.mid='4';assert.equal(batch[0].draft.mid,'1.25');
 assert.deepEqual(prepareBonusSaveBatch(['b'],{},revisions),[{id:'b',revision:3,draft:{mid:'',final:''}}]);
 assert.throws(()=>prepareBonusSaveBatch(['a','new'],drafts,revisions));
 assert.throws(()=>prepareBonusSaveBatch(['a','b'],{...drafts,b:{mid:'51',final:''}},revisions));
 assert.throws(()=>prepareBonusSaveBatch(['a','a'],drafts,revisions));
 assert.throws(()=>prepareBonusSaveBatch([],drafts,revisions));
 assert.throws(()=>prepareBonusSaveBatch(['a'],drafts,{a:-1}));
 assert.throws(()=>prepareBonusSaveBatch(Array.from({length:51},(_,i)=>String(i)),{},{}));
});
