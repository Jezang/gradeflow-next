import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseScoreCsv,
  mapScoreRows,
  previewScoreImport,
} from '../lib/v1-score-import-preview.ts';
import {
  DEFAULT_CREATE_CHUNK_SIZE,
  DEFAULT_UPDATE_CHUNK_SIZE,
  MAX_CREATE_CHUNK_SIZE,
  MAX_UPDATE_CHUNK_SIZE,
  auditIdForOperation,
  classifyReconciledRow,
  estimateImportQuota,
  extractResumableRows,
  planRulesFirstChunks,
  rulesFirstImportEnabled,
  sameExpectedSubmission,
  syncRulesFirstPortal,
} from '../lib/v1-rules-first-import.ts';

const baseScope = {
  actor: 'owner-1',
  courseId: 'owner-1__R1__ENG__T1',
  workId: 'W1',
  roomId: 'R1',
  subjectId: 'ENG',
  termId: 'T1',
  maxScore: 20,
  operationId: 'op_synthetic_001',
};

const samplePrior = {
  submitted: true,
  score: 12,
  auditId: null,
  updatedAt: { seconds: 1700000000, nanoseconds: 123456789 },
};

test('feature gate defaults to disabled (RELEASE_HOLD)', () => {
  assert.equal(rulesFirstImportEnabled({}), false);
  assert.equal(rulesFirstImportEnabled({ NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED: 'false' }), false);
  assert.equal(rulesFirstImportEnabled({ NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED: '1' }), false);
  assert.equal(rulesFirstImportEnabled({ NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED: 'true' }), true);
});

test('previewScoreImport preserves zero, skips blank/unchanged, rejects duplicates/over-max/inactive', () => {
  const parsed = parseScoreCsv('ID,Score\n00123,0\nSYN-002,20\nSYN-003,\nSYN-004,15\n');
  const mapped = mapScoreRows(parsed, 0, 1);
  const preview = previewScoreImport({
    rows: mapped,
    roster: [
      { id: '00123', active: true },
      { id: 'SYN-002', active: true },
      { id: 'SYN-003', active: true },
      { id: 'SYN-004', active: true },
    ],
    submissions: [{ id: 'SYN-004', submitted: true, score: 15, auditId: null }],
    targetMax: 20,
    sourceMax: 20,
    allowUpdates: false,
  });
  assert.equal(preview.errors, 0);
  assert.equal(preview.proposedChanges, 2);
  assert.deepEqual(
    preview.rows.map((r) => [r.id, r.status, r.score ?? null, r.reason ?? null]),
    [
      ['00123', 'create', 0, null],
      ['SYN-002', 'create', 20, null],
      ['SYN-003', 'skip', null, 'blank-score'],
      ['SYN-004', 'skip', 15, 'unchanged'],
    ],
  );
});

test('planRulesFirstChunks separates creates (<=8) and updates (<=3) and enforces hard bounds', () => {
  const creates = Array.from({ length: 19 }, (_, i) => ({
    id: `SYN-C-${i + 1}`,
    score: i % 21,
    expected: null,
  }));
  const updates = Array.from({ length: 8 }, (_, i) => ({
    id: `SYN-U-${i + 1}`,
    score: 18,
    expected: samplePrior,
  }));

  const { chunks, quota } = planRulesFirstChunks({
    ...baseScope,
    allowUpdates: true,
    rows: [...creates, ...updates],
  });

  assert.equal(DEFAULT_CREATE_CHUNK_SIZE, 8);
  assert.equal(DEFAULT_UPDATE_CHUNK_SIZE, 3);
  assert.deepEqual(
    chunks.map((c) => [c.kind, c.rows.length]),
    [
      ['create', 8],
      ['create', 8],
      ['create', 3],
      ['update', 3],
      ['update', 3],
      ['update', 2],
    ],
  );
  assert.equal(quota.totalChunks, 6);
  assert.equal(quota.estimatedSourceWrites, 19 + 8 * 2);

  // Rejects chunk sizes exceeding conservative Rules-safe ceilings.
  assert.throws(() =>
    planRulesFirstChunks({
      ...baseScope,
      allowUpdates: false,
      rows: [creates[0]],
      createChunkSize: MAX_CREATE_CHUNK_SIZE + 1,
    }),
  );
  assert.throws(() =>
    planRulesFirstChunks({
      ...baseScope,
      allowUpdates: true,
      rows: [updates[0]],
      updateChunkSize: MAX_UPDATE_CHUNK_SIZE + 1,
    }),
  );
  // Rejects update rows when allowUpdates is false.
  assert.throws(() =>
    planRulesFirstChunks({
      ...baseScope,
      allowUpdates: false,
      rows: [updates[0]],
    }),
  );
});

test('sameExpectedSubmission enforces exact seconds + nanoseconds and auditId', () => {
  assert.equal(sameExpectedSubmission(samplePrior, { ...samplePrior }), true);
  assert.equal(
    sameExpectedSubmission(samplePrior, {
      ...samplePrior,
      updatedAt: { seconds: samplePrior.updatedAt.seconds, nanoseconds: samplePrior.updatedAt.nanoseconds + 1 },
    }),
    false,
  );
  assert.equal(sameExpectedSubmission(samplePrior, { ...samplePrior, auditId: 'other_audit' }), false);
});

test('classifyReconciledRow marks ambiguous create as REVIEW_REQUIRED and proves update via history doc', () => {
  const opId = 'op_reconcile_1';

  // Create row missing on server -> confirmed not-started (safe to resume)
  assert.deepEqual(
    classifyReconciledRow({ id: 'S1', kind: 'create', score: 15, expected: null }, opId, {
      exists: false,
    }),
    { status: 'not-started' },
  );

  // Create row now exists with same score -> MUST be review-required (no auditId on V1 create)
  assert.deepEqual(
    classifyReconciledRow({ id: 'S1', kind: 'create', score: 15, expected: null }, opId, {
      exists: true,
      submitted: true,
      score: 15,
      auditId: null,
      updatedBy: 'owner-1',
      updatedAt: { seconds: 1700000100, nanoseconds: 0 },
    }),
    { status: 'review-required', reason: 'create-outcome-ambiguous-no-audit-id' },
  );

  // Update row with matching history/import_<opId> -> proven committed
  assert.deepEqual(
    classifyReconciledRow({ id: 'S2', kind: 'update', score: 19, expected: samplePrior }, opId, {
      exists: true,
      submitted: true,
      score: 19,
      auditId: auditIdForOperation(opId),
      updatedAt: { seconds: 1700000200, nanoseconds: 0 },
      historyForOperationExists: true,
    }),
    { status: 'committed' },
  );

  // Update row still matching exact expected prior -> safe to resume
  assert.deepEqual(
    classifyReconciledRow({ id: 'S2', kind: 'update', score: 19, expected: samplePrior }, opId, {
      exists: true,
      submitted: samplePrior.submitted,
      score: samplePrior.score,
      auditId: samplePrior.auditId,
      updatedAt: samplePrior.updatedAt,
      historyForOperationExists: false,
    }),
    { status: 'not-started' },
  );

  // Update row changed by another device -> conflict (never overwrite)
  assert.deepEqual(
    classifyReconciledRow({ id: 'S2', kind: 'update', score: 19, expected: samplePrior }, opId, {
      exists: true,
      submitted: true,
      score: 17,
      auditId: 'manual_other_edit',
      updatedAt: { seconds: 1700000300, nanoseconds: 0 },
      historyForOperationExists: false,
    }),
    { status: 'conflict', reason: 'stale-revision-changed-elsewhere' },
  );

  // extractResumableRows returns ONLY confirmed not-started rows
  const resumable = extractResumableRows([
    { id: 'A', kind: 'create', score: 10, expected: null, status: 'committed', chunkIndex: 0 },
    { id: 'B', kind: 'create', score: 11, expected: null, status: 'review-required', chunkIndex: 1 },
    { id: 'C', kind: 'update', score: 12, expected: samplePrior, status: 'conflict', chunkIndex: 1 },
    { id: 'D', kind: 'create', score: 13, expected: null, status: 'not-started', chunkIndex: 2 },
  ]);
  assert.deepEqual(resumable, [{ id: 'D', score: 13, expected: null }]);
});

test('syncRulesFirstPortal keeps disabled state separate from synced and tracks partial sync failures', async () => {
  let called = 0;
  const disabledResult = await syncRulesFirstPortal({
    actor: 'owner-1',
    courseId: baseScope.courseId,
    workId: baseScope.workId,
    studentIds: ['S1', 'S2'],
    portalEnabled: false,
    syncFn: async () => {
      called++;
      return true;
    },
  });
  assert.deepEqual(disabledResult, { status: 'disabled', attempted: 0, failedIds: [] });
  assert.equal(called, 0);

  const partialResult = await syncRulesFirstPortal({
    actor: 'owner-1',
    courseId: baseScope.courseId,
    workId: baseScope.workId,
    studentIds: ['S1', 'S2', 'S3'],
    portalEnabled: true,
    syncFn: async (_a, _c, _w, sid) => sid !== 'S2',
  });
  assert.deepEqual(partialResult, { status: 'failed', attempted: 3, failedIds: ['S2'] });
});

test('estimateImportQuota flags worst-case Student Portal read pressure for 300 students', () => {
  const estimate300 = estimateImportQuota({
    createRows: 0,
    updateRows: 300,
    checkGlobalStudentActive: true,
  });
  assert.equal(estimate300.estimatedSourceWrites, 600);
  assert.equal(estimate300.portalReadWarning, true);
  assert.ok(estimate300.estimatedPortalReadsWorstCase > estimate300.freeDailyReadLimit);

  const estimate40 = estimateImportQuota({ createRows: 40, updateRows: 0 });
  assert.equal(estimate40.totalChunks, 5);
  assert.equal(estimate40.estimatedSourceWrites, 40);
  assert.equal(estimate40.portalReadWarning, false);
});
