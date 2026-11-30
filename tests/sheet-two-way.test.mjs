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
