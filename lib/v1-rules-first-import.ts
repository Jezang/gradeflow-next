// GradeFlow V1.1 Rules-first sequential chunked score import (SYNTHETIC_ONLY / RELEASE_HOLD).
// Uses standard Firebase Web SDK under unmodified firestore.rules — no Admin SDK, WIF/OIDC, or new Server API.
import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';

// Conservative chunk sizes aligned with RFI-04 global-student Rules enforcement (+1 getAfter per student).
export const DEFAULT_CREATE_CHUNK_SIZE = 6;
export const MAX_CREATE_CHUNK_SIZE = 6;
export const DEFAULT_UPDATE_CHUNK_SIZE = 2;
export const MAX_UPDATE_CHUNK_SIZE = 2;
export const MAX_IMPORT_ROWS = 500;
export const DEFAULT_RECONCILE_CONCURRENCY = 10;
export const IMPORT_AUDIT_PREFIX = 'import_';
export const PORTAL_PROJECTION_READ_CAP = 449;
export const PORTAL_LOOKUP_OVERHEAD_READS = 15;
export const FREE_DAILY_READ_LIMIT = 50_000;
export const FREE_DAILY_WRITE_LIMIT = 20_000;

export type RevisionTimestamp = {
  seconds: number;
  nanoseconds: number;
};

export type ExpectedSubmission = {
  submitted: boolean;
  score: number | null;
  auditId: string | null;
  updatedAt: RevisionTimestamp;
};

export type ChunkImportRow = {
  id: string;
  score: number;
  expected: ExpectedSubmission | null;
};

export type RulesFirstImportScope = {
  actor: string;
  courseId: string;
  workId: string;
  roomId: string;
  subjectId: string;
  termId: string;
  maxScore: number;
};

export type RulesFirstImportInput = RulesFirstImportScope & {
  operationId: string;
  allowUpdates: boolean;
  rows: ChunkImportRow[];
  createChunkSize?: number;
  updateChunkSize?: number;
  checkGlobalStudentActive?: boolean;
};

export type ImportChunk = {
  index: number;
  kind: 'create' | 'update';
  rows: ChunkImportRow[];
};

export type RowExecutionStatus =
  | 'not-started'
  | 'committed'
  | 'review-required'
  | 'reviewed-accepted'
  | 'conflict'
  | 'failed'
  | 'unknown';

export type HistoryEvidence = {
  exists: boolean;
  actor?: string | null;
  beforeScore?: number | null;
  beforeSubmitted?: boolean;
  afterScore?: number | null;
  afterSubmitted?: boolean;
};

export type ObservedSubmission = {
  exists: boolean;
  submitted?: boolean;
  score?: number | null;
  auditId?: string | null;
  updatedBy?: string | null;
  updatedAt?: RevisionTimestamp | null;
  history?: HistoryEvidence;
  /** True when the operation's exact history evidence proves this operation committed previously. */
  committedPreviously?: boolean;
  /** True when the current live score still matches the imported target score. */
  currentScoreMatches?: boolean;
};

export type RowExecutionRecord = {
  id: string;
  kind: 'create' | 'update';
  score: number;
  expected: ExpectedSubmission | null;
  status: RowExecutionStatus;
  chunkIndex: number;
  reason?: string;
  /** Preserved when a row had history evidence mismatch even after user accepts the live score. */
  evidenceAnomaly?: boolean;
  observed?: ObservedSubmission;
};

export type ImportQuotaEstimate = {
  createRows: number;
  updateRows: number;
  skippedUnchangedRows: number;
  totalChunks: number;
  estimatedClientReads: number;
  estimatedSourceWrites: number;
  estimatedPortalWritesUpperBound: number;
  estimatedPortalReadsWorstCase: number;
  portalLookupOverheadReads: typeof PORTAL_LOOKUP_OVERHEAD_READS;
  freeDailyReadLimit: typeof FREE_DAILY_READ_LIMIT;
  freeDailyWriteLimit: typeof FREE_DAILY_WRITE_LIMIT;
  portalReadWarning: boolean;
};

export type PortalStudentStatus =
  | 'disabled'
  | 'pending'
  | 'review-sync-pending'
  | 'acknowledged'
  | 'failed';
export type PortalSyncStatus = 'disabled' | 'pending' | 'acknowledged' | 'failed';

export type ImportExecutionSummary = {
  total: number;
  committed: number;
  reviewRequired: number;
  reviewedAccepted: number;
  conflict: number;
  unknown: number;
  failed: number;
  notStarted: number;
};

export type ImportRunStatus =
  | 'completed'
  | 'completed-with-review'
  | 'partial-failure'
  | 'failed';

export type ImportRunResult = {
  operationId: string;
  status: ImportRunStatus;
  stoppedAtChunk: number | null;
  stopReason?: string;
  skippedUnchangedRows: number;
  rows: RowExecutionRecord[];
  summary: ImportExecutionSummary;
  telemetry: {
    chunksCommitted: number;
    chunksFailed: number;
    chunksNotStarted: number;
    /** Observed client SDK transaction reads (not Firestore billing total; excludes Rules reads). */
    observedClientReads: number;
    /** Alias for observedClientReads kept for backwards compatibility. */
    clientReads: number;
    sourceWrites: number;
  };
  portalStatus: PortalSyncStatus;
  portalStatuses: Record<string, PortalStudentStatus>;
};

export type ImportProgressEvent = {
  chunkIndex: number;
  totalChunks: number;
  kind: 'create' | 'update';
  committedRows: number;
  totalRows: number;
};

export type RunRulesFirstImportOptions = {
  portalEnabled?: boolean;
  onProgress?: (event: ImportProgressEvent) => void;
  /** Test-only hook invoked right before executing a chunk transaction. */
  beforeChunk?: (chunk: ImportChunk) => Promise<void> | void;
  /** Test-only hook invoked right after a chunk transaction commits (simulates lost response). */
  afterChunkCommit?: (chunk: ImportChunk) => Promise<void> | void;
};

export type ReconcileRulesFirstOptions = {
  concurrency?: number;
  /** Test-only hook to simulate server read failure during reconciliation. */
  beforeRowRead?: (studentId: string) => Promise<void> | void;
};

export type PortalSyncResult = {
  status: 'disabled' | 'acknowledged' | 'failed';
  attemptedIds: string[];
  acknowledgedIds: string[];
  failedIds: string[];
};

const SAFE_ID = /^[A-Za-z0-9_-]{1,180}$/;

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value) && !/^__.*__$/.test(value);
}

export function rulesFirstImportEnabled(env: Record<string, string | undefined>): boolean {
  return env.NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED === 'true';
}

export function auditIdForOperation(operationId: string): string {
  if (!isSafeId(operationId)) throw Error('invalid operationId');
  return IMPORT_AUDIT_PREFIX + operationId;
}

export function parseRevisionTimestamp(raw: unknown): RevisionTimestamp | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { seconds?: unknown; nanoseconds?: unknown };
  if (
    typeof candidate.seconds !== 'number' ||
    !Number.isSafeInteger(candidate.seconds) ||
    typeof candidate.nanoseconds !== 'number' ||
    !Number.isInteger(candidate.nanoseconds) ||
    candidate.nanoseconds < 0 ||
    candidate.nanoseconds >= 1_000_000_000
  ) {
    return null;
  }
  return { seconds: candidate.seconds, nanoseconds: candidate.nanoseconds };
}

export function parseLiveSubmission(data: DocumentData): ExpectedSubmission {
  const updatedAt = parseRevisionTimestamp(data.updatedAt);
  if (
    !updatedAt ||
    typeof data.submitted !== 'boolean' ||
    !(data.score === null || (typeof data.score === 'number' && Number.isFinite(data.score))) ||
    !(data.auditId === undefined || data.auditId === null || typeof data.auditId === 'string')
  ) {
    throw Error('invalid existing record');
  }
  return {
    submitted: data.submitted,
    score: data.score,
    auditId: (data.auditId as string | null | undefined) ?? null,
    updatedAt,
  };
}

export function sameExpectedSubmission(a: ExpectedSubmission, b: ExpectedSubmission): boolean {
  return (
    a.submitted === b.submitted &&
    a.score === b.score &&
    a.auditId === b.auditId &&
    a.updatedAt.seconds === b.updatedAt.seconds &&
    a.updatedAt.nanoseconds === b.updatedAt.nanoseconds
  );
}

export function isUnchangedUpdateRow(row: ChunkImportRow): boolean {
  return (
    row.expected !== null &&
    row.expected.submitted === true &&
    row.expected.score === row.score
  );
}

function validateChunkSizes(createChunkSize?: number, updateChunkSize?: number) {
  const createSize = createChunkSize ?? DEFAULT_CREATE_CHUNK_SIZE;
  const updateSize = updateChunkSize ?? DEFAULT_UPDATE_CHUNK_SIZE;
  if (
    !Number.isInteger(createSize) ||
    createSize < 1 ||
    createSize > MAX_CREATE_CHUNK_SIZE ||
    !Number.isInteger(updateSize) ||
    updateSize < 1 ||
    updateSize > MAX_UPDATE_CHUNK_SIZE
  ) {
    throw Error('invalid chunk size');
  }
  return { createSize, updateSize };
}

export function validateRulesFirstInput(input: RulesFirstImportInput) {
  const { createSize, updateSize } = validateChunkSizes(input.createChunkSize, input.updateChunkSize);
  if (
    ![
      input.actor,
      input.courseId,
      input.workId,
      input.roomId,
      input.subjectId,
      input.termId,
      input.operationId,
    ].every(isSafeId)
  ) {
    throw Error('invalid scope or operationId');
  }
  if (
    typeof input.allowUpdates !== 'boolean' ||
    typeof input.maxScore !== 'number' ||
    !Number.isFinite(input.maxScore) ||
    input.maxScore <= 0 ||
    input.maxScore > 1000
  ) {
    throw Error('invalid maxScore or options');
  }
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > MAX_IMPORT_ROWS) {
    throw Error('invalid row count');
  }
  const seen = new Set<string>();
  for (const row of input.rows) {
    if (
      !isSafeId(row.id) ||
      seen.has(row.id) ||
      typeof row.score !== 'number' ||
      !Number.isFinite(row.score) ||
      row.score < 0 ||
      row.score > input.maxScore
    ) {
      throw Error('invalid import row');
    }
    seen.add(row.id);
    if (row.expected !== null) {
      if (!input.allowUpdates && !isUnchangedUpdateRow(row)) {
        throw Error('updates require explicit confirmation');
      }
      const prior = row.expected;
      const ts = parseRevisionTimestamp(prior.updatedAt);
      const validPriorScore =
        prior.score === null ||
        (typeof prior.score === 'number' &&
          Number.isFinite(prior.score) &&
          prior.score >= 0 &&
          prior.score <= input.maxScore);
      if (
        typeof prior.submitted !== 'boolean' ||
        !validPriorScore ||
        (!prior.submitted && prior.score !== null) ||
        !(prior.auditId === null || isSafeId(prior.auditId)) ||
        !ts
      ) {
        throw Error('invalid expected revision');
      }
    }
  }
  return { createSize, updateSize };
}

export function estimateImportQuota({
  createRows,
  updateRows,
  skippedUnchangedRows = 0,
  createChunkSize = DEFAULT_CREATE_CHUNK_SIZE,
  updateChunkSize = DEFAULT_UPDATE_CHUNK_SIZE,
  checkGlobalStudentActive = false,
}: {
  createRows: number;
  updateRows: number;
  skippedUnchangedRows?: number;
  createChunkSize?: number;
  updateChunkSize?: number;
  checkGlobalStudentActive?: boolean;
}): ImportQuotaEstimate {
  const { createSize, updateSize } = validateChunkSizes(createChunkSize, updateChunkSize);
  const createChunks = Math.ceil(createRows / createSize);
  const updateChunks = Math.ceil(updateRows / updateSize);
  const totalChunks = createChunks + updateChunks;
  const totalRows = createRows + updateRows;
  // Direct client transaction reads only (excludes Rules-dependent reads, retries, Scanner listeners, and reconcile reads).
  const readsPerRow = checkGlobalStudentActive ? 3 : 2;
  const estimatedClientReads = totalChunks * 3 + totalRows * readsPerRow;
  // Create writes 1 doc (submission); Update writes 2 docs (submission + history).
  const estimatedSourceWrites = createRows + updateRows * 2;
  const estimatedPortalWritesUpperBound = totalRows;
  // Worst case from lib/student-auto-sync.ts: new projection may scan up to 449 works + ~15 lookup docs.
  const estimatedPortalReadsWorstCase =
    totalRows * (PORTAL_PROJECTION_READ_CAP + PORTAL_LOOKUP_OVERHEAD_READS);
  return {
    createRows,
    updateRows,
    skippedUnchangedRows,
    totalChunks,
    estimatedClientReads,
    estimatedSourceWrites,
    estimatedPortalWritesUpperBound,
    estimatedPortalReadsWorstCase,
    portalLookupOverheadReads: PORTAL_LOOKUP_OVERHEAD_READS,
    freeDailyReadLimit: FREE_DAILY_READ_LIMIT,
    freeDailyWriteLimit: FREE_DAILY_WRITE_LIMIT,
    portalReadWarning: estimatedPortalReadsWorstCase >= FREE_DAILY_READ_LIMIT * 0.5,
  };
}

export function planRulesFirstChunks(input: RulesFirstImportInput): {
  chunks: ImportChunk[];
  skippedUnchangedRows: number;
  quota: ImportQuotaEstimate;
} {
  const { createSize, updateSize } = validateRulesFirstInput(input);
  const creates: ChunkImportRow[] = [];
  const updates: ChunkImportRow[] = [];
  let skippedUnchangedRows = 0;

  for (const row of input.rows) {
    if (row.expected === null) {
      creates.push(row);
    } else if (isUnchangedUpdateRow(row)) {
      skippedUnchangedRows++;
    } else {
      updates.push(row);
    }
  }

  const chunks: ImportChunk[] = [];
  for (let i = 0; i < creates.length; i += createSize) {
    chunks.push({ index: chunks.length, kind: 'create', rows: creates.slice(i, i + createSize) });
  }
  for (let i = 0; i < updates.length; i += updateSize) {
    chunks.push({ index: chunks.length, kind: 'update', rows: updates.slice(i, i + updateSize) });
  }
  const quota = estimateImportQuota({
    createRows: creates.length,
    updateRows: updates.length,
    skippedUnchangedRows,
    createChunkSize: createSize,
    updateChunkSize: updateSize,
    checkGlobalStudentActive: input.checkGlobalStudentActive === true,
  });
  return { chunks, skippedUnchangedRows, quota };
}

export function summarizeExecutionRows(rows: RowExecutionRecord[]): ImportExecutionSummary {
  const summary: ImportExecutionSummary = {
    total: rows.length,
    committed: 0,
    reviewRequired: 0,
    reviewedAccepted: 0,
    conflict: 0,
    unknown: 0,
    failed: 0,
    notStarted: 0,
  };
  for (const row of rows) {
    if (row.status === 'committed') summary.committed++;
    else if (row.status === 'review-required') summary.reviewRequired++;
    else if (row.status === 'reviewed-accepted') summary.reviewedAccepted++;
    else if (row.status === 'conflict') summary.conflict++;
    else if (row.status === 'unknown') summary.unknown++;
    else if (row.status === 'failed') summary.failed++;
    else summary.notStarted++;
  }
  return summary;
}

export function hasUnresolvedOperation(rows: RowExecutionRecord[]): boolean {
  return rows.some(
    (row) =>
      row.status === 'unknown' ||
      row.status === 'conflict' ||
      row.status === 'review-required' ||
      row.status === 'not-started' ||
      row.status === 'failed',
  );
}

export function deriveRunStatus(
  rows: RowExecutionRecord[],
  hadChunkFailure = false,
): ImportRunStatus {
  const summary = summarizeExecutionRows(rows);
  if (hadChunkFailure || hasUnresolvedOperation(rows)) {
    return summary.committed > 0 || summary.reviewedAccepted > 0 ? 'partial-failure' : 'failed';
  }
  return summary.reviewedAccepted > 0 ? 'completed-with-review' : 'completed';
}

export function extractResumableRows(rows: RowExecutionRecord[]): ChunkImportRow[] {
  return rows
    .filter((row) => row.status === 'not-started')
    .map((row) => ({ id: row.id, score: row.score, expected: row.expected }));
}

function isPortalSyncEligibleRow(row: RowExecutionRecord): boolean {
  if (row.status === 'committed') return true;
  // RFI-03: reviewed-accepted rows with an existing live submission must also be syncable
  // so scores created before a lost response are never silently dropped from Student Portal.
  if (row.status === 'reviewed-accepted' && row.observed?.exists !== false) return true;
  return false;
}

export function deriveOverallPortalStatus(
  rows: RowExecutionRecord[],
  portalStatuses: Record<string, PortalStudentStatus>,
  portalEnabled: boolean,
): PortalSyncStatus {
  if (!portalEnabled) return 'disabled';
  const eligibleIds = rows.filter(isPortalSyncEligibleRow).map((r) => r.id);
  if (eligibleIds.length === 0) return 'acknowledged';
  if (eligibleIds.some((id) => portalStatuses[id] === 'failed')) return 'failed';
  if (eligibleIds.some((id) => portalStatuses[id] !== 'acknowledged')) return 'pending';
  return 'acknowledged';
}

export function initPortalStatuses(
  rows: RowExecutionRecord[],
  portalEnabled: boolean,
): Record<string, PortalStudentStatus> {
  const statuses: Record<string, PortalStudentStatus> = {};
  for (const row of rows) {
    if (row.status === 'committed') {
      statuses[row.id] = portalEnabled ? 'pending' : 'disabled';
    } else if (row.status === 'reviewed-accepted' && row.observed?.exists !== false) {
      statuses[row.id] = portalEnabled ? 'review-sync-pending' : 'disabled';
    }
  }
  return statuses;
}

export function syncPortalStatusesAfterReconcile(
  current: Record<string, PortalStudentStatus>,
  rows: RowExecutionRecord[],
  portalEnabled: boolean,
): Record<string, PortalStudentStatus> {
  const next: Record<string, PortalStudentStatus> = { ...current };
  for (const row of rows) {
    if (!isPortalSyncEligibleRow(row)) continue;
    if (!portalEnabled) {
      next[row.id] = 'disabled';
    } else if (next[row.id] !== 'acknowledged') {
      if (next[row.id] === 'failed') {
        next[row.id] = 'failed';
      } else {
        next[row.id] = row.status === 'reviewed-accepted' ? 'review-sync-pending' : 'pending';
      }
    }
  }
  return next;
}

export function pendingPortalSyncBuckets(
  rows: RowExecutionRecord[],
  portalStatuses: Record<string, PortalStudentStatus>,
  portalEnabled: boolean,
): {
  committedPendingIds: string[];
  reviewedSyncPendingIds: string[];
  allPendingIds: string[];
} {
  if (!portalEnabled) {
    return { committedPendingIds: [], reviewedSyncPendingIds: [], allPendingIds: [] };
  }
  const committedPendingIds: string[] = [];
  const reviewedSyncPendingIds: string[] = [];
  for (const row of rows) {
    if (!isPortalSyncEligibleRow(row)) continue;
    if (portalStatuses[row.id] === 'acknowledged') continue;
    if (row.status === 'reviewed-accepted') reviewedSyncPendingIds.push(row.id);
    else committedPendingIds.push(row.id);
  }
  return {
    committedPendingIds,
    reviewedSyncPendingIds,
    allPendingIds: [...committedPendingIds, ...reviewedSyncPendingIds],
  };
}

export function pendingPortalStudentIds(
  rows: RowExecutionRecord[],
  portalStatuses: Record<string, PortalStudentStatus>,
  portalEnabled: boolean,
): string[] {
  return pendingPortalSyncBuckets(rows, portalStatuses, portalEnabled).allPendingIds;
}

export function applyPortalSyncResult(
  current: Record<string, PortalStudentStatus>,
  syncResult: PortalSyncResult,
): Record<string, PortalStudentStatus> {
  if (syncResult.status === 'disabled') return { ...current };
  const next: Record<string, PortalStudentStatus> = { ...current };
  for (const id of syncResult.acknowledgedIds) next[id] = 'acknowledged';
  for (const id of syncResult.failedIds) next[id] = 'failed';
  return next;
}

export function mergeResumeResults(
  previous: ImportRunResult,
  resumed: ImportRunResult,
  portalEnabled: boolean,
): ImportRunResult {
  if (previous.operationId !== resumed.operationId) {
    throw Error('resume operationId mismatch');
  }
  const resumedById = new Map(resumed.rows.map((r) => [r.id, r]));
  const mergedRows = previous.rows.map((row) => {
    const updated = resumedById.get(row.id);
    if (!updated) return row;
    return {
      ...updated,
      chunkIndex: row.chunkIndex,
    };
  });
  const summary = summarizeExecutionRows(mergedRows);
  const portalStatuses = syncPortalStatusesAfterReconcile(
    previous.portalStatuses,
    mergedRows,
    portalEnabled,
  );
  const observedClientReads =
    previous.telemetry.observedClientReads + resumed.telemetry.observedClientReads;

  return {
    operationId: previous.operationId,
    status: deriveRunStatus(mergedRows, resumed.telemetry.chunksFailed > 0),
    stoppedAtChunk: resumed.stoppedAtChunk,
    stopReason: resumed.stopReason,
    skippedUnchangedRows: previous.skippedUnchangedRows + resumed.skippedUnchangedRows,
    rows: mergedRows,
    summary,
    telemetry: {
      chunksCommitted: previous.telemetry.chunksCommitted + resumed.telemetry.chunksCommitted,
      chunksFailed: previous.telemetry.chunksFailed + resumed.telemetry.chunksFailed,
      chunksNotStarted: resumed.telemetry.chunksNotStarted,
      observedClientReads,
      clientReads: observedClientReads,
      sourceWrites: previous.telemetry.sourceWrites + resumed.telemetry.sourceWrites,
    },
    portalStatuses,
    portalStatus: deriveOverallPortalStatus(mergedRows, portalStatuses, portalEnabled),
  };
}

export function acknowledgeReviewRow(
  result: ImportRunResult,
  studentId: string,
  portalEnabled: boolean,
): ImportRunResult {
  const rows = result.rows.map((row): RowExecutionRecord => {
    if (row.id !== studentId || row.status !== 'review-required') return row;
    const evidenceAnomaly =
      row.evidenceAnomaly === true || row.reason === 'history-evidence-mismatch';
    return {
      ...row,
      status: 'reviewed-accepted',
      reason: evidenceAnomaly
        ? 'accepted-live-value-with-evidence-anomaly'
        : 'accepted-live-value-by-user',
      evidenceAnomaly,
    };
  });
  const summary = summarizeExecutionRows(rows);
  const portalStatuses = syncPortalStatusesAfterReconcile(
    result.portalStatuses,
    rows,
    portalEnabled,
  );
  return {
    ...result,
    status: deriveRunStatus(rows, false),
    rows,
    summary,
    portalStatuses,
    portalStatus: deriveOverallPortalStatus(rows, portalStatuses, portalEnabled),
  };
}

export function historyEvidenceMatches(
  row: Pick<RowExecutionRecord, 'score' | 'expected'>,
  actor: string,
  history?: HistoryEvidence,
): boolean {
  if (!row.expected || !history || history.exists !== true) return false;
  return (
    history.actor === actor &&
    history.beforeScore === row.expected.score &&
    history.beforeSubmitted === row.expected.submitted &&
    history.afterScore === row.score &&
    history.afterSubmitted === true
  );
}

export function classifyReconciledRow(
  row: Pick<RowExecutionRecord, 'id' | 'kind' | 'score' | 'expected'>,
  operationId: string,
  actor: string,
  observed: ObservedSubmission,
): {
  status: RowExecutionStatus;
  reason?: string;
  evidenceAnomaly?: boolean;
  observed: ObservedSubmission;
} {
  const currentScoreMatches =
    observed.exists === true && observed.submitted === true && observed.score === row.score;

  if (row.expected === null) {
    if (!observed.exists) {
      return {
        status: 'not-started',
        observed: { ...observed, committedPreviously: false, currentScoreMatches: false },
      };
    }
    // V1 Rules do not allow an auditId on initial create, so an existing record after
    // a lost response cannot be distinguished from a concurrent manual edit on another device.
    return {
      status: 'review-required',
      reason: 'create-outcome-ambiguous-no-audit-id',
      observed: { ...observed, committedPreviously: undefined, currentScoreMatches },
    };
  }

  const expectedAuditId = auditIdForOperation(operationId);
  if (historyEvidenceMatches(row, actor, observed.history)) {
    return {
      status: 'committed',
      observed: { ...observed, committedPreviously: true, currentScoreMatches },
    };
  }

  // If the history doc exists or the submission references our auditId, but evidence does not
  // match all 5 fields (actor, beforeScore, beforeSubmitted, afterScore, afterSubmitted), fail closed to REVIEW_REQUIRED.
  if (observed.history?.exists === true || observed.auditId === expectedAuditId) {
    return {
      status: 'review-required',
      reason: 'history-evidence-mismatch',
      evidenceAnomaly: true,
      observed: { ...observed, committedPreviously: false, currentScoreMatches },
    };
  }

  if (!observed.exists) {
    return {
      status: 'conflict',
      reason: 'existing-record-missing',
      observed: { ...observed, committedPreviously: false, currentScoreMatches: false },
    };
  }

  if (
    typeof observed.submitted === 'boolean' &&
    observed.updatedAt &&
    sameExpectedSubmission(row.expected, {
      submitted: observed.submitted,
      score: observed.score ?? null,
      auditId: observed.auditId ?? null,
      updatedAt: observed.updatedAt,
    })
  ) {
    return {
      status: 'not-started',
      observed: { ...observed, committedPreviously: false, currentScoreMatches },
    };
  }

  return {
    status: 'conflict',
    reason: 'stale-revision-changed-elsewhere',
    observed: { ...observed, committedPreviously: false, currentScoreMatches },
  };
}

const DETERMINISTIC_CONFLICT_MESSAGES = new Set([
  'stale scope',
  'stale record',
  'inactive roster',
  'global student inactive',
  'invalid existing record',
]);

const DETERMINISTIC_FAILURE_MESSAGES = new Set(['forbidden actor']);

function classifyChunkError(error: unknown): {
  rowStatus: 'conflict' | 'failed' | 'unknown';
  reason: string;
} {
  const message = error instanceof Error ? error.message : '';
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  if (DETERMINISTIC_CONFLICT_MESSAGES.has(message)) {
    return { rowStatus: 'conflict', reason: message };
  }
  if (DETERMINISTIC_FAILURE_MESSAGES.has(message) || code === 'permission-denied') {
    return { rowStatus: 'failed', reason: message || 'permission-denied' };
  }
  return { rowStatus: 'unknown', reason: message || code || 'uncertain-network-outcome' };
}

export async function runRulesFirstImport(
  db: Firestore,
  input: RulesFirstImportInput,
  options: RunRulesFirstImportOptions = {},
): Promise<ImportRunResult> {
  const { chunks, skippedUnchangedRows } = planRulesFirstChunks(input);
  const checkGlobal = input.checkGlobalStudentActive === true;
  const portalEnabled = options.portalEnabled === true;
  const auditId = auditIdForOperation(input.operationId);

  const records: RowExecutionRecord[] = [];
  for (const chunk of chunks) {
    for (const row of chunk.rows) {
      records.push({
        id: row.id,
        kind: chunk.kind,
        score: row.score,
        expected: row.expected,
        status: 'not-started',
        chunkIndex: chunk.index,
      });
    }
  }
  const byId = new Map(records.map((r) => [r.id, r]));

  const courseRef = doc(db, 'teachingAssignments', input.courseId);
  const workRef = doc(courseRef, 'work', input.workId);
  const profileRef = doc(db, 'profiles', input.actor);

  let chunksCommitted = 0;
  let chunksFailed = 0;
  let observedClientReads = 0;
  let sourceWrites = 0;
  let stoppedAtChunk: number | null = null;
  let stopReason: string | undefined;

  for (const chunk of chunks) {
    options.onProgress?.({
      chunkIndex: chunk.index,
      totalChunks: chunks.length,
      kind: chunk.kind,
      committedRows: summarizeExecutionRows(records).committed,
      totalRows: records.length,
    });

    let chunkReads = 0;
    const countRead = <T,>(promise: Promise<T>): Promise<T> =>
      promise.then((value) => {
        chunkReads++;
        return value;
      });

    try {
      if (options.beforeChunk) await options.beforeChunk(chunk);

      const chunkWrites = chunk.kind === 'create' ? chunk.rows.length : chunk.rows.length * 2;

      await runTransaction(db, async (tx) => {
        // RFI-08: count each resolved tx.get individually so partial Promise.all failures are observed.
        const [courseSnap, workSnap, profileSnap] = await Promise.all([
          countRead(tx.get(courseRef)),
          countRead(tx.get(workRef)),
          countRead(tx.get(profileRef)),
        ]);

        const course = courseSnap.data();
        const work = workSnap.data();
        const profile = profileSnap.data();

        if (
          profile?.active !== true ||
          !(
            profile.role === 'admin' ||
            profile.role === 'super_admin' ||
            (profile.role === 'teacher' && course?.teacherUid === input.actor)
          )
        ) {
          throw Error('forbidden actor');
        }
        if (
          course?.active !== true ||
          course.roomId !== input.roomId ||
          course.subjectId !== input.subjectId ||
          course.termId !== input.termId ||
          work?.active !== true ||
          work.importPending === true ||
          work.maxScore !== input.maxScore
        ) {
          throw Error('stale scope');
        }

        const liveRows = await Promise.all(
          chunk.rows.map(async (row) => {
            const rosterRef = doc(courseRef, 'roster', row.id);
            const subRef = doc(workRef, 'submissions', row.id);
            const studentRef = checkGlobal ? doc(db, 'students', row.id) : null;
            const [rosterSnap, subSnap, studentSnap] = await Promise.all([
              countRead(tx.get(rosterRef)),
              countRead(tx.get(subRef)),
              studentRef ? countRead(tx.get(studentRef)) : Promise.resolve(null),
            ]);
            return { row, subRef, rosterSnap, subSnap, studentSnap };
          }),
        );

        // Complete all reads and validation before issuing any write.
        for (const item of liveRows) {
          const roster = item.rosterSnap.data();
          if (roster?.active !== true || roster.studentId !== item.row.id) {
            throw Error('inactive roster');
          }
          if (checkGlobal) {
            const student = item.studentSnap?.data();
            if (!item.studentSnap?.exists() || student?.active !== true) {
              throw Error('global student inactive');
            }
          }
          const priorData = item.subSnap.data();
          if (item.row.expected === null) {
            if (item.subSnap.exists()) throw Error('stale record');
          } else {
            if (
              !priorData ||
              priorData.studentId !== item.row.id ||
              !sameExpectedSubmission(parseLiveSubmission(priorData), item.row.expected)
            ) {
              throw Error('stale record');
            }
          }
        }

        for (const item of liveRows) {
          const nextBase = {
            studentId: item.row.id,
            submitted: true,
            score: item.row.score,
            updatedBy: input.actor,
            updatedAt: serverTimestamp(),
          };
          if (item.row.expected !== null) {
            const priorData = item.subSnap.data()!;
            const historyRef = doc(item.subRef, 'history', auditId);
            tx.set(historyRef, {
              beforeScore: priorData.score,
              beforeSubmitted: priorData.submitted,
              afterScore: item.row.score,
              afterSubmitted: true,
              actor: input.actor,
              at: serverTimestamp(),
            });
            tx.set(item.subRef, {
              ...nextBase,
              auditId,
              ...(priorData.legacy !== undefined ? { legacy: priorData.legacy } : {}),
            });
          } else {
            tx.set(item.subRef, nextBase);
          }
        }
      });

      sourceWrites += chunkWrites;

      if (options.afterChunkCommit) await options.afterChunkCommit(chunk);

      chunksCommitted++;
      for (const row of chunk.rows) {
        byId.get(row.id)!.status = 'committed';
      }
    } catch (error) {
      chunksFailed++;
      stoppedAtChunk = chunk.index;
      const classified = classifyChunkError(error);
      stopReason = classified.reason;
      for (const row of chunk.rows) {
        const rec = byId.get(row.id)!;
        rec.status = classified.rowStatus;
        rec.reason = classified.reason;
      }
      // Stop immediately on partial failure; remaining chunks stay 'not-started'.
      break;
    } finally {
      observedClientReads += chunkReads;
    }
  }

  const summary = summarizeExecutionRows(records);
  const chunksNotStarted = chunks.length - chunksCommitted - chunksFailed;
  const portalStatuses = initPortalStatuses(records, portalEnabled);
  const portalStatus = deriveOverallPortalStatus(records, portalStatuses, portalEnabled);

  return {
    operationId: input.operationId,
    status: deriveRunStatus(records, chunksFailed > 0),
    stoppedAtChunk,
    stopReason,
    skippedUnchangedRows,
    rows: records,
    summary,
    telemetry: {
      chunksCommitted,
      chunksFailed,
      chunksNotStarted,
      observedClientReads,
      clientReads: observedClientReads,
      sourceWrites,
    },
    portalStatus,
    portalStatuses,
  };
}

// Fail closed: recovery reads must come directly from the server with no cache or pending writes.
async function readFreshServerDoc(ref: ReturnType<typeof doc>) {
  const snap = await getDocFromServer(ref);
  if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
    throw Error('reconcile-read-not-fresh');
  }
  return snap;
}

export async function reconcileRulesFirstImport(
  db: Firestore,
  scope: Pick<RulesFirstImportScope, 'actor' | 'courseId' | 'workId'>,
  operationId: string,
  rows: RowExecutionRecord[],
  options: ReconcileRulesFirstOptions = {},
): Promise<{
  rows: RowExecutionRecord[];
  summary: ImportExecutionSummary;
  resumableRows: ChunkImportRow[];
  reconcileReads: number;
}> {
  if (
    !isSafeId(scope.actor) ||
    !isSafeId(scope.courseId) ||
    !isSafeId(scope.workId) ||
    !isSafeId(operationId)
  ) {
    throw Error('invalid reconcile arguments');
  }
  const auditId = auditIdForOperation(operationId);
  const workRef = doc(db, 'teachingAssignments', scope.courseId, 'work', scope.workId);
  const concurrency = Math.max(
    1,
    Math.min(20, Math.floor(options.concurrency ?? DEFAULT_RECONCILE_CONCURRENCY)),
  );
  let reconcileReads = 0;

  const updated: RowExecutionRecord[] = new Array(rows.length);

  for (let i = 0; i < rows.length; i += concurrency) {
    const slice = rows.slice(i, i + concurrency);
    const settled = await Promise.all(
      slice.map(async (row): Promise<RowExecutionRecord> => {
        if (row.status === 'committed' || row.status === 'reviewed-accepted') return row;
        try {
          if (options.beforeRowRead) await options.beforeRowRead(row.id);

          const subRef = doc(workRef, 'submissions', row.id);
          const subSnap = await readFreshServerDoc(subRef);
          reconcileReads++;

          let history: HistoryEvidence | undefined;
          if (row.expected !== null && subSnap.exists()) {
            const histSnap = await readFreshServerDoc(doc(subRef, 'history', auditId));
            reconcileReads++;
            if (histSnap.exists()) {
              const hd = histSnap.data();
              history = {
                exists: true,
                actor: typeof hd?.actor === 'string' ? hd.actor : null,
                beforeScore:
                  hd?.beforeScore === null || typeof hd?.beforeScore === 'number'
                    ? (hd.beforeScore as number | null)
                    : undefined,
                beforeSubmitted:
                  typeof hd?.beforeSubmitted === 'boolean' ? hd.beforeSubmitted : undefined,
                afterScore:
                  hd?.afterScore === null || typeof hd?.afterScore === 'number'
                    ? (hd.afterScore as number | null)
                    : undefined,
                afterSubmitted:
                  typeof hd?.afterSubmitted === 'boolean' ? hd.afterSubmitted : undefined,
              };
            } else {
              history = { exists: false };
            }
          }

          const data = subSnap.data();
          const observed: ObservedSubmission = subSnap.exists()
            ? {
                exists: true,
                submitted: typeof data?.submitted === 'boolean' ? data.submitted : undefined,
                score:
                  data?.score === null || typeof data?.score === 'number'
                    ? (data.score as number | null)
                    : undefined,
                auditId: typeof data?.auditId === 'string' ? data.auditId : null,
                updatedBy: typeof data?.updatedBy === 'string' ? data.updatedBy : null,
                updatedAt: parseRevisionTimestamp(data?.updatedAt),
                history,
              }
            : { exists: false, history: { exists: false } };

          const classified = classifyReconciledRow(row, operationId, scope.actor, observed);
          return {
            ...row,
            status: classified.status,
            reason: classified.reason,
            evidenceAnomaly: classified.evidenceAnomaly ?? row.evidenceAnomaly,
            observed: classified.observed,
          };
        } catch {
          // Fail closed: keep row as unknown if a fresh server read fails; never guess not-started.
          return {
            ...row,
            status: 'unknown',
            reason: 'reconcile-read-unavailable',
          };
        }
      }),
    );
    for (let j = 0; j < settled.length; j++) {
      updated[i + j] = settled[j];
    }
  }

  return {
    rows: updated,
    summary: summarizeExecutionRows(updated),
    resumableRows: extractResumableRows(updated),
    reconcileReads,
  };
}

export async function syncRulesFirstPortal({
  actor,
  courseId,
  workId,
  studentIds,
  portalEnabled,
  syncFn,
  batchSize = 12,
}: {
  actor: string;
  courseId: string;
  workId: string;
  studentIds: string[];
  portalEnabled: boolean;
  syncFn: (actor: string, courseId: string, workId: string, studentId?: string) => Promise<boolean>;
  batchSize?: number;
}): Promise<PortalSyncResult> {
  if (!portalEnabled) {
    return { status: 'disabled', attemptedIds: [], acknowledgedIds: [], failedIds: [] };
  }
  const uniqueIds = [...new Set(studentIds)].filter(isSafeId);
  if (uniqueIds.length === 0) {
    return { status: 'acknowledged', attemptedIds: [], acknowledgedIds: [], failedIds: [] };
  }
  const acknowledgedIds: string[] = [];
  const failedIds: string[] = [];
  const step = Math.max(1, Math.min(12, Math.floor(batchSize)));
  for (let i = 0; i < uniqueIds.length; i += step) {
    const batch = uniqueIds.slice(i, i + step);
    const settled = await Promise.allSettled(
      batch.map(async (studentId) => ({
        studentId,
        ok: await syncFn(actor, courseId, workId, studentId),
      })),
    );
    for (let j = 0; j < settled.length; j++) {
      const outcome = settled[j];
      if (outcome.status === 'rejected' || !outcome.value.ok) {
        failedIds.push(batch[j]);
      } else {
        acknowledgedIds.push(batch[j]);
      }
    }
  }
  return {
    status: failedIds.length === 0 ? 'acknowledged' : 'failed',
    attemptedIds: uniqueIds,
    acknowledgedIds,
    failedIds,
  };
}
