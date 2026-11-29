import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {deleteApp, initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {manageGradeCode, readGradesWithCode} from '../lib/student-grade-access.ts';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
const projectId = 'demo-gradeflow';
const app = initializeApp({projectId}, 'grade-access');
const db = getFirestore(app);
after(() => deleteApp(app));

test('shared score page isolates, expires, rotates and revokes student codes without Auth accounts', async () => {
  const sid = 'synthetic-' + randomUUID();
  const peer = 'peer-' + randomUUID();
  const config = db.doc('portalConfig/student');
  await config.set({enabled:true});
  await Promise.all([sid, peer].map(id => db.doc('students/' + id).set({active:true})));

  const first = await manageGradeCode(db, sid, true);
  const other = await manageGradeCode(db, peer, true);
  const owner = await db.doc('studentPortalOwners/' + sid).get();
  const binding = await db.doc('studentPortalBindings/' + owner.get('uid')).get();
  assert.equal(binding.get('credentialVersion'), undefined);

  const term = db.doc('studentPortalViews/' + owner.get('uid') + '/terms/term-one');
  await term.set({label:'Synthetic term'});
  const work = {course:'Science', title:'Synthetic work', score:0, maxScore:10, submitted:true, deadline:null, revisionDeadline:null};
  await term.collection('works').doc('graded').set(work);
  await term.collection('works').doc('ungraded').set({...work, score:null});
  assert.deepEqual(await readGradesWithCode(db, first.code), {terms:[{id:'term-one', label:'Synthetic term'}]});
  assert.deepEqual(await readGradesWithCode(db, first.code, 'term-one'), {
    works:[{id:'graded', course:'Science', title:'Synthetic work', score:0, maxScore:10}],
  });
  assert.equal(await readGradesWithCode(db, other.code, 'term-one'), null);
  assert.equal(await readGradesWithCode(db, sid), null);

  const second = await manageGradeCode(db, sid, true);
  assert.equal(await readGradesWithCode(db, first.code), null);
  const hash = createHash('sha256').update(second.code).digest('hex');
  await db.doc('studentGradeAccessCodes/' + hash).update({expiresAt:Date.now() - 1});
  assert.equal(await readGradesWithCode(db, second.code), null);

  const third = await manageGradeCode(db, sid, true);
  await config.set({enabled:false});
  assert.equal(await readGradesWithCode(db, third.code), null);
  await config.set({enabled:true});
  await term.delete();
  assert.equal(await readGradesWithCode(db, third.code, 'term-one'), null);
  await manageGradeCode(db, sid, false);
  assert.equal(await readGradesWithCode(db, third.code), null);
});
