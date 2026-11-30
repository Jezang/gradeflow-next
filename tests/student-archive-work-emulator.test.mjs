import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteApp, initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {archiveGroupedWork} from '../lib/student-archive-work.ts';
import {projectionWorkId} from '../lib/student-source-mapper.ts';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
const app = initializeApp({projectId: 'demo-gradeflow'}, 'archive-test');
const db = getFirestore(app);
after(() => deleteApp(app));

test('archives only the selected room and withdraws transferred-student projections without deleting submissions', async () => {
  const workId = 'multi_12345678901234567890';
  await db.doc('profiles/teacher-one').set({role:'teacher',active:true});
  await db.doc('profiles/teacher-other').set({role:'teacher',active:true});
  await db.doc('studentPortalOwners/transferred').set({studentId:'transferred',uid:'student-view'});
  for (const courseId of ['room-one','room-two']) {
    await db.doc('teachingAssignments/' + courseId).set({teacherUid:'teacher-one',termId:'term-one',active:true});
    await db.doc('teachingAssignments/' + courseId + '/work/' + workId).set({active:true,title:'Synthetic work'});
    await db.doc('studentPortalViews/student-view/terms/term-one/works/' + projectionWorkId(courseId,workId)).set({score:0});
  }
  const work = db.doc('teachingAssignments/room-one/work/' + workId);
  const submission = work.collection('submissions').doc('transferred');
  await submission.set({score:0});
  await assert.rejects(archiveGroupedWork(db,'teacher-other','room-one',workId));
  assert.equal((await work.get()).get('active'),true);
  await archiveGroupedWork(db,'teacher-one','room-one',workId);
  await archiveGroupedWork(db,'teacher-one','room-one',workId);
  assert.equal((await work.get()).get('active'),false);
  assert.equal((await work.get()).get('archivedBy'),'teacher-one');
  assert.equal((await submission.get()).get('score'),0);
  const projected = id=>db.doc('studentPortalViews/student-view/terms/term-one/works/' + projectionWorkId(id,workId));
  assert.equal((await projected('room-one').get()).exists,false);
  assert.equal((await projected('room-two').get()).exists,true);
});


test('archives ordinary and completed imported work only in the selected course; pending imports are denied', async () => {
  const courseId = 'room-old-one', otherCourse = 'room-old-two';
  for (const id of [courseId, otherCourse]) await db.doc('teachingAssignments/' + id).set({teacherUid:'teacher-one',termId:'term-one',active:true});
  await db.doc('profiles/teacher-one').set({role:'teacher',active:true});
  await db.doc('profiles/teacher-other').set({role:'teacher',active:true});
  await db.doc('studentPortalOwners/transferred').set({studentId:'transferred',uid:'student-view'});
  for (const [workId, extra] of [['ordinary123',{}],['legacy_example',{legacyId:'example',importPending:false}]]) {
    const work = db.doc('teachingAssignments/' + courseId + '/work/' + workId);
    const other = db.doc('teachingAssignments/' + otherCourse + '/work/' + workId);
    const submission = work.collection('submissions').doc('transferred');
    const history = submission.collection('history').doc('previous');
    const projection = id=>db.doc('studentPortalViews/student-view/terms/term-one/works/' + projectionWorkId(id,workId));
    await Promise.all([work.set({active:true,title:'Old synthetic work',...extra}),other.set({active:true,title:'Other room',...extra}),submission.set({score:7}),history.set({beforeScore:5}),projection(courseId).set({score:7}),projection(otherCourse).set({score:3})]);
    await assert.rejects(archiveGroupedWork(db,'teacher-other',courseId,workId));
    await archiveGroupedWork(db,'teacher-one',courseId,workId);
    assert.equal((await work.get()).get('active'),false);
    assert.equal((await other.get()).get('active'),true);
    assert.equal((await submission.get()).get('score'),7);
    assert.equal((await history.get()).get('beforeScore'),5);
    assert.equal((await projection(courseId).get()).exists,false);
    assert.equal((await projection(otherCourse).get()).exists,true);
  }
  const pending = db.doc('teachingAssignments/' + courseId + '/work/legacy_pending');
  await pending.set({active:false,importPending:true,legacyId:'pending'});
  await assert.rejects(archiveGroupedWork(db,'teacher-one',courseId,'legacy_pending'));
  assert.equal((await pending.get()).get('importPending'),true);
});
