import test from 'node:test';
import assert from 'node:assert/strict';
import {decideTwoWay,suggestColumnMappings} from '../lib/sheet-two-way.ts';
import {sheetScoreColumns} from '../lib/sheet-grade-sync.ts';
const cell={max:5,webSubmitted:true,formula:false};
test('initial comparison preserves zero and blocks disagreement',()=>{
 assert.deepEqual(decideTwoWay({...cell,web:0,sheet:null}),{state:'toSheet',proposed:0});
 assert.deepEqual(decideTwoWay({...cell,web:null,sheet:0,webSubmitted:false}),{state:'toWeb',proposed:0});
 assert.deepEqual(decideTwoWay({...cell,web:4,sheet:5}),{state:'conflict'});
 assert.deepEqual(decideTwoWay({...cell,web:null,sheet:''}),{state:'same'});
});
test('last verified common score distinguishes both edits and refuses clearing',()=>{
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:4,sheet:3}),{state:'toSheet',proposed:4});
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:3,sheet:5}),{state:'toWeb',proposed:5});
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:4,sheet:5}),{state:'conflict'});
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:3,sheet:''}),{state:'clearReview'});
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:null,sheet:4}),{state:'clearReview'});
 assert.deepEqual(decideTwoWay({...cell,baseline:3,web:4,sheet:4}),{state:'same'});
});
test('formula, invalid scores, unsubmitted scored web and invalid baseline never propose writes',()=>{
 for(const v of [NaN,Infinity,-1,6,'5',{},undefined])assert.equal(decideTwoWay({...cell,web:v,sheet:2}).state,'invalid');
 assert.equal(decideTwoWay({...cell,web:4,sheet:3,formula:true}).state,'protected');
 assert.equal(decideTwoWay({...cell,web:4,sheet:3,webSubmitted:false}).state,'invalid');
 assert.equal(decideTwoWay({...cell,web:4,sheet:3,baseline:6}).state,'invalid');
});
test('unique mapping only; repeated chapters and duplicate assignments require confirmation',()=>{
 const cols=[{column:5,label:'คะแนนกลางภาค · บทที่ 6 · หนังสือ',maxScore:3},{column:11,label:'คะแนนกลางภาค · บทที่ 8 · หนังสือ',maxScore:3},{column:22,label:'คะแนนปลายภาค · บทที่ 8 · หนังสือ',maxScore:3}];
 const works=[{id:'a',title:'บทที่ 6 หนังสือ',maxScore:3},{id:'b',title:'บทที่ 8 หนังสือ',maxScore:3},{id:'c',title:'บทที่ 6 หนังสือ',maxScore:2}];
 assert.deepEqual(suggestColumnMappings(works,cols).map(x=>x.suggested),[5,null,null]);
 assert.deepEqual(suggestColumnMappings([works[0],{...works[0],id:'d'}],cols).map(x=>x.suggested),[null,null]);
});
test('synthetic four-row gradebook preserves subtotal and grade formula columns',()=>{
 const headers=[['ที่','ชื่อ','','กลางภาค','','','รวมและตัดเกรด'],['','','','บทที่ 6','','','เกรด'],['','','','หนังสือ','ใบงาน','รวม',''],['','','',3,2,5,100]];
 assert.deepEqual(sheetScoreColumns(headers,[6,7]).map(x=>x.column),[4,5]);
});


import {pilotBinding,parsePilotSheet} from '../lib/sheet-live-preview.ts';
const pilot={courseId:'synthetic-course',spreadsheetId:'synthetic_sheet_id',sheetId:12,lastRow:6,columnCount:8};
const value=x=>x===null?{}:{userEnteredValue:typeof x==='number'?{numberValue:x}:{stringValue:x}};
const row=(...v)=>({values:v.map(value)});
const data={spreadsheetId:pilot.spreadsheetId,sheets:[{properties:{sheetId:12,title:'Synthetic',sheetType:'GRID',gridProperties:{rowCount:100,columnCount:8}},merges:[{sheetId:12,startRowIndex:4,endRowIndex:6,startColumnIndex:1,endColumnIndex:3}],protectedRanges:[{range:{sheetId:12,startRowIndex:4,endRowIndex:6,startColumnIndex:6,endColumnIndex:7}}],data:[{rowData:[row('ที่','ชื่อ',null,'คะแนน'),row(null,null,null,'บท 6',null,'รวม','สอบ','งาน'),row(null,null,null,'หนังสือ','ใบงาน'),row(null,null,null,3,2,5,20,2),row(1,'Synthetic A',null,0,2,null,10,1),row(2,'Synthetic B',null,3,null,null,11,null)]}]}]};
data.sheets[0].data[0].rowData[4].values[5]={userEnteredValue:{formulaValue:'=D5+E5'},effectiveValue:{numberValue:2}};
data.sheets[0].data[0].rowData[5].values[7]={effectiveValue:{numberValue:2}};
test('pilot binding is exact, bounded and rejects arbitrary course or malformed sheet',()=>{
 assert.deepEqual(pilotBinding(JSON.stringify(pilot),'synthetic-course'),pilot);
 for(const p of [{...pilot,lastRow:505},{...pilot,sheetId:-1},{...pilot,spreadsheetId:'https://example.com'},{...pilot,other:true}])assert.equal(pilotBinding(JSON.stringify(p),'synthetic-course'),null);
 assert.equal(pilotBinding(JSON.stringify(pilot),'another-course'),null);
});
test('live preview protects formulas, spills, merges and protected columns without losing zero',()=>{
 const result=parsePilotSheet(data,pilot);
 assert.deepEqual(result.columns.map(c=>c.column),[4,5]);assert.equal(result.rows[0].cells[3].value,0);assert.equal(result.rows[0].cells[5].formula,true);
 assert.equal(result.warnings.length,2);assert.equal(result.rows[0].studentId,undefined);
});
test('live preview fails closed on changed sheet scope or appended roster',()=>{
 const bad=structuredClone(data);bad.sheets[0].data[0].rowData.push(row(3,'Synthetic C'));
 assert.throws(()=>parsePilotSheet(bad,pilot),/extended/);
 assert.throws(()=>parsePilotSheet(data,{...pilot,columnCount:9}));
 assert.throws(()=>parsePilotSheet(data,{...pilot,sheetId:99}));
});
test('cleared baseline is always a review even when both sides blank',()=>assert.equal(decideTwoWay({...cell,baseline:3,web:null,sheet:null}).state,'clearReview'));

import {buildReviewDraft,restoreReviewDraft} from '../lib/sheet-two-way.ts';
const draftScope=JSON.stringify(['synthetic-project','synthetic-teacher','course','work',4]);
const draftRows=[
 {studentId:'00001',row:5,webScore:0,sheetScore:2,state:'conflict'},
 {studentId:'00002',row:6,webScore:4,sheetScore:3,state:'conflict'},
 {studentId:'00003',row:7,webScore:2,sheetScore:2,state:'same'},
];
test('portable review draft restores explicit choices and preserves zero',()=>{
 const raw=buildReviewDraft(draftScope,draftRows,{'00001':'web','00002':'sheet'});
 assert.deepEqual(restoreReviewDraft(raw,draftScope,draftRows),{'00001':'web','00002':'sheet'});
 assert.equal(JSON.parse(raw).entries[0].web,0);
});
test('draft rejects changed scope, row, either score, conflict state and duplicate entries',()=>{
 const raw=buildReviewDraft(draftScope,draftRows,{'00001':'web','00002':'sheet'});
 assert.throws(()=>restoreReviewDraft(raw,'different teacher or course',draftRows));
 for(const change of [{row:9},{webScore:1},{sheetScore:3},{state:'protected'},{state:'same'}]){
  assert.throws(()=>restoreReviewDraft(raw,draftScope,[{...draftRows[0],...change},...draftRows.slice(1)]));
 }
 const duplicate=JSON.parse(raw);duplicate.entries.push(duplicate.entries[0]);
 assert.throws(()=>restoreReviewDraft(JSON.stringify(duplicate),draftScope,draftRows));
 assert.throws(()=>restoreReviewDraft(raw,draftScope,[...draftRows,draftRows[0]]));
});
test('draft rejects invalid choice, nonconflicts, blank scores, malformed or oversized file',()=>{
 for(const choices of [{},{'00003':'sheet'},{'unknown':'sheet'},{'00001':'clear'}])assert.throws(()=>buildReviewDraft(draftScope,draftRows,choices));
 assert.throws(()=>buildReviewDraft(draftScope,[{...draftRows[0],webScore:null}],{'00001':'web'}));
 for(const raw of ['not-json','null','{}',' '.repeat(262145)])assert.throws(()=>restoreReviewDraft(raw,draftScope,draftRows));
});

import {buildSyncMemory,readSyncMemory} from '../lib/sheet-two-way.ts';
const memoryRows=[
 {studentId:'00001',row:5,webScore:0,sheetScore:0,state:'same'},
 {studentId:'00002',row:6,webScore:3,sheetScore:3,state:'same'},
 {studentId:'00003',row:7,webScore:2,sheetScore:4,state:'conflict'},
 {studentId:'00004',row:8,webScore:null,sheetScore:null,state:'same'},
 {studentId:'00005',row:9,webScore:3,sheetScore:3,state:'protected'},
];
test('memory requires teacher confirmation and only retains equal numeric scores including zero',()=>{
 assert.throws(()=>buildSyncMemory(draftScope,5,memoryRows,false));
 const raw=buildSyncMemory(draftScope,5,memoryRows,true);
 assert.deepEqual([...readSyncMemory(raw,draftScope,5,memoryRows)],[['00001',0],['00002',3]]);
 assert.throws(()=>buildSyncMemory(draftScope,5,memoryRows.slice(2),true));
});
test('restored memory detects either changed side, both edits, and never clears scores automatically',()=>{
 const raw=buildSyncMemory(draftScope,5,memoryRows,true);
 const next=memoryRows.map((r,i)=>i===0?{...r,webScore:1,state:'conflict'}:i===1?{...r,sheetScore:4,state:'conflict'}:r);
 const mem=readSyncMemory(raw,draftScope,5,next);
 const decide=(id,web,sheet)=>decideTwoWay({...cell,baseline:mem.get(id),web,sheet});
 assert.deepEqual(decide('00001',1,0),{state:'toSheet',proposed:1});
 assert.deepEqual(decide('00002',3,4),{state:'toWeb',proposed:4});
 assert.equal(decide('00002',2,4).state,'conflict');
 assert.equal(decide('00002',3,'').state,'clearReview');
 assert.equal(decide('00003',2,4).state,'conflict');
 assert.equal(decideTwoWay({...cell,baseline:mem.get('00002'),web:3,sheet:4,formula:true}).state,'protected');
});
test('memory rejects wrong scope, maximum, moved students, duplicates, and malformed score values',()=>{
 const raw=buildSyncMemory(draftScope,5,memoryRows,true);
 assert.throws(()=>readSyncMemory(raw,'wrong room',5,memoryRows));
 assert.throws(()=>readSyncMemory(raw,draftScope,6,memoryRows));
 assert.throws(()=>readSyncMemory(raw,draftScope,5,[{...memoryRows[0],row:12},...memoryRows.slice(1)]));
 for(const v of [-1,6,null,'0']){
  const obj=JSON.parse(raw);obj.entries[0].score=v;
  assert.throws(()=>readSyncMemory(JSON.stringify(obj),draftScope,5,memoryRows));
 }
 const dup=JSON.parse(raw);dup.entries.push(dup.entries[0]);
 assert.throws(()=>readSyncMemory(JSON.stringify(dup),draftScope,5,memoryRows));
 assert.throws(()=>readSyncMemory(raw,draftScope,5,[...memoryRows,memoryRows[0]]));
 assert.throws(()=>readSyncMemory(' '.repeat(262145),draftScope,5,memoryRows));
});

import {buildReviewHistory} from '../lib/sheet-two-way.ts';
const recordedAt='2026-12-01T07:00:00.000Z';
const historyRows=[
 {studentId:'00001',row:5,webScore:0,sheetScore:3,state:'toWeb'},
 {studentId:'00002',row:6,webScore:4,sheetScore:3,state:'toSheet'},
 {studentId:'00003',row:7,webScore:2,sheetScore:4,state:'conflict'},
 {studentId:'00004',row:8,webScore:2,sheetScore:'',state:'clearReview'},
 {studentId:'00005',row:9,webScore:3,sheetScore:{formula:'=secret'},state:'protected'},
 {studentId:'00006',row:10,webScore:1,sheetScore:'private invalid text',state:'invalid'},
 {studentId:'00007',row:11,webScore:0,sheetScore:0,state:'same'},
];
const historyMemory=new Map([['00001',0],['00002',3],['00003',1],['00004',2]]);
test('review history records destinations and decisions without claiming writes',()=>{
 const h=buildReviewHistory(draftScope,5,historyRows,{'00003':'sheet'},historyMemory,recordedAt);
 assert.equal(h.writeStatus,'not-written');assert.equal(h.recordedAt,recordedAt);
 assert.deepEqual(h.entries.slice(0,3).map(x=>[x.destination,x.proposed,x.baseline]),[['web',3,0],['sheet',4,3],['web',4,1]]);
 assert.equal(h.entries[3].proposed,undefined);
 assert.equal(h.entries[6].web,0);
 const raw=JSON.stringify(h);assert.ok(!raw.includes('secret'));assert.ok(!raw.includes('private invalid text'));
});
test('review history preserves unresolved conflicts and rejects stale state or invalid scope',()=>{
 const h=buildReviewHistory(draftScope,5,historyRows,{},historyMemory,recordedAt);
 assert.equal(h.entries[2].choice,undefined);assert.equal(h.entries[2].proposed,undefined);
 assert.throws(()=>buildReviewHistory(draftScope,5,historyRows,{'00001':'sheet'},historyMemory,recordedAt));
 assert.throws(()=>buildReviewHistory(draftScope,5,[{...historyRows[0],state:'same'},...historyRows.slice(1)],{},historyMemory,recordedAt));
 assert.throws(()=>buildReviewHistory('',5,historyRows,{},historyMemory,recordedAt));
 assert.throws(()=>buildReviewHistory(draftScope,5,historyRows,{},historyMemory,'bad-date'));
 assert.throws(()=>buildReviewHistory(draftScope,5,historyRows,{},new Map([['unknown',1]]),recordedAt));
});

import {previewReviewRecovery} from '../lib/sheet-two-way.ts';
const recoveryRecord=buildReviewHistory(draftScope,5,historyRows,{'00003':'sheet'},historyMemory,recordedAt);
const recoveryJournal=JSON.stringify({version:1,kind:'gradeflow-sync-review-journal',writeStatus:'not-written',records:[recoveryRecord]});
test('recovery preview distinguishes hypothetical matching scores from unchanged and newer edits',()=>{
 const current=historyRows.map((r,i)=>i===0?{...r,webScore:3,state:'same'}:i===1?{...r,sheetScore:5,state:'conflict'}:r);
 const result=previewReviewRecovery(recoveryJournal,draftScope,5,current);
 assert.deepEqual(result.rows.map(x=>[x.studentId,x.state]),[['00001','candidate'],['00002','changed'],['00003','unchanged']]);
 assert.equal(result.rows[0].before,0);
 const changedSource=current.map((r,i)=>i===0?{...r,sheetScore:4,state:'conflict'}:r);
 assert.equal(previewReviewRecovery(recoveryJournal,draftScope,5,changedSource).rows[0].state,'changed');
 const protectedTarget=current.map((r,i)=>i===0?{...r,state:'protected'}:r);
 assert.equal(previewReviewRecovery(recoveryJournal,draftScope,5,protectedTarget).rows[0].state,'blocked');
});
test('recovery never proposes clearing previously blank destination and rejects modified journal',()=>{
 const rows=[{studentId:'00001',row:5,webScore:null,sheetScore:2,state:'toWeb'}];
 const rec=buildReviewHistory(draftScope,5,rows,{},undefined,recordedAt);
 const raw=JSON.stringify({version:1,kind:'gradeflow-sync-review-journal',writeStatus:'not-written',records:[rec]});
 assert.equal(previewReviewRecovery(raw,draftScope,5,[{...rows[0],webScore:2,state:'same'}]).rows[0].state,'blankReview');
 assert.throws(()=>previewReviewRecovery(recoveryJournal,'wrong class',5,historyRows));
 assert.throws(()=>previewReviewRecovery(recoveryJournal,draftScope,6,historyRows));
 assert.throws(()=>previewReviewRecovery(recoveryJournal,draftScope,5,[{...historyRows[0],row:12},...historyRows.slice(1)]));
 const edited=JSON.parse(recoveryJournal);edited.records[0].entries[0].proposed=5;
 assert.throws(()=>previewReviewRecovery(JSON.stringify(edited),draftScope,5,historyRows));
 edited.writeStatus='written';
 assert.throws(()=>previewReviewRecovery(JSON.stringify(edited),draftScope,5,historyRows));
});

import {planSyntheticSync,rehearseSyntheticSync} from '../lib/sheet-sync-rehearsal.ts';
const simCell=(score,revision=1,protectedCell=false)=>({score,revision,protected:protectedCell});
const syntheticSync={scope:'synthetic-course-work-tab',max:5,rows:[
 {studentId:'00001',row:5,web:simCell(0),sheet:simCell(null)},
 {studentId:'00002',row:6,web:simCell(2),sheet:simCell(4),baseline:2},
 {studentId:'00003',row:7,web:simCell(3),sheet:simCell(5),baseline:1},
 {studentId:'00004',row:8,web:simCell(1),sheet:simCell(4,1,true)},
 {studentId:'00005',row:9,web:simCell(3),sheet:simCell(null),baseline:3},
]};
test('synthetic two-way sync requires confirmation, preserves zero and excludes protected and unresolved cells',()=>{
 const plan=planSyntheticSync(syntheticSync,{'00003':'web'});
 assert.deepEqual(plan.operations.map(x=>[x.studentId,x.destination,x.value]),[['00001','sheet',0],['00002','web',4],['00003','sheet',3]]);
 assert.throws(()=>rehearseSyntheticSync(plan,syntheticSync,false));
 const result=rehearseSyntheticSync(plan,syntheticSync,true);
 assert.deepEqual(result.receipts.map(x=>x.state),['applied','applied','applied']);
 assert.equal(result.snapshot.rows[0].sheet.score,0);
 assert.equal(result.snapshot.rows[1].web.revision,2);
 assert.equal(syntheticSync.rows[0].sheet.score,null);
 assert.equal(result.snapshot.rows[3].sheet.score,4);
 assert.equal(result.snapshot.rows[4].sheet.score,null);
 assert.throws(()=>planSyntheticSync(syntheticSync,{'00004':'web'}));
});
test('synthetic sync stops at changed revision even when score is identical, and blocks moved rows',()=>{
 const plan=planSyntheticSync(syntheticSync,{'00003':'web'});
 const latest=structuredClone(syntheticSync);latest.rows[1].sheet.revision++;
 const result=rehearseSyntheticSync(plan,latest,true);
 assert.deepEqual(result.receipts.map(x=>x.state),['applied','blocked','not-attempted']);
 assert.equal(result.snapshot.rows[1].web.score,2);
 const moved=structuredClone(syntheticSync);moved.rows[0].row=20;
 assert.equal(rehearseSyntheticSync(plan,moved,true).receipts[0].state,'blocked');
 assert.throws(()=>rehearseSyntheticSync(plan,{...latest,scope:'wrong-room'},true));
});
test('synthetic sync records partial failure and lost acknowledgement without blindly retrying',()=>{
 const plan=planSyntheticSync(syntheticSync,{'00003':'web'});
 const failed=rehearseSyntheticSync(plan,syntheticSync,true,{failAt:1});
 assert.deepEqual(failed.receipts.map(x=>x.state),['applied','blocked','not-attempted']);
 const uncertain=rehearseSyntheticSync(plan,syntheticSync,true,{unknownAt:1});
 assert.deepEqual(uncertain.receipts.map(x=>x.state),['applied','unknown','not-attempted']);
 assert.equal(uncertain.snapshot.rows[1].web.score,4);
 const retry=rehearseSyntheticSync(plan,uncertain.snapshot,true,{previous:uncertain.receipts});
 assert.deepEqual(retry.receipts.map(x=>x.state),['blocked','not-attempted','not-attempted']);
 assert.equal(retry.snapshot.rows[1].web.revision,2);
 const altered=structuredClone(plan);altered.operations[0].value=5;
 assert.throws(()=>rehearseSyntheticSync(altered,syntheticSync,true));
});

test('Sheets read-only pilot requires both the preview runtime and preview Firebase build', async () => {
 const {livePreviewEnabled} = await import('../lib/sheet-live-server.ts');
 const staging = {VERCEL:'1', VERCEL_ENV:'preview', SHEETS_PILOT_READ_ENABLED:'true'};
 assert.equal(livePreviewEnabled(staging, 'preview'), true);
 for (const mode of ['production', 'emulator', 'disabled', undefined]) {
  assert.equal(livePreviewEnabled(staging, mode), false);
 }
 for (const env of [
  {...staging, VERCEL_ENV:'production'}, {...staging, VERCEL:'0'},
  {...staging, SHEETS_PILOT_READ_ENABLED:undefined},
  {...staging, FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},
  {...staging, FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},
 ]) assert.equal(livePreviewEnabled(env, 'preview'), false);
});
