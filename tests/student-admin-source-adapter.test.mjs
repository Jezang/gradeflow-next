import test from 'node:test';
import assert from 'node:assert/strict';
import {adminSourceAdapter} from '../lib/student-admin-source-adapter.ts';
test('source adapter preserves query scope and bound',async()=>{const calls=[];const q={where(...a){calls.push(a);return this},limit(n){calls.push(n);return this}};const adapter=adminSourceAdapter({doc:p=>p,collection:p=>{calls.push(p);return q}},{getDocument:async()=>({exists:false,data:()=>undefined}),getQuery:async()=>({docs:[{id:'synthetic',data:()=>({termId:'t1'})}]})});assert.equal(await adapter.getDocument('terms/t1'),null);assert.deepEqual(await adapter.queryDocuments('teachingAssignments',{field:'termId',value:'t1'},501),[{id:'synthetic',data:{termId:'t1'}}]);assert.deepEqual(calls,['teachingAssignments',['termId','==','t1'],501]);await assert.rejects(adapter.queryDocuments('teachingAssignments',null,502))});

test('read-only adapter batches concurrent document reads and deduplicates within one transaction',async()=>{
 const batches=[];
 const store={doc:p=>p,collection:()=>{throw Error('unexpected query')}};
 const tx={getDocument:async()=>{throw Error('unexpected single read')},getDocuments:async refs=>{
  batches.push([...refs]);return refs.map(ref=>({exists:ref!=='missing',data:()=>({ref})}));
 },getQuery:async()=>({docs:[]})};
 const adapter=adminSourceAdapter(store,tx);
 const [a,b,c]=await Promise.all([adapter.getDocument('a'),adapter.getDocument('missing'),adapter.getDocument('a')]);
 assert.deepEqual(a,{ref:'a'});assert.equal(b,null);assert.deepEqual(c,a);
 assert.deepEqual(batches,[['a','missing']]);
 await adapter.getDocument('a');assert.equal(batches.length,1);
 await Promise.all(Array.from({length:101},(_,i)=>adapter.getDocument('doc-'+i)));
 assert.deepEqual(batches.slice(1).map(b=>b.length),[50,50,1]);
 const other=adminSourceAdapter(store,tx);await other.getDocument('a');assert.deepEqual(batches.at(-1),['a']);
});
test('batch errors and malformed response fail closed',async()=>{
 const store={doc:p=>p,collection:()=>{throw Error('unexpected query')}};
 const base={getDocument:async()=>{throw Error('unexpected single read')},getQuery:async()=>({docs:[]})};
 const failing=adminSourceAdapter(store,{...base,getDocuments:async()=>{throw Error('read failed')}});
 await assert.rejects(Promise.all([failing.getDocument('a'),failing.getDocument('b')]),/read failed/);
 const malformed=adminSourceAdapter(store,{...base,getDocuments:async()=>[]});
 await assert.rejects(malformed.getDocument('a'),/Invalid document batch/);
});
