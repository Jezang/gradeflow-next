import test from 'node:test';import assert from 'node:assert/strict';import {academicPreview,ACADEMIC_HEADERS,sgsClipboardPlan,sgsMockRows,sgsMockFill,SGS_MOCK_KEYS} from '../lib/academic-bridge.ts';
const scores=[{weight:30,earned:28,possible:30,complete:true},{weight:20,earned:18,possible:20,complete:true},{weight:30,earned:20,possible:30,complete:true},{weight:20,earned:13.5,possible:20,complete:true}];
const base={scope:{course:'demo',term:'2/2569',subject:'TEST',room:'demo'},rows:[{id:'00001',name:'Synthetic',scores,percent:79.5}],bonusEnabled:true,bonuses:{'00001':{mid:'5',final:'1'}},policy:{mode:'nearest',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'};
test('standard four parts stay separate from actual applied bonus and final rounding',()=>{const p=academicPreview(base);assert.equal(p.ready,1);assert.deepEqual(p.rows[0].cells,['00001','Synthetic',28,18,4,50,20,13.5,1,34.5,79.5,84.5,85,'4','พร้อมตรวจทาน']);assert.deepEqual(p.table[4],ACADEMIC_HEADERS)});
test('missing data remains blank and IDs must be unique and five-digit',()=>{const r={...base.rows[0],percent:null,scores:scores.map((s,i)=>i===3?{...s,complete:false}:s)};const p=academicPreview({...base,rows:[r]});assert.equal(p.ready,0);assert.equal(p.rows[0].cells[7],null);assert.equal(p.rows[0].cells[13],null);assert.throws(()=>academicPreview({...base,rows:[r,r]}));assert.throws(()=>academicPreview({...base,rows:[{...r,id:'1'}]}))});

test('SGS clipboard matches the entire roster by ID and preserves order, zeros and bonus distinction',()=>{
 const zeroScores=scores.map(s=>({...s,earned:0}));
 const p=academicPreview({...base,rows:[base.rows[0],{id:'00002',name:'Synthetic Two',scores:zeroScores,percent:0}]});
 const plan=sgsClipboardPlan(p,'00002\r\n00001','midExam');
 assert.equal(plan.values,'0\n18');assert.equal(plan.keyed,'00002\t0\n00001\t18');
 assert.equal(sgsClipboardPlan(p,'00002\n00001','roundedTotal').values,'0\n85');
 assert.equal(sgsClipboardPlan(p,'00002\n00001','midTotal').values,'0\n50');
 for(const ids of ['00001','00001\n00001','00001\n00003','1\n2','00001\n\n00002'])assert.throws(()=>sgsClipboardPlan(p,ids,'midExam'));
 assert.throws(()=>sgsClipboardPlan(p,'00001\n00002','unknown'));
});
test('SGS clipboard refuses incomplete, nonnumeric, out-of-range or over-precise results',()=>{
 const r={...base.rows[0],percent:null,scores:scores.map((s,i)=>i===3?{...s,complete:false}:s)};
 assert.throws(()=>sgsClipboardPlan(academicPreview({...base,rows:[r]}),'00001','midExam'));
 for(const value of [null,21,NaN,1.123456789]){
  const p=academicPreview(base);p.rows[0].cells[3]=value;
  assert.throws(()=>sgsClipboardPlan(p,'00001','midExam'));
 }
});

test('synthetic SGS rehearsal matches shuffled IDs, preserves zero, supports selected fields and is idempotent',()=>{
 const target=sgsMockRows(),partial=sgsMockFill(target,['midExam']);
 assert.equal(partial.filled,3);assert.deepEqual(partial.rows.map(r=>r.values.midExam),['15','0','18']);
 assert.ok(partial.rows.every(r=>r.values.beforeMid===''));assert.ok(target.every(r=>r.values.midExam===''));
 const full=sgsMockFill(partial.rows,SGS_MOCK_KEYS);
 assert.equal(full.filled,9);assert.equal(full.unchanged,3);
 assert.deepEqual(full.rows[1].values,{beforeMid:'0',midExam:'0',afterMid:'0',finalExam:'0'});
 assert.equal(sgsMockFill(full.rows,SGS_MOCK_KEYS).filled,0);
});
test('synthetic SGS rehearsal blocks all writes for conflicts, duplicate and missing IDs',()=>{
 for(const scenario of ['conflict','duplicate','missing']){
  const target=sgsMockRows(scenario),before=JSON.stringify(target);
  assert.throws(()=>sgsMockFill(target,SGS_MOCK_KEYS));assert.equal(JSON.stringify(target),before);
 }
 assert.throws(()=>sgsMockFill(sgsMockRows(),[]));assert.throws(()=>sgsMockFill(sgsMockRows(),['midExam','midExam']));
});
