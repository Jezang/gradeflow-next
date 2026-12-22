// RFI-04 Direct SDK Firestore Rules acceptance tests (SYNTHETIC_ONLY).
// Verifies global student active enforcement via getAfter() across teacher, admin, and owner roles,
// plus empirical multi-document Rules access budget probes for batched create/update+history.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

let env;

const COURSE_ID = 'teacher1__R1__ENG__T1';
const WORK_ID = 'W_RFI04';

function clientDb(uid) {
  return env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
}

async function seedMatrix() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'profiles', 'owner1'), { role: 'super_admin', active: true, name: 'Owner' });
    await setDoc(doc(db, 'profiles', 'admin1'), { role: 'admin', active: true, name: 'Admin' });
    await setDoc(doc(db, 'profiles', 'teacher1'), { role: 'teacher', active: true, name: 'Teacher 1' });
    await setDoc(doc(db, 'rooms', 'R1'), { code: 'R1', name: 'M2/1', active: true });
    await setDoc(doc(db, 'subjects', 'ENG'), { code: 'ENG', name: 'English', active: true });
    await setDoc(doc(db, 'terms', 'T1'), { code: 'T1', name: '2569/2', active: true });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID), {
      teacherUid: 'teacher1',
      roomId: 'R1',
      subjectId: 'ENG',
      termId: 'T1',
      active: true,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'work', WORK_ID), {
      title: 'Withdrawal Matrix Work',
      maxScore: 20,
      createdBy: 'teacher1',
      createdAt: serverTimestamp(),
      active: true,
    });

    // 5 withdrawal states (each duplicated per role for isolated create/update checks)
    for (const roleTag of ['teacher1', 'admin1', 'owner1']) {
      // 1. Active global + Active roster
      await setDoc(doc(db, 'students', `S_AA_${roleTag}`), { code: `S_AA_${roleTag}`, name: 'AA', active: true });
      await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', `S_AA_${roleTag}`), { studentId: `S_AA_${roleTag}`, name: 'AA', active: true });
      // 2. Active global + Inactive roster
      await setDoc(doc(db, 'students', `S_AI_${roleTag}`), { code: `S_AI_${roleTag}`, name: 'AI', active: true });
      await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', `S_AI_${roleTag}`), { studentId: `S_AI_${roleTag}`, name: 'AI', active: false });
      // 3. Inactive global + Active roster (RFI-04 target gap)
      await setDoc(doc(db, 'students', `S_IA_${roleTag}`), { code: `S_IA_${roleTag}`, name: 'IA', active: false });
      await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', `S_IA_${roleTag}`), { studentId: `S_IA_${roleTag}`, name: 'IA', active: true });
      // 4. Inactive global + Inactive roster
      await setDoc(doc(db, 'students', `S_II_${roleTag}`), { code: `S_II_${roleTag}`, name: 'II', active: false });
      await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', `S_II_${roleTag}`), { studentId: `S_II_${roleTag}`, name: 'II', active: false });
      // 5. Missing student doc + Active roster
      await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', `S_MA_${roleTag}`), { studentId: `S_MA_${roleTag}`, name: 'MA', active: true });
    }
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gradeflow-rfi04-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

test('RFI-04 direct SDK 5x3 withdrawal matrix: enforces global active on create and update+history for teacher, admin, and owner without granting teacher student-read', async () => {
  await seedMatrix();

  // Teacher STILL cannot read global students collection directly
  await assertFails(getDoc(doc(clientDb('teacher1'), 'students', 'S_AA_teacher1')));

  for (const uid of ['teacher1', 'admin1', 'owner1']) {
    const db = clientDb(uid);
    const subRef = (sid) => doc(db, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid);
    const makeCreate = (sid) => ({
      studentId: sid,
      submitted: true,
      score: 12,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });

    // 1. Active + Active => ALLOW create
    await assertSucceeds(setDoc(subRef(`S_AA_${uid}`), makeCreate(`S_AA_${uid}`)));

    // 2..5 => DENY create by Rules directly
    for (const prefix of ['S_AI', 'S_IA', 'S_II', 'S_MA']) {
      await assertFails(setDoc(subRef(`${prefix}_${uid}`), makeCreate(`${prefix}_${uid}`)));
    }

    // Seed pre-existing submissions on S_AA, S_IA, S_AI, S_II, S_MA for Update+History checks
    await env.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      for (const prefix of ['S_AI', 'S_IA', 'S_II', 'S_MA']) {
        const sid = `${prefix}_${uid}`;
        await setDoc(doc(adminDb, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid), {
          studentId: sid,
          submitted: true,
          score: 10,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
    });

    const updateWithHistory = async (sid, beforeScore, afterScore, hid) => {
      const sRef = subRef(sid);
      const hRef = doc(sRef, 'history', hid);
      const b = writeBatch(db);
      b.set(hRef, {
        beforeScore,
        beforeSubmitted: true,
        afterScore,
        afterSubmitted: true,
        actor: uid,
        at: serverTimestamp(),
      });
      b.set(sRef, {
        studentId: sid,
        submitted: true,
        score: afterScore,
        auditId: hid,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      return b.commit();
    };

    // 1. Active + Active => ALLOW update+history
    await assertSucceeds(updateWithHistory(`S_AA_${uid}`, 12, 16, `h_ok_${uid}`));

    // 2..5 => DENY update+history by Rules directly
    for (const prefix of ['S_AI', 'S_IA', 'S_II', 'S_MA']) {
      await assertFails(updateWithHistory(`${prefix}_${uid}`, 10, 15, `h_deny_${prefix}_${uid}`));
    }

    // Historical score & history remain readable even after student is deactivated!
    await assertSucceeds(getDoc(subRef(`S_IA_${uid}`)));
  }
});

test('RFI-04 getAfter() blocks same-batch deactivation + score write and allows write after reactivation', async () => {
  await seedMatrix();
  const owner = clientDb('owner1');
  const sid = 'S_AA_owner1';
  const studentRef = doc(owner, 'students', sid);
  const subRef = doc(owner, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid);

  // Atomic batch deactivating student AND writing a score in the same batch => MUST DENY
  const badBatch = writeBatch(owner);
  badBatch.update(studentRef, { active: false });
  badBatch.set(subRef, {
    studentId: sid,
    submitted: true,
    score: 18,
    updatedBy: 'owner1',
    updatedAt: serverTimestamp(),
  });
  await assertFails(badBatch.commit());

  // Deactivate separately, verify write denied, then reactivate and verify write succeeds
  await assertSucceeds(updateDoc(studentRef, { active: false }));
  await assertFails(
    setDoc(subRef, {
      studentId: sid,
      submitted: true,
      score: 18,
      updatedBy: 'owner1',
      updatedAt: serverTimestamp(),
    }),
  );

  await assertSucceeds(updateDoc(studentRef, { active: true }));
  await assertSucceeds(
    setDoc(subRef, {
      studentId: sid,
      submitted: true,
      score: 18,
      updatedBy: 'owner1',
      updatedAt: serverTimestamp(),
    }),
  );
  const snap = await getDoc(subRef);
  assert.equal(snap.data()?.score, 18);
});

test('RFI-04 empirical Rules access budget probe: verifies Create <= 6 and Update+History <= 2 succeed atomically for both teacher and owner', async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'profiles', 'owner1'), { role: 'super_admin', active: true, name: 'Owner' });
    await setDoc(doc(db, 'profiles', 'teacher1'), { role: 'teacher', active: true, name: 'Teacher 1' });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID), {
      teacherUid: 'teacher1',
      roomId: 'R1',
      subjectId: 'ENG',
      termId: 'T1',
      active: true,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'work', WORK_ID), {
      title: 'Chunk Probe Work',
      maxScore: 20,
      createdBy: 'teacher1',
      createdAt: serverTimestamp(),
      active: true,
    });
    const b = writeBatch(db);
    for (let i = 1; i <= 12; i++) {
      const sid = `P_${String(i).padStart(2, '0')}`;
      b.set(doc(db, 'students', sid), { code: sid, name: `Probe ${i}`, active: true });
      b.set(doc(db, 'teachingAssignments', COURSE_ID, 'roster', sid), { studentId: sid, name: `Probe ${i}`, active: true });
    }
    await b.commit();
  });

  // Teacher batch creates 6 students atomically (P_01..P_06) -> MUST SUCCEED
  const teacher = clientDb('teacher1');
  const create6Teacher = writeBatch(teacher);
  for (let i = 1; i <= 6; i++) {
    const sid = `P_${String(i).padStart(2, '0')}`;
    create6Teacher.set(doc(teacher, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid), {
      studentId: sid,
      submitted: true,
      score: 10,
      updatedBy: 'teacher1',
      updatedAt: serverTimestamp(),
    });
  }
  await assertSucceeds(create6Teacher.commit());

  // Owner (other-teacher course, +1 profile lookup) batch creates 6 students atomically (P_07..P_12) -> MUST SUCCEED
  const owner = clientDb('owner1');
  const create6Owner = writeBatch(owner);
  for (let i = 7; i <= 12; i++) {
    const sid = `P_${String(i).padStart(2, '0')}`;
    create6Owner.set(doc(owner, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid), {
      studentId: sid,
      submitted: true,
      score: 10,
      updatedBy: 'owner1',
      updatedAt: serverTimestamp(),
    });
  }
  await assertSucceeds(create6Owner.commit());

  // Teacher & Owner batch update+history for 2 students atomically -> MUST SUCCEED
  for (const [uid, ids] of [
    ['teacher1', ['P_01', 'P_02']],
    ['owner1', ['P_07', 'P_08']],
  ]) {
    const db = clientDb(uid);
    const upd2 = writeBatch(db);
    for (const sid of ids) {
      const sRef = doc(db, 'teachingAssignments', COURSE_ID, 'work', WORK_ID, 'submissions', sid);
      const hid = `upd2_${uid}`;
      upd2.set(doc(sRef, 'history', hid), {
        beforeScore: 10,
        beforeSubmitted: true,
        afterScore: 15,
        afterSubmitted: true,
        actor: uid,
        at: serverTimestamp(),
      });
      upd2.set(sRef, {
        studentId: sid,
        submitted: true,
        score: 15,
        auditId: hid,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
    await assertSucceeds(upd2.commit());
  }
});
