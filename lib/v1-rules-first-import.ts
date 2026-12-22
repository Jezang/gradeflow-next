// GradeFlow V1.1 Rules-first sequential chunked score import (SYNTHETIC_ONLY / RELEASE_HOLD).
// Uses standard Firebase Web SDK under unmodified firestore.rules — no Admin SDK, WIF/OIDC, or new Server API.
import {
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';

export const DEFAULT_CREATE_CHUNK_SIZE = 8;
export const MAX_CREATE_CHUNK_SIZE = 10;
export const DEFAULT_UPDATE_CHUNK_SIZE = 3;
export const MAX_UPDATE_CHUNK_SIZE = 4;
export const MAX_IMPORT_ROWS = 500;
export const IMPORT_AUDIT_PREFIX = 'import_';
export const PORTAL_PROJECTION_READ_CAP = 449;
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
  | 'conflict'
  | 'failed'
  | 'unknown';

export type ObservedSubmission = {
  exists: boolean;
  submitted?: boolean;
  score?: number | null;
  auditId?: string | null;
  updatedBy?: string | null;
  updatedAt?: RevisionTimestamp | null;
  historyForOperationExists?: boolean;
};

export type RowExecutionRecord = {
  id: string;
  kind: 'create' | 'update';
  score: number;
  expected: ExpectedSubmission | null;
  status: RowExecutionStatus;
  chunkIndex: number;
  reason?: string;
  observed?: ObservedSubmission;
};

export type ImportQuotaEstimate = {
  createRows: number;
  updateRows: number;
  totalChunks: number;
  estimatedClientReads: number;
  estimatedSourceWrites: number;
  estimatedPortalWritesUpperBound: number;
  estimatedPortalReadsWorstCase: number;
  freeDailyReadLimit: typeof FREE_DAILY_READ_LIMIT;
  freeDailyWriteLimit: typeof FREE_DAILY_WRITE_LIMIT;
  portalReadWarning: boolean;
};

export type PortalSyncStatus = 'disabled' | 'pending' | 'synced' | 'failed';

export type ImportExecutionSummary = {
  total: number;
  committed: number;
  reviewRequired: number;
  conflict: number;
  unknown: number;
  failed: number;
  notStarted: number;
};

export type ImportRunResult = {
  operationId: string;
  status: 'completed' | 'partial-failure' | 'failed';
  stoppedAtChunk: number | null;
  stopReason?: string;
  rows: RowExecutionRecord[];
  summary: ImportExecutionSummary;
  telemetry: {
    chunksCommitted: number;
    chunksFailed: number;
    chunksNotStarted: number;
    clientReads: number;
    sourceWrites: number;
  };
  portalStatus: PortalSyncStatus;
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

export type PortalSyncResult = {
  status: 'disabled' | 'synced' | 'failed';
  attempted: number;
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
      if (!input.allowUpdates) throw Error('updates require explicit confirmation');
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
  createChunkSize = DEFAULT_CREATE_CHUNK_SIZE,
  updateChunkSize = DEFAULT_UPDATE_CHUNK_SIZE,
  checkGlobalStudentActive = false,
}: {
  createRows: number;
  updateRows: number;
  createChunkSize?: number;
  updateChunkSize?: number;
  checkGlobalStudentActive?: boolean;
}): ImportQuotaEstimate {
  const { createSize, updateSize } = validateChunkSizes(createChunkSize, updateChunkSize);
  const createChunks = Math.ceil(createRows / createSize);
  const updateChunks = Math.ceil(updateRows / updateSize);
  const totalChunks = createChunks + updateChunks;
  const totalRows = createRows + updateRows;
  // Per chunk: course + work + profile (3 reads); per row: roster + submission (+ student if admin check)
  const readsPerRow = checkGlobalStudentActive ? 3 : 2;
  const estimatedClientReads = totalChunks * 3 + totalRows * readsPerRow;
  // Create writes 1 doc (submission); Update writes 2 docs (submission + history)
  const estimatedSourceWrites = createRows + updateRows * 2;
  const estimatedPortalWritesUpperBound = totalRows;
  // Worst case from lib/student-auto-sync.ts: creating a new projection reads up to 449 existing works + ~10 lookup docs
  const estimatedPortalReadsWorstCase = totalRows * (PORTAL_PROJECTION_READ_CAP + 10);
  return {
    createRows,
    updateRows,
    totalChunks,
    estimatedClientReads,
    estimatedSourceWrites,
    estimatedPortalWritesUpperBound,
    estimatedPortalReadsWorstCase,
    freeDailyReadLimit: FREE_DAILY_READ_LIMIT,
    freeDailyWriteLimit: FREE_DAILY_WRITE_LIMIT,
    portalReadWarning: estimatedPortalReadsWorstCase >= FREE_DAILY_READ_LIMIT * 0.5,
  };
}

export function planRulesFirstChunks(input: RulesFirstImportInput): {
  chunks: ImportChunk[];
  quota: ImportQuotaEstimate;
} {
  const { createSize, updateSize } = validateRulesFirstInput(input);
  const creates = input.rows.filter((r) => r.expected === null);
  const updates = input.rows.filter((r) => r.expected !== null);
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
    createChunkSize: createSize,
    updateChunkSize: updateSize,
    checkGlobalStudentActive: input.checkGlobalStudentActive === true,
  });
  return { chunks, quota };
}

export function summarizeExecutionRows(rows: RowExecutionRecord[]): ImportExecutionSummary {
  const summary: ImportExecutionSummary = {
    total: rows.length,
    committed: 0,
    reviewRequired: 0,
    conflict: 0,
    unknown: 0,
    failed: 0,
    notStarted: 0,
  };
  for (const row of rows) {
    if (row.status === 'committed') summary.committed++;
    else if (row.status === 'review-required') summary.reviewRequired++;
    else if (row.status === 'conflict') summary.conflict++;
    else if (row.status === 'unknown') summary.unknown++;
    else if (row.status === 'failed') summary.failed++;
    else summary.notStarted++;
  }
  return summary;
}

export function extractResumableRows(rows: RowExecutionRecord[]): ChunkImportRow[] {
  return rows
    .filter((row) => row.status === 'not-started')
    .map((row) => ({ id: row.id, score: row.score, expected: row.expected }));
}

export function classifyReconciledRow(
  row: Pick<RowExecutionRecord, 'id' | 'kind' | 'score' | 'expected'>,
  operationId: string,
  observed: ObservedSubmission,
): { status: RowExecutionStatus; reason?: string } {
  if (row.expected === null) {
    if (!observed.exists) {
      return { status: 'not-started' };
    }
    // V1 Rules do not allow an auditId on initial create, so an existing record after
    // a lost response cannot be distinguished from a concurrent manual edit on another device.
    return {
      status: 'review-required',
      reason: 'create-outcome-ambiguous-no-audit-id',
    };
  }
  if (observed.historyForOperationExists === true) {
    return { status: 'committed' };
  }
  if (!observed.exists) {
    return { status: 'conflict', reason: 'existing-record-missing' };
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
    return { status: 'not-started' };
  }
  if (observed.auditId === auditIdForOperation(operationId)) {
    return { status: 'committed' };
  }
  return { status: 'conflict', reason: 'stale-revision-changed-elsewhere' };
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
  const { chunks } = planRulesFirstChunks(input);
  const checkGlobal = input.checkGlobalStudentActive === true;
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
  let clientReads = 0;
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

    try {
      if (options.beforeChunk) await options.beforeChunk(chunk);

      let chunkReads = 0;
      const chunkWrites = chunk.kind === 'create' ? chunk.rows.length : chunk.rows.length * 2;

      await runTransaction(db, async (tx) => {
        const [courseSnap, workSnap, profileSnap] = await Promise.all([
          tx.get(courseRef),
          tx.get(workRef),
          tx.get(profileRef),
        ]);
        chunkReads += 3;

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
              tx.get(rosterRef),
              tx.get(subRef),
              studentRef ? tx.get(studentRef) : Promise.resolve(null),
            ]);
            chunkReads += studentRef ? 3 : 2;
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

      clientReads += chunkReads;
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
    }
  }

  const summary = summarizeExecutionRows(records);
  const chunksNotStarted = chunks.length - chunksCommitted - chunksFailed;
  const status: ImportRunResult['status'] =
    chunksFailed === 0 ? 'completed' : summary.committed > 0 ? 'partial-failure' : 'failed';
  const portalStatus: PortalSyncStatus =
    options.portalEnabled !== true ? 'disabled' : summary.committed > 0 ? 'pending' : 'synced';

  return {
    operationId: input.operationId,
    status,
    stoppedAtChunk,
    stopReason,
    rows: records,
    summary,
    telemetry: {
      chunksCommitted,
      chunksFailed,
      chunksNotStarted,
      clientReads,
      sourceWrites,
    },
    portalStatus,
  };
}

async function readFreshDoc(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'unimplemented') return getDoc(ref);
    throw error;
  }
}

export async function reconcileRulesFirstImport(
  db: Firestore,
  scope: Pick<RulesFirstImportScope, 'courseId' | 'workId'>,
  operationId: string,
  rows: RowExecutionRecord[],
): Promise<{
  rows: RowExecutionRecord[];
  summary: ImportExecutionSummary;
  resumableRows: ChunkImportRow[];
  reconcileReads: number;
}> {
  if (!isSafeId(scope.courseId) || !isSafeId(scope.workId) || !isSafeId(operationId)) {
    throw Error('invalid reconcile arguments');
  }
  const auditId = auditIdForOperation(operationId);
  const workRef = doc(db, 'teachingAssignments', scope.courseId, 'work', scope.workId);
  let reconcileReads = 0;

  const updated = await Promise.all(
    rows.map(async (row): Promise<RowExecutionRecord> => {
      if (row.status === 'committed') return row;
      const subRef = doc(workRef, 'submissions', row.id);
      const subSnap = await readFreshDoc(subRef);
      reconcileReads++;

      let historyForOperationExists = false;
      if (row.expected !== null && subSnap.exists()) {
        const histSnap = await readFreshDoc(doc(subRef, 'history', auditId));
        reconcileReads++;
        historyForOperationExists = histSnap.exists();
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
            historyForOperationExists,
          }
        : { exists: false, historyForOperationExists: false };

      const classified = classifyReconciledRow(row, operationId, observed);
      return {
        ...row,
        status: classified.status,
        reason: classified.reason,
        observed,
      };
    }),
  );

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
    return { status: 'disabled', attempted: 0, failedIds: [] };
  }
  const uniqueIds = [...new Set(studentIds)].filter(isSafeId);
  if (uniqueIds.length === 0) {
    return { status: 'synced', attempted: 0, failedIds: [] };
  }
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
      }
    }
  }
  return {
    status: failedIds.length === 0 ? 'synced' : 'failed',
    attempted: uniqueIds.length,
    failedIds,
  };
}
