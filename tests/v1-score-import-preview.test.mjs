import test from 'node:test';
import assert from 'node:assert/strict';
import {parseScoreCsv,mapScoreRows,previewScoreImport} from '../lib/v1-score-import-preview.ts';
const roster=[{id:'00123',active:true},{id:'SYN-002',active:true},{id:'SYN-003',active:false}];
const r=(id,score)=>({row:2,id,score});
const p=(rows,extra={})=>previewScoreImport({rows,roster,submissions:[],targetMax:20,...extra});
test('V1 import BOM, CRLF and escaped quote',()=>assert.deepEqual(parseScoreCsv('\uFEFFStudent ID,Score,Name\r\n00123,0,"A, ""B"""\r\n').body,[['00123','0','A, "B"']]));
test('V1 leading zero and real zero',()=>{const v=p(mapScoreRows(parseScoreCsv('ID,Score\n00123,0'),0,1));assert.equal(v.proposedChanges,1);assert.equal(v.rows[0].id,'00123');assert.equal(v.rows[0].score,0)});
test('V1 blank skips existing score',()=>{const v=p([r('00123','')],{submissions:[{id:'00123',submitted:true,score:9}]});assert.equal(v.rows[0].reason,'blank-score');assert.equal(v.proposedChanges,0)});
test('V1 invalid scores and IDs',()=>{for(const x of ['-1','21','=1+2',NaN,'1e1'])assert.equal(p([r('00123',x)]).errors,1);for(const id of [123,'UNKNOWN','SYN-003'])assert.equal(p([r(id,5)]).errors,1)});
test('V1 duplicate and invalid row block all proposals',()=>{assert.equal(p([r('00123',10),r('00123','')]).proposedChanges,0);assert.equal(p([r('00123',10),r('SYN-002',21)]).proposedChanges,0)});
test('V1 scaling and full score',()=>{assert.equal(p([r('00123',1)],{sourceMax:3}).rows[0].score,6.67);assert.equal(p([r('00123',20)]).rows[0].score,20)});
test('V1 unchanged and explicit preview of overwrite',()=>{const e={submissions:[{id:'00123',submitted:true,score:9,auditId:'old'}]};assert.equal(p([r('00123',9)],e).rows[0].reason,'unchanged');assert.equal(p([r('00123',10)],e).errors,1);assert.deepEqual(p([r('00123',10)],{...e,allowUpdates:true}).rows[0].expected,{submitted:true,score:9,auditId:'old'})});
test('V1 malformed CSV and mapping rejected',()=>{for(const s of ['a,b\n"x,1','a,b\n"x"z,1','a,b\n1','a,a\n1,2','a,b\nfoo\0,1'])assert.throws(()=>parseScoreCsv(s));assert.throws(()=>mapScoreRows(parseScoreCsv('ID,Score\n00123,0'),0,0))});
test('V1 invalid max and ambiguous snapshot rejected',()=>{assert.throws(()=>p([r('00123',1)],{targetMax:0}));assert.throws(()=>p([r('00123',1)],{roster:[...roster,roster[0]]}))});

import {parseXlsx} from '../lib/v1-score-xlsx-browser.mjs';
test('V1 XLSX rejects non-ZIP bytes and oversize before XML parsing',async()=>{await assert.rejects(parseXlsx(new ArrayBuffer(22)),/unsupported ZIP/);await assert.rejects(parseXlsx(new ArrayBuffer(2*1024*1024+1)),/file size/)});
test('V1 XLSX mapping retains numeric ID type and source row',()=>{const rows=mapScoreRows({header:['ID','Score'],body:[[123,0],['00123',0]],rowNumbers:[4,8]},0,1);assert.equal(rows[0].id,123);assert.equal(rows[1].row,8);assert.equal(p(rows).errors,1)});
