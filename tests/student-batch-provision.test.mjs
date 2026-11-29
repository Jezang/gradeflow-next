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
