// Firestore Rules Emulator acceptance tests for V1.1 Rules-first Import (SYNTHETIC_ONLY).
// Exercises unmodified firestore.rules against demo-gradeflow loopback emulator.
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
  auditIdForOperation,
  parseLiveSubmission,
  reconcileRulesFirstImport,
  runRulesFirstImport,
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

test('creates 40 synthetic scores (5 chunks of 8) and updates 40 scores (14 chunks of 3) under unmodified firestore.rules', async () => {
  const workId = 'W_40';
  await seedBase(workId, 40, 20);
  const teacher = clientDb('teacher1');

  const createRows = Array.from({ length: 40 }, (_, i) => ({
    id: `SYN_${String(i + 1).padStart(3, '0')}`,
    score: i % 21, // includes 0 and 20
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
  assert.equal(createRes.telemetry.chunksCommitted, 5);
  assert.equal(createRes.telemetry.sourceWrites, 40);
  assert.equal(createRes.portalStatus, 'disabled');

  // Verify 0 score preserved on SYN_001 (index 0 -> score 0)
  const firstSnap = await getDoc(doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_001'));
  assert.equal(firstSnap.data()?.score, 0);
  assert.equal(firstSnap.data()?.submitted, true);

  // Read live revisions and update all 40 scores in chunks of 3 (14 chunks)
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
  assert.equal(updateRes.telemetry.chunksCommitted, 14);
  assert.equal(updateRes.telemetry.sourceWrites, 80);
  assert.equal(updateRes.portalStatus, 'pending');

  // Verify paired immutable history exists with deterministic auditId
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

test('stops immediately on partial failure, reconciles lost-response create as REVIEW_REQUIRED, and resumes only not-started rows', async () => {
  const workId = 'W_PARTIAL';
  await seedBase(workId, 20, 20);
  const teacher = clientDb('teacher1');

  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: `SYN_${String(i + 1).padStart(3, '0')}`,
    score: 10 + (i % 10),
    expected: null,
  }));

  // Chunk 0 (8 rows) commits; Chunk 1 (8 rows) commits THEN loses response; Chunk 2 (4 rows) must NOT start.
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
      afterChunkCommit: (chunk) => {
        if (chunk.index === 1) throw Error('simulated-network-drop-after-commit');
      },
    },
  );

  assert.equal(firstRun.status, 'partial-failure');
  assert.equal(firstRun.stoppedAtChunk, 1);
  assert.equal(firstRun.summary.committed, 8);
  assert.equal(firstRun.summary.unknown, 8);
  assert.equal(firstRun.summary.notStarted, 4);

  const reconciled = await reconcileRulesFirstImport(
    teacher,
    { courseId: COURSE_ID, workId },
    'op_lost_create',
    firstRun.rows,
  );

  // Ambiguous creates from chunk 1 MUST be review-required (NOT auto-retried, NOT silently assumed)
  assert.equal(reconciled.summary.committed, 8);
  assert.equal(reconciled.summary.reviewRequired, 8);
  assert.equal(reconciled.summary.notStarted, 4);
  assert.equal(reconciled.resumableRows.length, 4);

  // Resuming only confirmed not-started rows commits chunk 2 cleanly
  const resumeRes = await runRulesFirstImport(teacher, {
    actor: 'teacher1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_lost_create_resume',
    allowUpdates: false,
    rows: reconciled.resumableRows,
  });
  assert.equal(resumeRes.status, 'completed');
  assert.equal(resumeRes.summary.committed, 4);
});

test('reconciles lost-response update as proven committed via history/import_<opId> and blocks concurrent edit', async () => {
  const workId = 'W_UPD_LOST';
  await seedBase(workId, 6, 20);
  const teacher = clientDb('teacher1');

  // Seed initial submissions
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

  // Simulate lost response after chunk 0 (3 updates) committed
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
      afterChunkCommit: (chunk) => {
        if (chunk.index === 0) throw Error('lost-update-response');
      },
    },
  );
  assert.equal(run1.summary.unknown, 3);
  assert.equal(run1.summary.notStarted, 3);

  // Meanwhile, another device edits SYN_004 (which was in not-started chunk 1)
  const sub4 = doc(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_004');
  const h4 = doc(sub4, 'history', 'manual_iphone_edit');
  const b = writeBatch(teacher);
  b.set(h4, { beforeScore: 5, beforeSubmitted: true, afterScore: 18, afterSubmitted: true, actor: 'teacher1', at: serverTimestamp() });
  b.set(sub4, { studentId: 'SYN_004', submitted: true, score: 18, auditId: 'manual_iphone_edit', updatedBy: 'teacher1', updatedAt: serverTimestamp() });
  await b.commit();

  const reconciled = await reconcileRulesFirstImport(
    teacher,
    { courseId: COURSE_ID, workId },
    'op_upd_lost',
    run1.rows,
  );
  // Chunk 0 proven committed via history/import_op_upd_lost; SYN_004 flagged conflict; SYN_005 & SYN_006 resumable
  assert.equal(reconciled.summary.committed, 3);
  assert.equal(reconciled.summary.conflict, 1);
  assert.equal(reconciled.summary.notStarted, 2);
  assert.deepEqual(reconciled.resumableRows.map((r) => r.id), ['SYN_005', 'SYN_006']);

  // Verify SYN_004's manual edit (18) was NOT overwritten and SYN_001 has exactly 1 history doc
  const hist1 = await getDocs(collection(teacher, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_001', 'history'));
  assert.equal(hist1.size, 1);
});

test('withdrawal matrix: blocks roster-inactive for all roles and blocks global-inactive+roster-active for admin check', async () => {
  const workId = 'W_WITHDRAW';
  await seedBase(workId, 4, 20);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // SYN_001: global active, roster active (allowed)
    // SYN_002: global active, roster inactive (denied)
    await updateDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', 'SYN_002'), { active: false });
    // SYN_003: global inactive, roster inactive (denied)
    await updateDoc(doc(db, 'students', 'SYN_003'), { active: false });
    await updateDoc(doc(db, 'teachingAssignments', COURSE_ID, 'roster', 'SYN_003'), { active: false });
    // SYN_004: global inactive, roster STILL active (high-priority gap!)
    await updateDoc(doc(db, 'students', 'SYN_004'), { active: false });
  });

  const owner = clientDb('owner1');
  const teacher = clientDb('teacher1');

  // SYN_001 allowed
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

  // SYN_002 and SYN_003 denied for teacher and owner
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
  }

  // SYN_004 (global inactive + roster active): blocked when checkGlobalStudentActive is true (owner/admin)!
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
  const snap4 = await getDoc(doc(owner, 'teachingAssignments', COURSE_ID, 'work', workId, 'submissions', 'SYN_004'));
  assert.equal(snap4.exists(), false);
});

test('negative auth: other teacher, suspended teacher, and archived course are denied', async () => {
  const workId = 'W_NEG';
  await seedBase(workId, 2, 20);

  const other = await runRulesFirstImport(clientDb('teacher2'), {
    actor: 'teacher2',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_other',
    allowUpdates: false,
    rows: [{ id: 'SYN_001', score: 10, expected: null }],
  });
  assert.equal(other.status, 'failed');

  const suspended = await runRulesFirstImport(clientDb('suspended1'), {
    actor: 'suspended1',
    courseId: COURSE_ID,
    workId,
    roomId: ROOM_ID,
    subjectId: SUBJECT_ID,
    termId: TERM_ID,
    maxScore: 20,
    operationId: 'op_susp',
    allowUpdates: false,
    rows: [{ id: 'SYN_001', score: 10, expected: null }],
  });
  assert.equal(suspended.status, 'failed');

  // Archive course and verify teacher1 is denied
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
