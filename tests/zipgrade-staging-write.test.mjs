import test from 'node:test';
import assert from 'node:assert/strict';
import {importZipGrade,zipWriteEnvironment,validateZipWriteEntries} from '../lib/zipgrade-staging-write.ts';
const t={courseId:'teacher__2-2__english__term',workId:'midterm',subject:'english',term:'term',room:'2/2',title:'สอบกลางภาค',period:'midterm',max:20};
const e={id:'00001',score:0,previous:null};
test('ZipGrade writes are disabled by default and always blocked for production',()=>{
 assert.equal(zipWriteEnvironment('production','gradeflow-next','true'),false);
 assert.equal(zipWriteEnvironment('preview','radeflow-next-staging','false'),false);
 assert.equal(zipWriteEnvironment('preview','other-project','true'),false);
 assert.equal(zipWriteEnvironment('preview','radeflow-next-staging','true'),true);
 assert.equal(zipWriteEnvironment('emulator','demo-gradeflow','true'),true);
});
test('review validation preserves zero, rejects duplicate, invalid, unchanged or ambiguous scores',()=>{
 assert.doesNotThrow(()=>validateZipWriteEntries(t,[e]));
 for(const rows of [[],[e,e],[{...e,id:'1'}],[{...e,score:21}],[{...e,previous:{score:0,submitted:true,auditId:'a',updatedAt:1}}],[{...e,previous:{score:null,submitted:false,auditId:null,updatedAt:null}}]])assert.throws(()=>validateZipWriteEntries(t,rows));
 assert.throws(()=>validateZipWriteEntries({...t,period:null},[e]));
 assert.doesNotThrow(()=>validateZipWriteEntries({...t,title:'คะแนนเก็บ',period:null},[e]));
 assert.throws(()=>validateZipWriteEntries({...t,workId:'../bad'},[e]));
});

test('whole-class import prevalidates every row before writing and batches confirmed scores in order',async()=>{
 const rows=Array.from({length:40},(_,i)=>({...e,id:String(i+1).padStart(5,'0')}));
 const batches=[];
 const progress=[];
 const commit=async batch=>batches.push(batch.map(row=>row.id));
 await assert.rejects(importZipGrade(t,[...rows,rows[0]],commit,async()=>true));
 await assert.rejects(importZipGrade(t,[...rows.slice(0,-1),{...rows.at(-1),score:21}],commit,async()=>true));
 assert.equal(batches.length,0);
 const result=await importZipGrade(t,rows,commit,async id=>{
  if(id===rows[3].id)throw Error('Projection temporarily unavailable');
  return true;
 },snapshot=>progress.push(snapshot));
 assert.deepEqual(batches.map(batch=>batch.length),[...Array(13).fill(3),1]);
 assert.deepEqual(batches.flat(),rows.map(row=>row.id));
 assert.ok(result.every(row=>row.state==='saved'));
 assert.deepEqual(result.filter(row=>row.projection==='pending').map(row=>row.id),[rows[3].id]);
 assert.equal(progress[0].length,3);
 assert.equal(progress.at(-1).length,40);
});
