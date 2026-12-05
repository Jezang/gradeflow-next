import test from 'node:test';import assert from 'node:assert/strict';
import {parseScoreCsv,parseScoreCells,parseScoreXlsx,previewScoreFile} from '../lib/score-file-import.ts';
const roster=[{id:'00001',no:1,score:null,submitted:false},{id:'00002',no:2,score:15,submitted:true}];
const base={idCol:0,scoreCol:1,mode:'id',roster,max:20,numberingReady:true,confirmed:true};
test('CSV preserves zero and leading zeroes; conflict requires review',()=>{
 const p=previewScoreFile({...base,file:parseScoreCsv('ID,Score\n00001,0\n00002,18\n99999,12')});
 assert.deepEqual(p.results.map(r=>[r.state,r.proposed]),[['proposed',0],['conflict',18]]);assert.equal(p.unmatched,1);
});
test('Excel cell data supports text identifiers and numeric scores; rejects formulas',()=>{
 const p=previewScoreFile({...base,file:parseScoreCells([['รหัส','คะแนน'],['00001',12.5],['00002',null]])});
 assert.equal(p.results[0].proposed,12.5);assert.equal(p.results[1].state,'missing');
 assert.throws(()=>parseScoreCells([['ID','Score'],['00001',{formula:'1+1',result:2}]]));
});
test('roll match requires confirmed numbering and rejects duplicate numbers',()=>{
 const file=parseScoreCsv('No,Score\n1,4\n2,20');
 assert.equal(previewScoreFile({...base,mode:'roll',file}).results[0].proposed,4);
 assert.throws(()=>previewScoreFile({...base,mode:'roll',file,numberingReady:false}));
 assert.throws(()=>previewScoreFile({...base,mode:'roll',file,roster:[roster[0],{...roster[1],no:1}]}));
});
test('duplicate, over-maximum, missing, and excessive precision cannot be imported',()=>{
 for(const [csv,state] of [['ID,Score\n00001,1\n00001,2','duplicate'],['ID,Score\n00001,21','invalid'],['ID,Score\n00001,','missing'],['ID,Score\n00001,1.234','invalid']]){
  assert.equal(previewScoreFile({...base,file:parseScoreCsv(csv)}).results[0].state,state);
 }
 assert.throws(()=>previewScoreFile({...base,confirmed:false,file:parseScoreCsv('ID,Score\n00001,2')}));
});

test('real XLSX workbook bytes preserve text IDs, zeros and reject formula and multiple-sheet files',async()=>{
 const {default:{Workbook}}=await import('exceljs');
 const wb=new Workbook(),sheet=wb.addWorksheet('Scores');
 sheet.addRows([['ID','Score'],['00001',0],['00002',18.5]]);
 const bytes=async()=>{const b=new Uint8Array(await wb.xlsx.writeBuffer());return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};
 const file=await parseScoreXlsx(await bytes());
 assert.deepEqual(file.rows,[['00001','0'],['00002','18.5']]);
 assert.deepEqual(previewScoreFile({...base,file}).results.map(r=>r.proposed),[0,18.5]);
 sheet.getCell('B2').value={formula:'1+1',result:2};
 await assert.rejects(parseScoreXlsx(await bytes()));
 sheet.getCell('B2').value=0;
 wb.addWorksheet('Other');
 await assert.rejects(parseScoreXlsx(await bytes()));
});
