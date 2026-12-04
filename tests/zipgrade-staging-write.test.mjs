import test from 'node:test';
import assert from 'node:assert/strict';
import {zipWriteEnvironment,validateZipWriteEntries} from '../lib/zipgrade-staging-write.ts';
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
 assert.throws(()=>validateZipWriteEntries({...t,workId:'../bad'},[e]));
});
