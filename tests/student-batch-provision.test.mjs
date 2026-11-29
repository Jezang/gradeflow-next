import assert from 'node:assert/strict';
import test from 'node:test';
import {parseStudentBatch, provisionStudentBatch} from '../lib/student-batch-provision.ts';

test('batch input rejects duplicate, invalid and oversized lists', () => {
  assert.deepEqual(parseStudentBatch(['s1', 's2']), ['s1', 's2']);
  for (const invalid of [null, [], ['s1', 's1'], ['s1/s2'], Array.from({length: 11}, (_, i) => 's' + i)]) {
    assert.equal(parseStudentBatch(invalid), null);
  }
});

test('preflight rejects conflicting login aliases before starting any account write', async () => {
  const backend = {
    readStudentNumber: async () => '00123',
    enabled: async () => assert.fail('Account issuance must not begin before preflight succeeds'),
  };
  await assert.rejects(provisionStudentBatch(backend, 'test-token', ['s1', 's2']), /Duplicate login alias/);
});

test('bulk provisioning reports conflicts without discarding successful issued credentials', async () => {
  const backend = {
    enabled: async () => true,
    authorizeAdmin: async () => 'demo-admin',
    withOperation: async (_id, run) => run(),
    readStudentNumber: async id => id === 's1' ? '00123' : '00456',
    readOwnerUid: async id => id === 's1' ? 'existing-user' : null,
    ensureDedicatedAccount: async () => {},
    installCredential: async () => {},
    enableAccount: async () => {},
  };
  const results = await provisionStudentBatch(backend, 'test-token', ['s1', 's2']);
  assert.deepEqual(results[0], {studentId: 's1', status: 'unavailable'});
  assert.equal(results[1].studentId, 's2');
  assert.equal(results[1].status, 'issued');
  assert.match(results[1].uid, /^student-[a-f0-9]{64}$/);
  assert.match(results[1].password, /^[A-Za-z0-9_-]{32}$/);
});

import {planStudentOnboarding} from '../lib/student-provision-plan.ts';

test('onboarding prepares only new active students and preserves leading zeroes', () => {
  assert.deepEqual(planStudentOnboarding([
    {studentId:'demo-1',studentNumber:'00123',active:true},
    {studentId:'demo-2',studentNumber:'00456',active:false},
  ],[]),[{studentId:'demo-1',alias:'student-00123@students.gradeflow.invalid',action:'prepare-pending'}]);
});

test('onboarding keeps pending, active and suspended accounts unchanged on re-import', () => {
  for (const state of ['pending','active','suspended']) {
    const row={studentId:'demo-1',studentNumber:'00123',active:true};
    const account={studentId:'demo-1',alias:'student-00123@students.gradeflow.invalid',state};
    assert.deepEqual(planStudentOnboarding([row],[account]),[
      {studentId:'demo-1',alias:account.alias,action:'keep-existing'},
    ]);
    assert.equal(account.state,state);
  }
});

test('onboarding rejects duplicate aliases, conflicting identities and ambiguous account state', () => {
  const row={studentId:'demo-1',studentNumber:'00123',active:true};
  const account={studentId:'demo-1',alias:'student-00123@students.gradeflow.invalid',state:'active'};
  assert.throws(()=>planStudentOnboarding([row,{...row,studentId:'demo-2'}],[]),/Duplicate login alias/);
  assert.throws(()=>planStudentOnboarding([{...row,studentNumber:'123'}],[account]),/identity conflict/);
  assert.throws(()=>planStudentOnboarding([{...row,studentId:'demo-2'}],[account]),/identity conflict/);
  assert.throws(()=>planStudentOnboarding([row],[account,{...account,state:'pending'}]),/Ambiguous existing/);
});

import {studentImportAccountPreview} from '../lib/school-import-export.ts';

test('student import preview identifies new numeric IDs only, preserving leading zeros', () => {
 const rows=[
  {code:'00123',name:'Demo A',action:'new'},
  {code:'TEST01',name:'Demo B',action:'new'},
  {code:'00456',name:'Demo C',action:'same',before:{code:'00456',name:'Demo C',active:true}},
  {code:'00789',name:'Demo D',action:'rename',before:{code:'00789',name:'Old',active:true}},
 ];
 assert.deepEqual(studentImportAccountPreview('students',rows),{eligible:['00123'],unsupported:['TEST01']});
 assert.deepEqual(studentImportAccountPreview('rooms',rows),{eligible:[],unsupported:[]});
});

test('blocked and inactive student imports are not candidates for automatic onboarding', () => {
 const rows=[{code:'00123',name:'Demo A',action:'new'},{code:'00456',name:'Demo B',active:false,action:'blocked'}];
 assert.deepEqual(studentImportAccountPreview('students',rows),{eligible:[],unsupported:[]});
 assert.deepEqual(studentImportAccountPreview('students',[{code:'00123',name:'Demo A',active:false,action:'new'}]),{eligible:[],unsupported:[]});
});

import {queueStudentOnboarding} from '../lib/student-onboarding-queue.ts';
import {studentAliasKey} from '../lib/student-password.ts';

function onboardingDb(extra={}) {
 const data=new Map(Object.entries({
  'portalConfig/student':{enabled:true},
  'students/demo-1':{code:'00123',active:true},
  ...extra,
 }));
 const writes=[];
 const doc=path=>({path});
 const snap=ref=>({id:ref.path.split('/').at(-1),exists:data.has(ref.path),get:key=>data.get(ref.path)?.[key]});
 const db={
  doc,
  collection:path=>({where:(_field,_operator,code)=>({limit:()=>({query:true,path,code})})}),
  runTransaction:async run=>run({
   getAll:async(...refs)=>refs.map(snap),
   get:async ref=>{
    if(!ref.query)return snap(ref);
    const docs=[...data.keys()].filter(key=>key.startsWith(ref.path+'/')&&data.get(key)?.code===ref.code).slice(0,2).map(key=>snap(doc(key)));
    return {size:docs.length,docs};
   },
   create:(ref,value)=>{assert.equal(data.has(ref.path),false);data.set(ref.path,value);writes.push(ref.path)},
  }),
 };
 return {db,data,writes};
}

test('onboarding queue creates pending metadata only and retries idempotently',async()=>{
 const {db,data,writes}=onboardingDb();
 assert.equal(await queueStudentOnboarding(db,'demo-1','demo-admin'),'queued');
 assert.equal(await queueStudentOnboarding(db,'demo-1','demo-admin'),'already-queued');
 const request=data.get('studentPortalOnboardingRequests/demo-1');
 assert.equal(request.state,'pending');
 assert.equal(request.studentId,'demo-1');
 assert.deepEqual(Object.keys(request).sort(),['aliasKey','requestedAt','requestedBy','state','studentId'].sort());
 assert.equal(writes.length,2);
 assert.ok(writes.every(path=>path.startsWith('studentPortalOnboarding')));
});

test('onboarding queue leaves existing credentials untouched and rejects ambiguous or disabled rows',async()=>{
 const key=studentAliasKey('student-00123@students.gradeflow.invalid');
 const cases=[
  [{['studentPortalLoginVerifiers/'+key]:{studentId:'demo-1',uid:'demo-user'},'studentPortalOwners/demo-1':{studentId:'demo-1',uid:'demo-user'}},'existing-account'],
  [{'students/demo-2':{code:'00123',active:true}},'needs-review'],
  [{'portalConfig/student':{enabled:false}},'needs-review'],
  [{'students/demo-1':{code:'00123',active:false}},'needs-review'],
  [{['studentPortalOnboardingAliases/'+key]:{studentId:'demo-2'}},'needs-review'],
 ];
 for(const [extra,expected] of cases){
  const {db,writes}=onboardingDb(extra);
  assert.equal(await queueStudentOnboarding(db,'demo-1','demo-admin'),expected);
  assert.deepEqual(writes,[]);
 }
});

import {queueRosterAccounts,summarizeRosterQueue} from '../lib/student-onboarding-client.ts';

test('post-save queue chunks requests, deduplicates IDs and counts confirmed outcomes',async()=>{
 const ids=Array.from({length:12},(_,i)=>String(i+1).padStart(5,'0'));
 const batches=[];
 const send=async(_url,init)=>{
  const {studentIds}=JSON.parse(init.body);
  batches.push(studentIds);
  return Response.json({results:studentIds.map(studentId=>({studentId,status:'queued'}))});
 };
 const result=await queueRosterAccounts([...ids,ids[0]],{getIdToken:async()=> 'demo-token'},()=>true,send);
 assert.deepEqual(batches.map(b=>b.length),[10,2]);
 assert.deepEqual(summarizeRosterQueue(result),{pending:12,existing:0,review:[]});
});

test('post-save queue reports denied, malformed and changed sessions as unconfirmed',async()=>{
 const user={getIdToken:async()=> 'demo-token'};
 for(const send of [
  async()=>new Response(null,{status:403}),
  async()=>Response.json({results:[{studentId:'wrong-id',status:'queued'}]}),
  async()=>Response.json({results:[{studentId:'00123',status:'activated'}]}),
  async()=>{throw Error('network')},
 ]){
  assert.deepEqual(await queueRosterAccounts(['00123'],user,()=>true,send),[{studentId:'00123',status:'needs-review'}]);
 }
 assert.deepEqual(await queueRosterAccounts(['00123'],user,()=>false,async()=>assert.fail('Must not request after sign-out')),[{studentId:'00123',status:'needs-review'}]);
});

test('post-save queue distinguishes already pending and existing accounts',async()=>{
 const result=await queueRosterAccounts(['00123','00456'],{getIdToken:async()=> 'demo-token'},()=>true,
  async()=>Response.json({results:[{studentId:'00456',status:'existing-account'},{studentId:'00123',status:'already-queued'}]}));
 assert.deepEqual(summarizeRosterQueue(result),{pending:1,existing:1,review:[]});
});

import {makeStudentActivation,parseStudentActivation,verifyStudentActivation,activationLifetimeMs} from '../lib/student-activation.ts';

test('initial student-number password is accepted only with separate activation proof and distinct new password',()=>{
 const input={studentNumber:'00123',initialPassword:'00123',activationCode:'a'.repeat(32),newPassword:'Demo-new-passphrase'};
 assert.deepEqual(parseStudentActivation(input),{studentNumber:'00123',activationCode:input.activationCode,newPassword:input.newPassword});
 for(const change of [{initialPassword:'123'},{activationCode:''},{newPassword:'00123'},{newPassword:'short'},{newPassword:input.activationCode},{extra:true}])
  assert.equal(parseStudentActivation({...input,...change}),null);
 assert.equal(parseStudentActivation(null),null);
});

test('private activation proof is random, stored as a verifier and expires',async()=>{
 const now=1000;
 const first=await makeStudentActivation(now),second=await makeStudentActivation(now);
 assert.match(first.code,/^[A-Za-z0-9_-]{32}$/);
 assert.notEqual(first.code,second.code);
 assert.equal(first.record.expiresAt,now+activationLifetimeMs);
 assert.equal(JSON.stringify(first.record).includes(first.code),false);
 assert.equal(await verifyStudentActivation(first.code,first.record,now),true);
 assert.equal(await verifyStudentActivation(second.code,first.record,now),false);
 assert.equal(await verifyStudentActivation(first.code,first.record,first.record.expiresAt),false);
 assert.equal(await verifyStudentActivation(first.code,undefined,now),false);
});
