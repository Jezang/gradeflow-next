import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {changePersonalLink,readPersonalLink,validPersonalLink} from '../lib/student-personal-link.ts';
const version='a'.repeat(32);
function fake(){
 const rows=new Map(Object.entries({'profiles/admin':{active:true,role:'admin'},'profiles/teacher':{active:true,role:'teacher'},'portalConfig/student':{enabled:true},'portalConfig/studentScoreWindow':{opensAt:10,closesAt:20,version},'students/a':{code:'00001',active:true},'students/b':{code:'00002',active:true},'terms/t':{name:'Term'}}));
 const doc=path=>({path});
 const collection=path=>({path,limit(){return this},where(key,op,value){return {...this,filter:[key,value]}}});
 const snap=(path,data)=>({id:path.split('/').at(-1),exists:!!data,get:key=>data?.[key],data:()=>data});
 const get=async ref=>{if(ref.limit){const docs=[...rows].filter(([path,data])=>path.startsWith(ref.path+'/')&&path.split('/').length===ref.path.split('/').length+1&&(!ref.filter||data[ref.filter[0]]===ref.filter[1])).map(([path,data])=>snap(path,data));return {docs,size:docs.length}}return snap(ref.path,rows.get(ref.path))};
 const db={doc,collection,runTransaction:async fn=>fn({get,getAll:(...refs)=>Promise.all(refs.map(get)),set:(ref,data)=>rows.set(ref.path,data),create:(ref,data)=>{assert.ok(!rows.has(ref.path));rows.set(ref.path,data)},delete:ref=>rows.delete(ref.path)})};
 return {db,rows};
}
test('only administrator issues private link, hash at rest, and own active grant reads',async()=>{const {db,rows}=fake();assert.equal(await changePersonalLink(db,'teacher','00001','issue',()=>15),null);const a=await changePersonalLink(db,'admin','00001','issue',()=>15);assert.ok(validPersonalLink(a.token));assert.equal(rows.has('studentPersonalScoreLinks/'+a.token),false);const hash=createHash('sha256').update(a.token).digest('hex');assert.equal(rows.get('studentPersonalScoreLinks/'+hash).studentId,'a');assert.deepEqual(await readPersonalLink(db,a.token,undefined,()=>15),{terms:[{id:'t',label:'Term'}],expiresAt:20});assert.equal(await readPersonalLink(db,'0'.repeat(64),undefined,()=>15),null)});
test('close, rotation, reschedule, inactivity and revoke invalidate links',async()=>{const {db,rows}=fake();const a=await changePersonalLink(db,'admin','00001','issue',()=>15);assert.equal(await readPersonalLink(db,a.token,undefined,()=>20),null);const b=await changePersonalLink(db,'admin','00001','issue',()=>15);assert.equal(await readPersonalLink(db,a.token,undefined,()=>15),null);rows.set('portalConfig/studentScoreWindow',{opensAt:10,closesAt:20,version:'b'.repeat(32)});assert.equal(await readPersonalLink(db,b.token,undefined,()=>15),null);const c=await changePersonalLink(db,'admin','00001','issue',()=>15);rows.set('students/a',{code:'00001',active:false});assert.equal(await readPersonalLink(db,c.token,undefined,()=>15),null);rows.set('students/a',{code:'00001',active:true});assert.deepEqual(await changePersonalLink(db,'admin','00001','revoke',()=>15),{revoked:true});assert.equal(await readPersonalLink(db,c.token,undefined,()=>15),null)});
