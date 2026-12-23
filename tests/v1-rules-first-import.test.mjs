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
  PORTAL_LOOKUP_OVERHEAD_READS,
  acknowledgeReviewRow,
  applyPortalSyncResult,
  auditIdForOperation,
  classifyReconciledRow,
  estimateImportQuota,
  extractResumableRows,
  hasUnresolvedOperation,
  mergeResumeResults,
  pendingPortalStudentIds,
  pendingPortalSyncBuckets,
  planRulesFirstChunks,
  rulesFirstImportEnabled,
  sameExpectedSubmission,
  syncPortalStatusesAfterReconcile,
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

test('planRulesFirstChunks separates creates (<=6) and updates (<=2), skips unchanged updates, and enforces hard bounds', () => {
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
  const unchanged = { id: 'SYN-UNCHANGED', score: 12, expected: samplePrior };

  const { chunks, skippedUnchangedRows, quota } = planRulesFirstChunks({
    ...baseScope,
    allowUpdates: true,
    rows: [...creates, ...updates, unchanged],
  });

  assert.equal(DEFAULT_CREATE_CHUNK_SIZE, 6);
  assert.equal(DEFAULT_UPDATE_CHUNK_SIZE, 2);
  assert.equal(MAX_CREATE_CHUNK_SIZE, 6);
  assert.equal(MAX_UPDATE_CHUNK_SIZE, 2);
  assert.equal(skippedUnchangedRows, 1);
  assert.deepEqual(
    chunks.map((c) => [c.kind, c.rows.length]),
    [
      ['create', 6],
      ['create', 6],
      ['create', 6],
      ['create', 1],
      ['update', 2],
      ['update', 2],
      ['update', 2],
      ['update', 2],
    ],
  );
  assert.equal(quota.totalChunks, 8);
  assert.equal(quota.skippedUnchangedRows, 1);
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
  // Rejects changed update rows when allowUpdates is false.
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

test('RFI-06: classifyReconciledRow verifies all 5 history fields, separates committedPreviously vs currentScoreMatches, and fails closed on mismatch', () => {
  const opId = 'op_reconcile_1';
  const actor = 'owner-1';

  // Create row missing on server -> confirmed not-started (safe to resume)
  const missingCreate = classifyReconciledRow(
    { id: 'S1', kind: 'create', score: 15, expected: null },
    opId,
    actor,
    { exists: false },
  );
  assert.equal(missingCreate.status, 'not-started');

  // Create row now exists with same score -> MUST be review-required (no auditId on V1 create)
  const ambiguousCreate = classifyReconciledRow(
    { id: 'S1', kind: 'create', score: 15, expected: null },
    opId,
    actor,
    {
      exists: true,
      submitted: true,
      score: 15,
      auditId: null,
      updatedBy: actor,
      updatedAt: { seconds: 1700000100, nanoseconds: 0 },
    },
  );
  assert.equal(ambiguousCreate.status, 'review-required');
  assert.equal(ambiguousCreate.reason, 'create-outcome-ambiguous-no-audit-id');

  // Update row with full 5-field history match (even if teacher later edited score to 20)
  const provenLaterEdited = classifyReconciledRow(
    { id: 'S2', kind: 'update', score: 19, expected: samplePrior },
    opId,
    actor,
    {
      exists: true,
      submitted: true,
      score: 20, // legitimately edited later
      auditId: 'later_manual_edit',
      updatedAt: { seconds: 1700000500, nanoseconds: 0 },
      history: {
        exists: true,
        actor,
        beforeScore: 12,
        beforeSubmitted: true,
        afterScore: 19,
        afterSubmitted: true,
      },
    },
  );
  assert.equal(provenLaterEdited.status, 'committed');
  assert.equal(provenLaterEdited.observed.committedPreviously, true);
  assert.equal(provenLaterEdited.observed.currentScoreMatches, false);

  // auditId matches submission BUT history doc is missing -> MUST be REVIEW_REQUIRED (never committed)
  const missingHistory = classifyReconciledRow(
    { id: 'S2', kind: 'update', score: 19, expected: samplePrior },
    opId,
    actor,
    {
      exists: true,
      submitted: true,
      score: 19,
      auditId: auditIdForOperation(opId),
      updatedAt: { seconds: 1700000200, nanoseconds: 0 },
      history: { exists: false },
    },
  );
  assert.equal(missingHistory.status, 'review-required');
  assert.equal(missingHistory.reason, 'history-evidence-mismatch');

  // history doc exists BUT actor or afterScore mismatches -> MUST be REVIEW_REQUIRED
  const badHistory = classifyReconciledRow(
    { id: 'S2', kind: 'update', score: 19, expected: samplePrior },
    opId,
    actor,
    {
      exists: true,
      submitted: true,
      score: 19,
      auditId: auditIdForOperation(opId),
      updatedAt: { seconds: 1700000200, nanoseconds: 0 },
      history: {
        exists: true,
        actor: 'other-teacher',
        beforeScore: 12,
        beforeSubmitted: true,
        afterScore: 19,
        afterSubmitted: true,
      },
    },
  );
  assert.equal(badHistory.status, 'review-required');
  assert.equal(badHistory.reason, 'history-evidence-mismatch');

  // Update row changed by another device -> conflict (never overwrite)
  const conflict = classifyReconciledRow(
    { id: 'S2', kind: 'update', score: 19, expected: samplePrior },
    opId,
    actor,
    {
      exists: true,
      submitted: true,
      score: 17,
      auditId: 'manual_other_edit',
      updatedAt: { seconds: 1700000300, nanoseconds: 0 },
      history: { exists: false },
    },
  );
  assert.equal(conflict.status, 'conflict');
  assert.equal(conflict.reason, 'stale-revision-changed-elsewhere');

  // extractResumableRows returns ONLY confirmed not-started rows
  const resumable = extractResumableRows([
    { id: 'A', kind: 'create', score: 10, expected: null, status: 'committed', chunkIndex: 0 },
    { id: 'B', kind: 'create', score: 11, expected: null, status: 'review-required', chunkIndex: 1 },
    { id: 'C', kind: 'update', score: 12, expected: samplePrior, status: 'conflict', chunkIndex: 1 },
    { id: 'D', kind: 'create', score: 13, expected: null, status: 'not-started', chunkIndex: 2 },
  ]);
  assert.deepEqual(resumable, [{ id: 'D', score: 13, expected: null }]);
});

test('RFI-01 & RFI-02: mergeResumeResults preserves cumulative state, enforces same operationId, and acknowledgeReviewRow unblocks cleanly', () => {
  const opId = 'op_merge_1';
  const prev = {
    operationId: opId,
    status: 'partial-failure',
    stoppedAtChunk: 1,
    stopReason: 'stale record',
    skippedUnchangedRows: 0,
    rows: [
      { id: 'S1', kind: 'create', score: 10, expected: null, status: 'committed', chunkIndex: 0 },
      { id: 'S2', kind: 'create', score: 11, expected: null, status: 'review-required', chunkIndex: 1 },
      { id: 'S3', kind: 'update', score: 12, expected: samplePrior, status: 'conflict', chunkIndex: 1 },
      { id: 'S4', kind: 'create', score: 13, expected: null, status: 'not-started', chunkIndex: 2 },
    ],
    summary: { total: 4, committed: 1, reviewRequired: 1, reviewedAccepted: 0, conflict: 1, unknown: 0, failed: 0, notStarted: 1 },
    telemetry: { chunksCommitted: 1, chunksFailed: 1, chunksNotStarted: 1, observedClientReads: 12, clientReads: 12, sourceWrites: 1 },
    portalStatus: 'acknowledged',
    portalStatuses: { S1: 'acknowledged' },
  };

  assert.equal(hasUnresolvedOperation(prev.rows), true);

  // Acknowledge REVIEW_REQUIRED row without touching Firestore
  const acked = acknowledgeReviewRow(prev, 'S2', true);
  assert.equal(acked.summary.reviewRequired, 0);
  assert.equal(acked.summary.reviewedAccepted, 1);
  // RFI-03: reviewed-accepted S2 enters Portal review-sync-pending queue immediately
  assert.equal(acked.portalStatuses.S2, 'review-sync-pending');

  // Mismatched operationId must throw
  assert.throws(() =>
    mergeResumeResults(acked, { ...acked, operationId: 'different_op', rows: [] }, true),
  );

  // Merge resumed S4 into cumulative operation
  const resumedS4 = {
    operationId: opId,
    status: 'completed',
    stoppedAtChunk: null,
    skippedUnchangedRows: 0,
    rows: [{ id: 'S4', kind: 'create', score: 13, expected: null, status: 'committed', chunkIndex: 0 }],
    summary: { total: 1, committed: 1, reviewRequired: 0, reviewedAccepted: 0, conflict: 0, unknown: 0, failed: 0, notStarted: 0 },
    telemetry: { chunksCommitted: 1, chunksFailed: 0, chunksNotStarted: 0, observedClientReads: 5, clientReads: 5, sourceWrites: 1 },
    portalStatus: 'pending',
    portalStatuses: { S4: 'pending' },
  };
  const merged = mergeResumeResults(acked, resumedS4, true);
  assert.equal(merged.summary.committed, 2); // S1 + S4
  assert.equal(merged.summary.reviewedAccepted, 1); // S2 preserved
  assert.equal(merged.summary.conflict, 1); // S3 preserved!
  assert.equal(merged.summary.notStarted, 0);
  assert.equal(merged.telemetry.observedClientReads, 17);
  assert.equal(merged.telemetry.sourceWrites, 2);
  // S1 stays acknowledged, S2 stays review-sync-pending, newly committed S4 becomes pending!
  assert.deepEqual(merged.portalStatuses, {
    S1: 'acknowledged',
    S2: 'review-sync-pending',
    S4: 'pending',
  });
  assert.deepEqual(pendingPortalSyncBuckets(merged.rows, merged.portalStatuses, true), {
    committedPendingIds: ['S4'],
    reviewedSyncPendingIds: ['S2'],
    allPendingIds: ['S4', 'S2'],
  });
});

test('RFI-03 exact repro: reviewed-accepted row enters Portal queue, sets completed-with-review, and preserves evidenceAnomaly', () => {
  const initial = {
    operationId: 'op_rfi03',
    status: 'partial-failure',
    stoppedAtChunk: 1,
    skippedUnchangedRows: 0,
    rows: [
      { id: 'SYN_001', kind: 'create', score: 15, expected: null, status: 'committed', chunkIndex: 0 },
      {
        id: 'SYN_002',
        kind: 'update',
        score: 18,
        expected: samplePrior,
        status: 'review-required',
        reason: 'history-evidence-mismatch',
        evidenceAnomaly: true,
        observed: { exists: true, submitted: true, score: 18 },
        chunkIndex: 1,
      },
    ],
    summary: { total: 2, committed: 1, reviewRequired: 1, reviewedAccepted: 0, conflict: 0, unknown: 0, failed: 0, notStarted: 0 },
    telemetry: { chunksCommitted: 1, chunksFailed: 1, chunksNotStarted: 0, observedClientReads: 10, clientReads: 10, sourceWrites: 1 },
    portalStatus: 'acknowledged',
    portalStatuses: { SYN_001: 'acknowledged' },
  };

  const afterAck = acknowledgeReviewRow(initial, 'SYN_002', true);
  assert.equal(afterAck.status, 'completed-with-review');
  assert.equal(afterAck.portalStatus, 'pending');
  assert.deepEqual(pendingPortalStudentIds(afterAck.rows, afterAck.portalStatuses, true), ['SYN_002']);
  assert.equal(afterAck.portalStatuses.SYN_002, 'review-sync-pending');
  assert.equal(afterAck.rows.find((r) => r.id === 'SYN_002')?.evidenceAnomaly, true);
});

test('RFI-03: per-student Portal Sync enqueues newly reconciled commits and separates disabled from acknowledged', async () => {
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
  assert.deepEqual(disabledResult, {
    status: 'disabled',
    attemptedIds: [],
    acknowledgedIds: [],
    failedIds: [],
  });
  assert.equal(called, 0);

  // S1 acknowledged, S2 failed, S3 newly reconciled from unknown -> committed
  const rows = [
    { id: 'S1', kind: 'update', score: 15, expected: samplePrior, status: 'committed', chunkIndex: 0 },
    { id: 'S2', kind: 'update', score: 16, expected: samplePrior, status: 'committed', chunkIndex: 0 },
    { id: 'S3', kind: 'update', score: 17, expected: samplePrior, status: 'committed', chunkIndex: 1 },
  ];
  const afterReconcile = syncPortalStatusesAfterReconcile(
    { S1: 'acknowledged', S2: 'failed' },
    rows,
    true,
  );
  assert.deepEqual(afterReconcile, { S1: 'acknowledged', S2: 'failed', S3: 'pending' });
  assert.deepEqual(pendingPortalStudentIds(rows, afterReconcile, true), ['S2', 'S3']);

  const retryResult = await syncRulesFirstPortal({
    actor: 'owner-1',
    courseId: baseScope.courseId,
    workId: baseScope.workId,
    studentIds: ['S2', 'S3'],
    portalEnabled: true,
    syncFn: async (_a, _c, _w, sid) => sid !== 'S2',
  });
  assert.deepEqual(retryResult, {
    status: 'failed',
    attemptedIds: ['S2', 'S3'],
    acknowledgedIds: ['S3'],
    failedIds: ['S2'],
  });
  const afterRetry = applyPortalSyncResult(afterReconcile, retryResult);
  assert.deepEqual(afterRetry, { S1: 'acknowledged', S2: 'failed', S3: 'acknowledged' });
});

test('RFI-08: estimateImportQuota uses +15 lookup overhead and flags Student Portal read pressure', () => {
  assert.equal(PORTAL_LOOKUP_OVERHEAD_READS, 15);
  const estimate300 = estimateImportQuota({
    createRows: 0,
    updateRows: 300,
    checkGlobalStudentActive: true,
  });
  assert.equal(estimate300.estimatedSourceWrites, 600);
  assert.equal(estimate300.estimatedPortalReadsWorstCase, 300 * (449 + 15));
  assert.equal(estimate300.portalReadWarning, true);

  const estimate30 = estimateImportQuota({ createRows: 30, updateRows: 0 });
  assert.equal(estimate30.estimatedPortalReadsWorstCase, 30 * (449 + 15));
  assert.equal(estimate30.portalReadWarning, false);
});
