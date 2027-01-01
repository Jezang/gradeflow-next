// Firestore Rules Emulator acceptance tests for V1.1 Rules-first Import (SYNTHETIC_ONLY).
// Exercises unmodified firestore.rules against isolated demo-gradeflow-rules-first-import emulator project.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  acknowledgeReviewRow,
  auditIdForOperation,
  mergeResumeResults,
  parseLiveSubmission,
  pendingPortalStudentIds,
  reconcileRulesFirstImport,
  runRulesFirstImport,
  syncPortalStatusesAfterReconcile,
} from '../lib/v1-rules-first-import.ts';

let env;

const COURSE_ID = 'teacher1__R1__ENG__T1';
const ROOM_ID = 'R1';
const SUBJECT_ID = 'ENG';
const TERM_ID = 'T1';

async function seedBase(workId, studentCount = 40, maxScore = 20) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'profiles', 'owner1'), { role: 'super_admin', active: true, name: 'Owner' });
    await setDoc(doc(db, 'profiles', 'teacher1'), { role: 'teacher', active: true, name: 'Teacher 1' });
    await setDoc(doc(db, 'profiles', 'teacher2'), { role: 'teacher', active: true, name: 'Teacher 2' });
    await setDoc(doc(db, 'profiles', 'suspended1'), { role: 'teacher', active: false, name: 'Suspended' });
    await setDoc(doc(db, 'rooms', ROOM_ID), { code: ROOM_ID, name: 'M2/1', active: true });
    await setDoc(doc(db, 'subjects', SUBJECT_ID), { code: SUBJECT_ID, name: 'English', active: true });
    await setDoc(doc(db, 'terms', TERM_ID), { code: TERM_ID, name: '2569/2', active: true });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID), {
      teacherUid: 'teacher1',
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      active: true,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'teachingAssignments', COURSE_ID, 'work', workId), {
      title: 'Synthetic Midterm',
      maxScore,
      createdBy: 'teacher1',
      createdAt: serverTimestamp(),
      active: true,
    });

    const batch = writeBatch(db);
    for (let i = 1; i <= studentCount; i++) {
      const sid = `SYN_${String(i).padStart(3, '0')}`;
      batch.set(doc(db, 'students', sid), { code: sid, name: `Student ${i}`, active: true });
      batch.set(doc(db, 'teachingAssignments', COURSE_ID, 'roster', sid), {
        studentId: sid,
        name: `Student ${i}`,
        active: true,
      });
    }
    await batch.commit();
  });
}

function clientDb(uid) {
  return env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gradeflow-rules-first-import',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

test('creates 40 synthetic scores (7 chunks of 6), updates 40 scores (20 chunks of 2), and skips direct unchanged update under RFI-04 firestore.rules', async () => {
  const workId = 'W_40';
  await seedBase(workId, 40, 20);
  const teacher = clientDb('teacher1');

  const createRows = Array.from({ length: 40 }, (_, i) => ({
    id: `SYN_${String(i + 1).padStart(3, '0')}`,
    score: i % 21,
    expected: null,
  }));

  const createRes = await runRulesFirstImport(teacher, {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_create_40',
    allowUpdates: false,
    rows: createRows,
  });

  assert.equal(createRes.status, 'completed');
  assert.equal(createRes.summary.committed, 40);
  assert.equal(createRes.telemetry.chunksCommitted, 7);
  assert.equal(createRes.telemetry.sourceWrites, 40);
  assert.equal(createRes.portalStatus, 'disabled');

  // Verify 0 score preserved on SYN_001
  const firstSnap = await getDoc(doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_001'));
  assert.equal(firstSnap.data()?.score, 0);
  assert.equal(firstSnap.data()?.submitted, true);

  // Direct call with unchanged score MUST skip write and create zero history
  const noopRes = await runRulesFirstImport(teacher, {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_noop_check',
    allowUpdates: true,
    rows: [{ id: 'SYN_001', score: 0, expected: parseLiveSubmission(firstSnap.data()) }],
  });
  assert.equal(noopRes.status, 'completed');
  assert.equal(noopRes.skippedUnchangedRows, 1);
  assert.equal(noopRes.telemetry.sourceWrites, 0);
  const noopHist = await getDocs(collection(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_001', 'history'));
  assert.equal(noopHist.size, 0);

  // Update all 40 scores in chunks of 3 (14 chunks)
  const updateRows = await Promise.all(
    createRows.map(async (r) => {
      const snap = await getDoc(doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', r.id));
      return {
        id: r.id,
        score: r.score === 20 ? 19 : r.score + 1,
        expected: parseLiveSubmission(snap.data()),
      };
    }),
  );

  const updateRes = await runRulesFirstImport(
    teacher,
    {
      actor: 'teacher1',
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: 'op_update_40',
      allowUpdates: true,
      rows: updateRows,
    },
    { portalEnabled: true },
  );

  assert.equal(updateRes.status, 'completed');
  assert.equal(updateRes.summary.committed, 40);
  assert.equal(updateRes.telemetry.chunksCommitted, 20);
  assert.equal(updateRes.telemetry.sourceWrites, 80);
  assert.equal(updateRes.portalStatus, 'pending');

  const histSnap = await getDoc(
    doc(
      teacher,
      'teachingAssignments',
      COURSE_ID,
      'work',
      workId,
      'submissions',
      'SYN_001',
      'history',
      auditIdForOperation('op_update_40'),
    ),
  );
  assert.equal(histSnap.exists(), true);
  assert.equal(histSnap.data()?.beforeScore, 0);
  assert.equal(histSnap.data()?.afterScore, 1);
});

test('RFI-02: stops on partial failure, reconciles lost-response create as REVIEW_REQUIRED, acknowledges review, and resumes with SAME operationId + merge', async () => {
  const workId = 'W_PARTIAL';
  await seedBase(workId, 20, 20);
  const teacher = clientDb('teacher1');

  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: `SYN_${String(i + 1).padStart(3, '0')}`,
    score: 10 + (i % 10),
    expected: null,
  }));

  const firstRun = await runRulesFirstImport(
    teacher,
    {
      actor: 'teacher1',
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: 'op_lost_create',
      allowUpdates: false,
      rows,
    },
    {
      portalEnabled: true,
      afterChunkCommit: (chunk) => {
        if (chunk.index === 1) throw Error('simulated-network-drop-after-commit');
      },
    },
  );

  assert.equal(firstRun.status, 'partial-failure');
  assert.equal(firstRun.stoppedAtChunk, 1);
  assert.equal(firstRun.summary.committed, 6);
  assert.equal(firstRun.summary.unknown, 6);
  assert.equal(firstRun.summary.notStarted, 8);
  // RFI-08: reads from failed/uncertain chunk 1 were still counted
  assert.ok(firstRun.telemetry.clientReads >= 2 * (3 + 6 * 2));

  const reconciled = await reconcileRulesFirstImport(
    teacher,
    { actor: 'teacher1', courseId: COURSE_ID, workId },
    'op_lost_create',
    firstRun.rows,
  );
  assert.equal(reconciled.summary.committed, 6);
  assert.equal(reconciled.summary.reviewRequired, 6);
  assert.equal(reconciled.summary.notStarted, 8);
  assert.equal(reconciled.resumableRows.length, 8);

  // User inspects and explicitly acknowledges each REVIEW_REQUIRED row (no write, no fake history)
  let stateAfterReview = { ...firstRun, rows: reconciled.rows, summary: reconciled.summary };
  for (const r of reconciled.rows.filter((x) => x.status === 'review-required')) {
    stateAfterReview = acknowledgeReviewRow(stateAfterReview, r.id, true);
  }
  assert.equal(stateAfterReview.summary.reviewRequired, 0);
  assert.equal(stateAfterReview.summary.reviewedAccepted, 6);

  // Resume using SAME operationId and merge cumulative state
  const resumeRes = await runRulesFirstImport(
    teacher,
    {
      actor: 'teacher1',
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: 'op_lost_create',
      allowUpdates: false,
      rows: reconciled.resumableRows,
    },
    { portalEnabled: true },
  );
  const merged = mergeResumeResults(stateAfterReview, resumeRes, true);
  assert.equal(merged.status, 'completed-with-review');
  assert.equal(merged.summary.committed, 14); // 6 initial + 8 resumed
  assert.equal(merged.summary.reviewedAccepted, 6); // preserved!
  assert.equal(merged.summary.notStarted, 0);
  // RFI-03: reviewed-accepted rows with live docs remain syncable in Portal queue!
  const reviewedPending = pendingPortalStudentIds(merged.rows, merged.portalStatuses, true);
  assert.equal(reviewedPending.length, 20);
  assert.equal(merged.portalStatus, 'pending');
});

test('RFI-03 & RFI-06: verifies 5-field history proof on lost-response update, enqueues reconciled commits for Portal Sync, fails closed on read error and tampered history', async () => {
  const workId = 'W_UPD_LOST';
  await seedBase(workId, 6, 20);
  const teacher = clientDb('teacher1');

  await runRulesFirstImport(teacher, {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_seed_6',
    allowUpdates: false,
    rows: Array.from({ length: 6 }, (_, i) => ({
      id: `SYN_${String(i + 1).padStart(3, '0')}`,
      score: 5,
      expected: null,
    })),
  });

  const rows = await Promise.all(
    Array.from({ length: 6 }, async (_, i) => {
      const id = `SYN_${String(i + 1).padStart(3, '0')}`;
      const snap = await getDoc(doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', id));
      return { id, score: 15, expected: parseLiveSubmission(snap.data()) };
    }),
  );

  const run1 = await runRulesFirstImport(
    teacher,
    {
      actor: 'teacher1',
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: 'op_upd_lost',
      allowUpdates: true,
      rows,
    },
    {
      portalEnabled: true,
      afterChunkCommit: (chunk) => {
        if (chunk.index === 0) throw Error('lost-update-response');
      },
    },
  );
  assert.equal(run1.summary.unknown, 2);
  assert.equal(run1.summary.notStarted, 4);

  // Another device edits SYN_004 in not-started chunk
  const sub4 = doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_004');
  const h4 = doc(sub4, 'history', 'manual_iphone_edit');
  const b = writeBatch(teacher);
  b.set(h4, { beforeScore: 5, beforeSubmitted: true, afterScore: 18, afterSubmitted: true, actor: 'teacher1', at: serverTimestamp() });
  b.set(sub4, { studentId: 'SYN_004', submitted: true, score: 18, auditId: 'manual_iphone_edit', updatedBy: 'teacher1', updatedAt: serverTimestamp() });
  await b.commit();

  // First: simulate offline/unavailable read on SYN_005 -> MUST stay unknown (fail closed, never not-started)
  const failClosedReconcile = await reconcileRulesFirstImport(
    teacher,
    { actor: 'teacher1', courseId: COURSE_ID, workId },
    'op_upd_lost',
    run1.rows,
    {
      beforeRowRead: (sid) => {
        if (sid === 'SYN_005') throw Error('simulated-offline-read');
      },
    },
  );
  const syn5 = failClosedReconcile.rows.find((r) => r.id === 'SYN_005');
  assert.equal(syn5?.status, 'unknown');
  assert.equal(syn5?.reason, 'reconcile-read-unavailable');

  // Second: tamper SYN_002 history evidence (wrong afterScore) -> MUST classify as review-required!
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(
      doc(
        ctx.firestore(),
        'teachingAssignments',
        COURSE_ID,
        'work',
        workId,
        'submissions',
        'SYN_002',
        'history',
        auditIdForOperation('op_upd_lost'),
      ),
      { afterScore: 14 },
    );
  });

  const reconciled = await reconcileRulesFirstImport(
    teacher,
    { actor: 'teacher1', courseId: COURSE_ID, workId },
    'op_upd_lost',
    run1.rows,
  );
  // SYN_001 proven committed by full 5-field history; SYN_002 flagged review-required (mismatch); SYN_004 conflict; SYN_003, SYN_005, SYN_006 resumable
  assert.equal(reconciled.summary.committed, 1);
  assert.equal(reconciled.summary.reviewRequired, 1);
  assert.equal(reconciled.rows.find((r) => r.id === 'SYN_002')?.reason, 'history-evidence-mismatch');
  assert.equal(reconciled.summary.conflict, 1);
  assert.equal(reconciled.summary.notStarted, 3);
  assert.deepEqual(reconciled.resumableRows.map((r) => r.id), ['SYN_003', 'SYN_005', 'SYN_006']);

  // RFI-03: Newly reconciled committed row (SYN_001) MUST enter Portal Sync queue!
  const nextPortal = syncPortalStatusesAfterReconcile(run1.portalStatuses, reconciled.rows, true);
  assert.deepEqual(pendingPortalStudentIds(reconciled.rows, nextPortal, true), ['SYN_001']);
});

test('withdrawal matrix: blocks roster-inactive for all roles and blocks global-inactive+roster-active for admin check', async () => {
  const workId = 'W_WITHDRAW';
  await seedBase(workId, 4, 20);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await updateDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', 'SYN_002'), { active: false });
    await updateDoc(doc(db, 'students', 'SYN_003'), { active: false });
    await updateDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', 'SYN_003'), { active: false });
    await updateDoc(doc(db, 'students', 'SYN_004'), { active: false });
  });

  const owner = clientDb('owner1');
  const teacher = clientDb('teacher1');

  const ok = await runRulesFirstImport(owner, {
    actor: 'owner1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_w1',
    allowUpdates: false,
    checkGlobalStudentActive: true,
    rows: [{ id: 'SYN_001', score: 15, expected: null }],
  });
  assert.equal(ok.status, 'completed');

  for (const sid of ['SYN_002', 'SYN_003']) {
    const denied = await runRulesFirstImport(teacher, {
      actor: 'teacher1',
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: `op_denied_${sid}`,
      allowUpdates: false,
      rows: [{ id: sid, score: 15, expected: null }],
    });
    assert.equal(denied.status, 'failed');
    assert.equal(denied.stopReason, 'inactive roster');
    // RFI-08: reads counted even on failed chunk
    assert.ok(denied.telemetry.clientReads > 0);
  }

  const blockedGlobal = await runRulesFirstImport(owner, {
    actor: 'owner1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_global_inactive',
    allowUpdates: false,
    checkGlobalStudentActive: true,
    rows: [{ id: 'SYN_004', score: 15, expected: null }],
  });
  assert.equal(blockedGlobal.status, 'failed');
  assert.equal(blockedGlobal.stopReason, 'global student inactive');
  assert.ok(blockedGlobal.telemetry.clientReads > 0);

  // RFI-04 integrated proof: even regular teacher (checkGlobalStudentActive: false) is DENIED directly by firestore.rules!
  const blockedTeacherByRules = await runRulesFirstImport(teacher, {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_global_inactive_teacher',
    allowUpdates: false,
    checkGlobalStudentActive: false,
    rows: [{ id: 'SYN_004', score: 15, expected: null }],
  });
  assert.equal(blockedTeacherByRules.status, 'failed');
  assert.equal(blockedTeacherByRules.rows[0].status, 'failed');
  const snap4 = await getDoc(doc(owner, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_004'));
  assert.equal(snap4.exists(), false);
});

test('negative auth: other teacher, suspended teacher, and archived course are denied', async () => {
  const workId = 'W_NEG';
  await seedBase(workId, 2, 20);

  for (const [uid, opId] of [
    ['teacher2', 'op_other'],
    ['suspended1', 'op_susp'],
  ]) {
    const res = await runRulesFirstImport(clientDb(uid), {
      actor: uid,
      courseId: COURSE_ID,
      workId,
      roomId: ROOM_ID,
      subjectId: SUBJECT_ID,
      termId: TERM_ID,
      maxScore: 20,
      operationId: opId,
      allowUpdates: false,
      rows: [{ id: 'SYN_001', score: 10, expected: null }],
    });
    assert.equal(res.status, 'failed');
  }

  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'teachingAssignments', COURSE_ID), { active: false });
  });
  const archived = await runRulesFirstImport(clientDb('teacher1'), {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_arch',
    allowUpdates: false,
    rows: [{ id: 'SYN_001', score: 10, expected: null }],
  });
  assert.equal(archived.status, 'failed');
});
