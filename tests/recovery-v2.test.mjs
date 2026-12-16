import {readFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc} from 'firebase/firestore';
import {syncPublishedStudentWork} from '../lib/student-auto-sync.ts';
import {projectionWorkId} from '../lib/student-source-mapper.ts';
import {exportRecovery,previewRecovery,applyRecovery,rollbackRecovery,validateManifest,convertLegacyRecovery} from '../scripts/recovery-v2.mjs';

import {sealRecoveryArchive,openRecoveryArchive} from '../scripts/recovery-v2-sealed.mjs';

const time = new Timestamp(1700000000,123456000);

async function rehearse(db,prefix,{privacy} = {}) {
  const id = suffix => prefix+'_'+suffix;
  const teacher = id('T');
  const [a,b,room,subject,term] = ['A','B','R','ENG','TERM'].map(id);
  const [uidA,uidB] = ['UIDA','UIDB'].map(id);
  const course = 'teachingAssignments/'+[teacher,room,subject,term].join('__');
  const workId = id('W');
  const work = course+'/work/'+workId;
  const projectedId = projectionWorkId(course.split('/')[1],workId);
  const submission = sid => work+'/submissions/'+sid;
  const history = submission(a)+'/history/'+id('H');
  const view = uid => 'studentPortalViews/'+uid+'/terms/'+term;
  const viewWork = uid => view(uid)+'/works/'+projectedId;
  const journalRefs = new Set();
  const docs = {
    ['profiles/'+teacher]:{role:'teacher',active:true},
    ['rooms/'+room]:{name:'Room',code:room,active:true,createdAt:time},
    ['subjects/'+subject]:{name:'English',code:subject,active:true,createdAt:time},
    ['terms/'+term]:{name:'Term',code:term,active:true,createdAt:time},
    [course]:{teacherUid:teacher,roomId:room,subjectId:subject,termId:term,active:true,createdAt:time},
    [work]:{title:'Assignment',maxScore:20,createdBy:teacher,active:true,createdAt:time},
    [history]:{beforeScore:12,beforeSubmitted:true,afterScore:0,afterSubmitted:true,at:time,actor:teacher},
  };
  for (const [sid,uid,score] of [[a,uidA,0],[b,uidB,17]]) {
    docs['students/'+sid] = {name:'Synthetic student',code:sid,active:true,createdAt:time};
    docs[course+'/roster/'+sid] = {studentId:sid,name:'Synthetic student',active:true};
    docs[submission(sid)] = {studentId:sid,submitted:true,score,updatedAt:time,updatedBy:teacher,...(sid === a ? {auditId:id('H')} : {})};
    docs['studentPortalOwners/'+sid] = {uid,studentId:sid};
    docs['studentPortalBindings/'+uid] = {uid,studentId:sid,active:true,minAuthTime:10,credentialVersion:'synthetic-session'};
    docs[view(uid)] = {label:'Term'};
    docs[viewWork(uid)] = {id:projectedId,title:'Assignment',course:subject,subjectName:'English',maxScore:20,submitted:true,score,deadline:null,revisionDeadline:null};
  }
  const ref = path => db.doc(path);
  const paths = Object.keys(docs);
  const seed = db.batch();
  for (const [path,data] of Object.entries(docs)) seed.create(ref(path),data);
  await seed.commit();
  const read = async path => (await ref(path).get()).data();
  try {
    const captured = await exportRecovery(db,paths.filter(path => !path.startsWith('profiles/')));
    const key = randomBytes(32);
    let manifest;
    try {
      const sealed = sealRecoveryArchive(captured,db.projectId,key);
      manifest = openRecoveryArchive(sealed,db.projectId,key);
      assert.deepEqual(manifest,captured);
    } finally {key.fill(0)}
    // All recovery, conflict and privacy assertions below now use the authenticated decrypted archive.
    assert.doesNotMatch(JSON.stringify(manifest),/synthetic-session|credentialVersion|minAuthTime/);
    assert.equal(validateManifest(manifest,db.projectId).count,paths.length-1);
    const corrupted = structuredClone(manifest);
    corrupted.rows.find(row => row.path === submission(a)).data.score = 1;
    assert.throws(() => validateManifest(corrupted,db.projectId),/integrity/);
    assert.throws(() => validateManifest(manifest,'demo-another-project'),/target/);
    await assert.rejects(exportRecovery(db,['studentPortalLoginVerifiers/'+a]),/scope/);
    const legacy = {format:'gradeflow-firestore-v1',project:db.projectId,rows:
      manifest.rows.filter(row => row.path === 'rooms/'+room)};
    assert.equal(convertLegacyRecovery(db.projectId,legacy).count,1);

    const deletion = db.batch();
    for (const path of [submission(a),history,viewWork(uidA)]) deletion.delete(ref(path));
    await deletion.commit();
    const preview = await previewRecovery(db,manifest);
    assert.deepEqual(preview.report.create,[submission(a),history]);
    assert.equal(preview.report.conflict.length,0);
    assert.ok(preview.report.inventory.some(row => row.path === viewWork(uidA) && row.status === 'missing'));
    await ref(submission(b)).update({score:18.5});
    await assert.rejects(applyRecovery(db,manifest,preview.approval),/Conflict or stale/);
    assert.equal(await read(submission(a)),undefined);
    assert.deepEqual((await previewRecovery(db,manifest)).report.conflict,[submission(b)]);
    await ref(submission(b)).update({score:17});
    const fresh = await previewRecovery(db,manifest);
    journalRefs.add('backupRecoveryOperations/'+fresh.approval);
    assert.deepEqual(await applyRecovery(db,manifest,fresh.approval),{created:2,replayed:false});
    assert.deepEqual(await applyRecovery(db,manifest,fresh.approval),{created:2,replayed:true});
    assert.equal((await read(submission(a))).score,0);
    assert.ok((await read(history)).at.isEqual(time));
    assert.equal((await read(submission(b))).score,17);
    assert.equal(await read(viewWork(uidA)),undefined);
    assert.equal((await read('studentPortalBindings/'+uidA)).credentialVersion,'synthetic-session');
    // The existing publication gate and trusted mapper rebuild only an already-published term.
    await syncPublishedStudentWork(db,teacher,course.split('/')[1],workId,a);
    assert.equal((await read(viewWork(uidA))).score,0);
    assert.equal((await read(viewWork(uidB))).score,17);
    if (privacy) await privacy({view,viewWork,uidA,uidB,id,submission,a,journal:'backupRecoveryOperations/'+fresh.approval});

    // Simulate withdrawal of the regenerated projection before reversing source recovery.
    await ref(viewWork(uidA)).delete();
    assert.deepEqual(await rollbackRecovery(db,fresh.approval),{removed:2,replayed:false});
    assert.deepEqual(await rollbackRecovery(db,fresh.approval),{removed:0,replayed:true});
    assert.equal(await read(submission(a)),undefined);
    assert.equal(await read(history),undefined);
    assert.equal((await read(submission(b))).score,17);
    const next = await previewRecovery(db,manifest);
    // A new recovery point is required to intentionally repeat a rolled-back operation.
    await assert.rejects(applyRecovery(db,manifest,next.approval),/already used/);
    await ref(submission(b)).update({updatedAt:new Timestamp(1700000001,0)});
    await ref(submission(b)).update({updatedAt:time});
    const retry = await previewRecovery(db,manifest);
    journalRefs.add('backupRecoveryOperations/'+retry.approval);
    await applyRecovery(db,manifest,retry.approval);
    await ref(history).update({afterScore:1});
    await assert.rejects(rollbackRecovery(db,retry.approval),/rollback refused/);
    assert.equal((await read(submission(a))).score,0);

    await ref(history).update({afterScore:0});
    await ref('students/'+a).delete();
    assert.ok((await previewRecovery(db,manifest)).report.conflict.includes('students/'+a));
    return {backup:manifest.count,restored:2,rolledBack:2};
  } finally {
    const cleanup = db.batch();
    for (const path of [...paths,...journalRefs]) cleanup.delete(ref(path));
    await cleanup.commit();
  }
}

test('atomic synthetic recovery preserves scores and timestamps, refuses conflicts, and rolls back with privacy',async () => {
  const endpoint = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '');
  assert.ok(endpoint,'Local Firestore emulator required');
  const projectId = 'demo-gf-restore-v2';
  const app = initializeApp({projectId});
  const env = await initializeTestEnvironment({
    projectId,firestore:{host:endpoint[1],port:Number(endpoint[2]),rules:readFileSync('firestore.rules','utf8')},
  });
  const db = getFirestore(app);
  try {
    await db.doc('portalConfig/student').set({enabled:true});
    await rehearse(db,'gfR_'+randomUUID().replaceAll('-','').slice(0,8),{
      privacy:async ({view,viewWork,uidA,uidB,submission,a,journal}) => {
        const client = uid => env.authenticatedContext(uid,{
          gradeflowStudentSession:'synthetic-session',auth_time:20,firebase:{sign_in_provider:'custom'},
        }).firestore();
        const first = client(uidA);
        const second = client(uidB);
        assert.equal((await getDoc(doc(first,viewWork(uidA)))).data().score,0);
        assert.equal((await getDoc(doc(second,viewWork(uidB)))).data().score,17);
        await assertFails(getDoc(doc(first,viewWork(uidB))));
        await assertFails(getDoc(doc(second,view(uidA))));
        await assertFails(getDoc(doc(first,submission(a))));
        await assertFails(getDoc(doc(second,journal)));
        await assertFails(setDoc(doc(first,view(uidA)),{label:'forbidden'}));
      },
    });
  } finally {
    await db.doc('portalConfig/student').delete();
    await env.cleanup();
    await deleteApp(app);
  }
});

test('V1.1 synthetic import receipt, zero score and audit recover together; replay is idempotent',async()=>{
  const endpoint=/^127\.0\.0\.1:([1-9]\d{0,4})$/.exec(process.env.FIRESTORE_EMULATOR_HOST??'');
  assert.ok(endpoint&&Number(endpoint[1])<=65535,'Isolated loopback Firestore emulator required');
  const {commitServerImportEmulator}=await import('../lib/v1-score-import-server-emulator.ts');
  const app=initializeApp({projectId:'demo-gradeflow-import'},'receipt-recovery-'+randomUUID());
  const db=getFirestore(app), prefix='SYN-RC-'+randomUUID().slice(0,8);
  const [teacher,room,subject,term,workId,a,b,operationId]=['teacher','room','eng','term','work','a','b','op'].map(s=>prefix+'-'+s);
  const courseId=[teacher,room,subject,term].join('__'),course='teachingAssignments/'+courseId,work=course+'/work/'+workId;
  const submission=id=>work+'/submissions/'+id,history=submission(b)+'/history/import_'+operationId,receipt=work+'/importReceipts/'+operationId;
  const input={courseId,workId,roomId:room,subjectId:subject,termId:term,maxScore:20,operationId,allowUpdates:true,rows:[
    {id:a,score:0,expected:null},
    {id:b,score:20,expected:{submitted:true,score:5,auditId:null,updatedAt:{seconds:time.seconds,nanoseconds:time.nanoseconds}}},
  ]};
  const seed={
    ['profiles/'+teacher]:{role:'teacher',active:true},
    ['rooms/'+room]:{active:true},['subjects/'+subject]:{active:true},['terms/'+term]:{active:true},
    [course]:{teacherUid:teacher,roomId:room,subjectId:subject,termId:term,active:true},
    [work]:{title:'Synthetic receipt recovery',maxScore:20,active:true},
    ['students/'+a]:{active:true},['students/'+b]:{active:true},
    [course+'/roster/'+a]:{studentId:a,active:true},[course+'/roster/'+b]:{studentId:b,active:true},
    [submission(b)]:{studentId:b,score:5,submitted:true,updatedBy:teacher,updatedAt:time},
  };
  const paths=[...Object.keys(seed).filter(path=>!path.startsWith('profiles/')),submission(a),history,receipt];
  const journalRefs=new Set(), read=async path=>(await db.doc(path).get()).data();
  const commit=()=>commitServerImportEmulator(app,teacher,input);
  try{
    const batch=db.batch();for(const [path,data] of Object.entries(seed))batch.create(db.doc(path),data);await batch.commit();
    assert.deepEqual(await commit(),{committed:2,replayed:false});
    const saved=await read(receipt),aSaved=await read(submission(a)),bSaved=await read(submission(b)),historySaved=await read(history);
    assert.deepEqual(saved.rowIds,[a,b]);assert.deepEqual(saved.updatedIds,[b]);assert.equal(saved.count,2);
    const key=randomBytes(32);let manifest;
    try{
      const original=await exportRecovery(db,paths);
      manifest=openRecoveryArchive(sealRecoveryArchive(original,db.projectId,key),db.projectId,key);
    }finally{key.fill(0)}
    await assert.rejects(exportRecovery(db,paths.filter(p=>p!==receipt)),/Incomplete import receipt/);
    await assert.rejects(exportRecovery(db,paths.filter(p=>p!==history)),/history mismatch/);
    // Restore all imported state atomically, then resend the original operation.
    const erase=db.batch();for(const path of [receipt,submission(a),submission(b),history])erase.delete(db.doc(path));await erase.commit();
    const preview=await previewRecovery(db,manifest);
    assert.deepEqual(new Set(preview.report.create),new Set([receipt,submission(a),submission(b),history]));
    assert.equal(preview.report.conflict.length,0);
    journalRefs.add('backupRecoveryOperations/'+preview.approval);
    assert.deepEqual(await applyRecovery(db,manifest,preview.approval),{created:4,replayed:false});
    assert.deepEqual(await read(receipt),saved);assert.deepEqual(await read(submission(a)),aSaved);
    assert.deepEqual(await read(submission(b)),bSaved);assert.deepEqual(await read(history),historySaved);
    assert.deepEqual(await commit(),{committed:2,replayed:true});
    assert.equal((await db.doc(work).collection('importReceipts').get()).size,1);
    assert.equal((await db.doc(submission(b)).collection('history').get()).size,1);
    assert.deepEqual(await read(submission(a)),aSaved);assert.deepEqual(await read(submission(b)),bSaved);
    assert.deepEqual(await rollbackRecovery(db,preview.approval),{removed:4,replayed:false});
    for(const path of [receipt,submission(a),submission(b),history])assert.equal(await read(path),undefined);
    // If only the receipt is missing while scores remain, restoring it is safe,
    // but deleting it on rollback would erase the protection on existing scores.
    const reinsert=db.batch();for(const [path,data] of [[submission(a),aSaved],[submission(b),bSaved],[history,historySaved]])reinsert.create(db.doc(path),data);await reinsert.commit();
    const receiptOnly=await previewRecovery(db,manifest);
    assert.deepEqual(receiptOnly.report.create,[receipt]);
    journalRefs.add('backupRecoveryOperations/'+receiptOnly.approval);
    assert.deepEqual(await applyRecovery(db,manifest,receiptOnly.approval),{created:1,replayed:false});
    await assert.rejects(rollbackRecovery(db,receiptOnly.approval),/rollback refused/);
    assert.deepEqual(await commit(),{committed:2,replayed:true});
    // Reusing a receipt for altered scores must fail even after restoration.
    await assert.rejects(commitServerImportEmulator(app,teacher,{...input,rows:[{...input.rows[0],score:1},input.rows[1]]}),/operation conflict/);
    await db.doc(submission(a)).delete();
    await assert.rejects(commit(),/operation conflict/);
    assert.equal(await read(submission(a)),undefined);assert.deepEqual(await read(receipt),saved);
  }finally{
    const cleanup=db.batch();for(const path of new Set([...Object.keys(seed),...paths,...journalRefs]))cleanup.delete(db.doc(path));
    await cleanup.commit();await db.terminate();await deleteApp(app);
  }
});
