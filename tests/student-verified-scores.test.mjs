import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readVerifiedStudentScores} from '../lib/student-verified-scores.ts';
const proof={uid:'student-a',version:'a'.repeat(32)};
function fake(overrides={}){
 const rows={'portalConfig/student':{enabled:true},'portalConfig/studentScoreWindow':{opensAt:10,closesAt:20},'studentPortalBindings/student-a':{active:true,uid:'student-a',studentId:'sid-a',credentialVersion:proof.version},'students/sid-a':{active:true},'studentPortalOwners/sid-a':{uid:'student-a',studentId:'sid-a'},...overrides};
 const reads=[];
 const ref=path=>({path,collection:suffix=>ref(path+'/'+suffix),limit:()=>ref(path)});
 const get=async target=>{reads.push(target.path);const data=rows[target.path];if(data)return {data:()=>data,get:k=>data[k]};return {size:0,docs:[],data:()=>undefined,get:()=>undefined}};
 const db={doc:ref,collection:ref,runTransaction:fn=>fn({get,getAll:(...refs)=>Promise.all(refs.map(get))})};
 return {db,reads};
}
test('closed or expired schedule denies score access',async()=>{for(const now of [9,20,21]){const {db,reads}=fake();assert.equal(await readVerifiedStudentScores(db,proof,()=>now),null);assert.ok(!reads.some(p=>p.startsWith('studentPortalViews/')))}});
test('valid proof reads only own projections and enforces expiry',async()=>{const {db,reads}=fake();assert.deepEqual(await readVerifiedStudentScores(db,proof,()=>15),{expiresAt:20,terms:[]});assert.ok(reads.includes('studentPortalViews/student-a/terms'));assert.ok(!reads.includes('studentPortalViews/student-b/terms'))});
test('rotated or unbound or inactive identity fails closed',async()=>{for(const over of [{'studentPortalBindings/student-a':{active:true,uid:'student-a',studentId:'sid-a',credentialVersion:'b'.repeat(32)}},{'studentPortalOwners/sid-a':{uid:'student-b',studentId:'sid-a'}},{'students/sid-a':{active:false}},{'portalConfig/student':{enabled:false}}]){const {db,reads}=fake(over);assert.equal(await readVerifiedStudentScores(db,proof,()=>15),null);assert.ok(!reads.some(p=>p.startsWith('studentPortalViews/')))}});
