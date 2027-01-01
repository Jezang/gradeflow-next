'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { firebaseServices } from '../../lib/firebase';
import { syncStudentWork } from '../../lib/student-auto-sync-client';
import {
  MAX_CSV_BYTES,
  mapScoreRows,
  parseScoreCsv,
  previewScoreImport,
  type ParsedScoreFile,
  type RosterRow,
  type SubmissionRow,
} from '../../lib/v1-score-import-preview';
import { parseXlsx } from '../../lib/v1-score-xlsx-browser.mjs';
import {
  acknowledgeReviewRow,
  applyPortalSyncResult,
  deriveOverallPortalStatus,
  deriveRunStatus,
  estimateImportQuota,
  extractResumableRows,
  hasUnresolvedOperation,
  mergeResumeResults,
  pendingPortalSyncBuckets,
  reconcileRulesFirstImport,
  rulesFirstImportEnabled,
  runRulesFirstImport,
  syncPortalStatusesAfterReconcile,
  syncRulesFirstPortal,
  type ChunkImportRow,
  type ImportProgressEvent,
  type ImportRunResult,
  type RevisionTimestamp,
  type RowExecutionRecord,
  type RulesFirstImportScope,
} from '../../lib/v1-rules-first-import';

export type RulesFirstSubmissionSnapshot = SubmissionRow & {
  updatedAt?: RevisionTimestamp;
};

export type FrozenImportOperation = {
  operationId: string;
  scope: RulesFirstImportScope;
  workTitle: string;
  allowUpdates: boolean;
  checkGlobalStudentActive: boolean;
  result: ImportRunResult;
};

export type RulesFirstImportProps = {
  uid: string;
  admin: boolean;
  courseId: string;
  workId: string;
  workActive: boolean;
  roomId: string;
  subjectId: string;
  termId: string;
  title: string;
  targetMax: number;
  ready: boolean;
  roster: RosterRow[];
  submissions: RulesFirstSubmissionSnapshot[];
  activeOp: FrozenImportOperation | null;
  setActiveOp: (op: FrozenImportOperation | null) => void;
  setBusy: (busy: boolean) => void;
};

const ROW_STATUS_LABEL: Record<RowExecutionRecord['status'], string> = {
  committed: 'บันทึกสำเร็จ',
  'review-required': 'ต้องตรวจสอบ (REVIEW_REQUIRED)',
  'reviewed-accepted': 'ตรวจสอบแล้ว (ยอมรับค่าปัจจุบัน)',
  conflict: 'ข้อมูลเปลี่ยน / ขัดแย้ง',
  failed: 'ปฏิเสธสิทธิ์ / ล้มเหลว',
  unknown: 'ไม่ทราบผล (ต้องตรวจสถานะ)',
  'not-started': 'ยังไม่เริ่ม',
};

const PREVIEW_STATUS_LABEL = {
  create: 'สร้างใหม่',
  update: 'แก้คะแนนเดิม',
  skip: 'ข้าม',
  error: 'ข้อผิดพลาด',
} as const;

function makeOperationId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `rfi_${Date.now().toString(36)}_${hex}`;
}

export default function RulesFirstScoreImport(props: RulesFirstImportProps) {
  const enabled = rulesFirstImportEnabled({
    NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED:
      process.env.NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED,
  });
  const portalEnabled = process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';

  const { activeOp, setActiveOp } = props;

  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedScoreFile | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [idCol, setIdCol] = useState(0);
  const [scoreCol, setScoreCol] = useState(1);
  const [sourceMaxRaw, setSourceMaxRaw] = useState(String(props.targetMax || 20));
  const [allowUpdates, setAllowUpdates] = useState(false);
  const [showAllPreview, setShowAllPreview] = useState(false);
  const [showAllActionable, setShowAllActionable] = useState(false);
  const [parseError, setParseError] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const runLock = useRef(false);
  const parseSeqRef = useRef(0);

  // Reset local file preview cleanly when switching course/work while no active operation is locked.
  useEffect(() => {
    if (activeOp) return;
    parseSeqRef.current++;
    setParsed(null);
    setFileName('');
    setParseError('');
    setIsParsing(false);
    setAllowUpdates(false);
    setShowAllPreview(false);
    setSourceMaxRaw(String(props.targetMax || 20));
  }, [props.uid, props.courseId, props.workId, props.targetMax, activeOp]);

  const subById = useMemo(
    () => new Map(props.submissions.map((s) => [s.id, s])),
    [props.submissions],
  );

  const portalBuckets = useMemo(
    () =>
      activeOp
        ? pendingPortalSyncBuckets(
            activeOp.result.rows,
            activeOp.result.portalStatuses,
            portalEnabled,
          )
        : { committedPendingIds: [], reviewedSyncPendingIds: [], allPendingIds: [] },
    [activeOp, portalEnabled],
  );

  const unresolvedOp = activeOp ? hasUnresolvedOperation(activeOp.result.rows) : false;

  // RFI-05: warn before leaving/reloading while importing, unresolved recovery, OR pending Portal sync.
  useEffect(() => {
    if (!running && !unresolvedOp && portalBuckets.allPendingIds.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [running, unresolvedOp, portalBuckets.allPendingIds.length]);

  const sourceMax = Number(sourceMaxRaw);
  const preview = useMemo(() => {
    if (!parsed || !Number.isFinite(sourceMax) || sourceMax <= 0 || !props.workActive) return null;
    try {
      const mapped = mapScoreRows(parsed, idCol, scoreCol);
      return previewScoreImport({
        rows: mapped,
        roster: props.roster,
        submissions: props.submissions,
        targetMax: props.targetMax,
        sourceMax,
        allowUpdates,
      });
    } catch {
      return null;
    }
  }, [
    parsed,
    idCol,
    scoreCol,
    props.roster,
    props.submissions,
    props.targetMax,
    props.workActive,
    sourceMax,
    allowUpdates,
  ]);

  const plannedRows = useMemo<{ rows: ChunkImportRow[]; missingRevision: number }>(() => {
    if (!preview || preview.errors > 0) return { rows: [], missingRevision: 0 };
    const rows: ChunkImportRow[] = [];
    let missingRevision = 0;
    for (const r of preview.rows) {
      if (r.status !== 'create' && r.status !== 'update') continue;
      if (typeof r.score !== 'number') continue;
      if (r.status === 'create') {
        rows.push({ id: r.id, score: r.score, expected: null });
      } else {
        const snap = subById.get(r.id);
        if (!snap?.updatedAt) {
          missingRevision++;
          continue;
        }
        rows.push({
          id: r.id,
          score: r.score,
          expected: {
            submitted: snap.submitted,
            score: snap.score,
            auditId: snap.auditId ?? null,
            updatedAt: snap.updatedAt,
          },
        });
      }
    }
    return { rows, missingRevision };
  }, [preview, subById]);

  const quota = useMemo(() => {
    const createRows = plannedRows.rows.filter((r) => r.expected === null).length;
    const updateRows = plannedRows.rows.length - createRows;
    return estimateImportQuota({
      createRows,
      updateRows,
      checkGlobalStudentActive: props.admin,
    });
  }, [plannedRows.rows, props.admin]);

  if (!enabled) return null;

  // RFI-07: clear stale preview and reset allowUpdates immediately; guard async parse race.
  async function handleFileChange(file: File | undefined) {
    if (activeOp || running) return;
    const seq = ++parseSeqRef.current;
    setParsed(null);
    setFileName('');
    setParseError('');
    setStatusMessage('');
    setAllowUpdates(false);
    setShowAllPreview(false);

    if (!file) {
      setIsParsing(false);
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setIsParsing(false);
      setParseError('ไฟล์ใหญ่เกิน 2 MB (ล้างไฟล์เดิมแล้ว)');
      return;
    }
    setIsParsing(true);
    try {
      const lower = file.name.toLowerCase();
      const next = lower.endsWith('.xlsx')
        ? await parseXlsx(await file.arrayBuffer())
        : parseScoreCsv(await file.text());
      if (parseSeqRef.current !== seq) return;
      setFileName(file.name);
      setParsed(next);
      setIdCol(0);
      setScoreCol(Math.min(1, next.header.length - 1));
    } catch (e) {
      if (parseSeqRef.current !== seq) return;
      setParsed(null);
      setFileName('');
      setParseError(e instanceof Error ? e.message : 'อ่านไฟล์ไม่ได้');
    } finally {
      if (parseSeqRef.current === seq) setIsParsing(false);
    }
  }

  async function runPortalSyncIds(
    op: FrozenImportOperation,
    ids: string[],
  ): Promise<FrozenImportOperation> {
    if (!portalEnabled || ids.length === 0) return op;
    setStatusMessage(`กำลังส่งคำขอซิงก์พอร์ทัลนักเรียน (${ids.length} คน)…`);
    const syncRes = await syncRulesFirstPortal({
      actor: op.scope.actor,
      courseId: op.scope.courseId,
      workId: op.scope.workId,
      studentIds: ids,
      portalEnabled,
      syncFn: syncStudentWork,
    });
    const nextPortalStatuses = applyPortalSyncResult(op.result.portalStatuses, syncRes);
    const nextResult: ImportRunResult = {
      ...op.result,
      portalStatuses: nextPortalStatuses,
      portalStatus: deriveOverallPortalStatus(
        op.result.rows,
        nextPortalStatuses,
        portalEnabled,
      ),
    };
    return { ...op, result: nextResult };
  }

  async function handleStartImport() {
    if (
      runLock.current ||
      running ||
      isParsing ||
      !!parseError ||
      !!activeOp ||
      !props.ready ||
      !props.workActive ||
      plannedRows.rows.length === 0
    ) {
      return;
    }
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setProgress(null);
    setStatusMessage('กำลังทยอยบันทึกคะแนนผ่าน Firestore Rules…');

    const operationId = makeOperationId();
    const frozenScope: RulesFirstImportScope = {
      actor: props.uid,
      courseId: props.courseId,
      workId: props.workId,
      roomId: props.roomId,
      subjectId: props.subjectId,
      termId: props.termId,
      maxScore: props.targetMax,
    };
    const frozenRows: ChunkImportRow[] = plannedRows.rows.map((r) => ({
      ...r,
      expected: r.expected ? { ...r.expected, updatedAt: { ...r.expected.updatedAt } } : null,
    }));

    try {
      const { db } = firebaseServices();
      const result = await runRulesFirstImport(
        db,
        {
          ...frozenScope,
          operationId,
          allowUpdates,
          checkGlobalStudentActive: props.admin,
          rows: frozenRows,
        },
        {
          portalEnabled,
          onProgress: (ev) => setProgress(ev),
        },
      );
      let op: FrozenImportOperation = {
        operationId,
        scope: frozenScope,
        workTitle: props.title,
        allowUpdates,
        checkGlobalStudentActive: props.admin,
        result,
      };
      setActiveOp(op);

      if (portalEnabled && result.summary.committed > 0) {
        const buckets = pendingPortalSyncBuckets(
          op.result.rows,
          op.result.portalStatuses,
          portalEnabled,
        );
        op = await runPortalSyncIds(op, buckets.committedPendingIds);
        setActiveOp(op);
      }

      setStatusMessage(
        op.result.status === 'completed'
          ? `บันทึกคะแนนครบ ${op.result.summary.committed} รายการแล้ว`
          : `หยุดที่ชุด ${String((op.result.stoppedAtChunk ?? 0) + 1)} (${op.result.stopReason ?? 'ข้อผิดพลาด'}) · กรุณากดตรวจสถานะล่าสุดก่อนทำต่อ`,
      );
    } finally {
      setProgress(null);
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  async function handleReconcile() {
    if (!activeOp || runLock.current || running) return;
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setStatusMessage('กำลังอ่านสถานะล่าสุดจากเซิร์ฟเวอร์ (ไม่ใช้แคช)…');
    try {
      const { db } = firebaseServices();
      const reconciled = await reconcileRulesFirstImport(
        db,
        {
          actor: activeOp.scope.actor,
          courseId: activeOp.scope.courseId,
          workId: activeOp.scope.workId,
        },
        activeOp.operationId,
        activeOp.result.rows,
      );
      const nextPortalStatuses = syncPortalStatusesAfterReconcile(
        activeOp.result.portalStatuses,
        reconciled.rows,
        portalEnabled,
      );
      const nextResult: ImportRunResult = {
        ...activeOp.result,
        rows: reconciled.rows,
        summary: reconciled.summary,
        status: deriveRunStatus(reconciled.rows, false),
        portalStatuses: nextPortalStatuses,
        portalStatus: deriveOverallPortalStatus(
          reconciled.rows,
          nextPortalStatuses,
          portalEnabled,
        ),
      };
      setActiveOp({ ...activeOp, result: nextResult });
      setStatusMessage(
        `ตรวจสถานะล่าสุดแล้ว: สำเร็จ ${reconciled.summary.committed} · ต้องตรวจสอบ ${reconciled.summary.reviewRequired} · ขัดแย้ง ${reconciled.summary.conflict} · ไม่ทราบผล ${reconciled.summary.unknown} · ยังไม่เริ่ม ${reconciled.summary.notStarted}`,
      );
    } catch {
      setStatusMessage('อ่านสถานะล่าสุดจากเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่');
    } finally {
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  const scopeChangedDuringOp =
    !!activeOp &&
    (!props.workActive ||
      activeOp.scope.courseId !== props.courseId ||
      activeOp.scope.workId !== props.workId ||
      activeOp.scope.maxScore !== props.targetMax ||
      activeOp.scope.roomId !== props.roomId ||
      activeOp.scope.subjectId !== props.subjectId ||
      activeOp.scope.termId !== props.termId);

  async function handleResume() {
    if (!activeOp || runLock.current || running || !props.ready || scopeChangedDuringOp) return;
    const resumable = extractResumableRows(activeOp.result.rows);
    if (
      resumable.length === 0 ||
      activeOp.result.summary.unknown > 0 ||
      activeOp.result.summary.reviewRequired > 0
    ) {
      return;
    }

    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setProgress(null);
    setStatusMessage(`กำลังส่งต่อเฉพาะ ${resumable.length} คนที่ยังไม่เริ่ม (Operation เดิม)…`);

    try {
      const { db } = firebaseServices();
      const resumed = await runRulesFirstImport(
        db,
        {
          ...activeOp.scope,
          operationId: activeOp.operationId,
          allowUpdates: activeOp.allowUpdates,
          checkGlobalStudentActive: activeOp.checkGlobalStudentActive,
          rows: resumable,
        },
        {
          portalEnabled,
          onProgress: (ev) => setProgress(ev),
        },
      );
      let mergedOp: FrozenImportOperation = {
        ...activeOp,
        result: mergeResumeResults(activeOp.result, resumed, portalEnabled),
      };
      setActiveOp(mergedOp);

      const nextBuckets = pendingPortalSyncBuckets(
        mergedOp.result.rows,
        mergedOp.result.portalStatuses,
        portalEnabled,
      );
      if (portalEnabled && nextBuckets.committedPendingIds.length > 0) {
        mergedOp = await runPortalSyncIds(mergedOp, nextBuckets.committedPendingIds);
        setActiveOp(mergedOp);
      }

      setStatusMessage(
        mergedOp.result.status === 'completed'
          ? `ส่งต่อครบแล้ว · สะสมสำเร็จ ${mergedOp.result.summary.committed}/${mergedOp.result.summary.total} คน`
          : mergedOp.result.status === 'completed-with-review'
            ? `ส่งต่อครบแล้ว (มีแถวที่ตรวจสอบและยอมรับค่าปัจจุบัน ${mergedOp.result.summary.reviewedAccepted} คน)`
            : `หยุดระหว่างส่งต่อ · สะสมสำเร็จ ${mergedOp.result.summary.committed}/${mergedOp.result.summary.total} คน (กดตรวจสถานะล่าสุดก่อนทำต่อ)`,
      );
    } finally {
      setProgress(null);
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  function handleAcknowledgeReview(studentId: string) {
    if (!activeOp || running) return;
    const nextResult = acknowledgeReviewRow(activeOp.result, studentId, portalEnabled);
    setActiveOp({ ...activeOp, result: nextResult });
    setStatusMessage(
      portalEnabled
        ? `รับทราบค่าปัจจุบันของ ${studentId} แล้ว (ไม่เขียนทับ · สามารถกดยืนยันซิงก์ค่าปัจจุบันเข้าพอร์ทัลได้ด้านล่าง)`
        : `รับทราบค่าปัจจุบันของ ${studentId} แล้ว (ไม่มีการเขียนทับคะแนน)`,
    );
  }

  async function handlePortalSync(ids: string[], label: string) {
    if (!activeOp || !portalEnabled || runLock.current || running || ids.length === 0) return;
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    try {
      const updatedOp = await runPortalSyncIds(activeOp, ids);
      setActiveOp(updatedOp);
      const remaining = pendingPortalSyncBuckets(
        updatedOp.result.rows,
        updatedOp.result.portalStatuses,
        portalEnabled,
      );
      setStatusMessage(
        remaining.allPendingIds.length === 0
          ? `${label}: ส่งคำขอซิงก์พอร์ทัลนักเรียนครบแล้ว (Acknowledged)`
          : `${label}: ยังคงค้าง/ไม่สำเร็จ ${remaining.allPendingIds.length} คน (คะแนนในสมุดคะแนนปลอดภัยแล้ว)`,
      );
    } finally {
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  function handleResetOperation() {
    if (!activeOp || running) return;
    if (unresolvedOp || portalBuckets.allPendingIds.length > 0) {
      const ok = window.confirm(
        'ยังมีรายการที่ยังไม่คลี่คลายหรือรอซิงก์พอร์ทัลอยู่ การปิดรอบนี้จะไม่ย้อนคืนคะแนนที่บันทึกไปแล้ว และจะปลดล็อกให้เปลี่ยนงาน/ไฟล์ใหม่ได้ ต้องการปิดรอบนี้จริงหรือไม่?',
      );
      if (!ok) return;
    }
    setActiveOp(null);
    setParsed(null);
    setFileName('');
    setParseError('');
    setAllowUpdates(false);
    setShowAllPreview(false);
    setShowAllActionable(false);
    setStatusMessage('ปิดรอบการนำเข้าแล้ว พร้อมเลือกไฟล์หรือเปลี่ยนงานได้');
  }

  const resumableRows = activeOp ? extractResumableRows(activeOp.result.rows) : [];
  const canResume =
    !!activeOp &&
    !running &&
    props.ready &&
    !scopeChangedDuringOp &&
    activeOp.result.summary.unknown === 0 &&
    activeOp.result.summary.reviewRequired === 0 &&
    resumableRows.length > 0;

  // RFI-02: Separate actionable rows from reviewed-accepted rows so large batches never hide pending reviews.
  const actionableRows = activeOp
    ? activeOp.result.rows.filter(
        (r) => r.status !== 'committed' && r.status !== 'reviewed-accepted',
      )
    : [];
  const reviewedRows = activeOp
    ? activeOp.result.rows.filter((r) => r.status === 'reviewed-accepted')
    : [];
  // RFI-06: Surface committed rows whose live score was subsequently edited from another device.
  const editedAfterCommitRows = activeOp
    ? activeOp.result.rows.filter(
        (r) =>
          r.status === 'committed' &&
          r.observed?.committedPreviously === true &&
          r.observed?.currentScoreMatches === false,
      )
    : [];

  return (
    <details className="panel checking-tools" open={activeOp !== null ? true : undefined}>
      <summary>
        นำเข้าคะแนน CSV / XLSX (Rules-first · ทดลอง)
        {activeOp ? ` · กำลังค้างรอบ ${activeOp.operationId}` : ''}
      </summary>
      <p>
        ขอบเขต:{' '}
        <strong>
          {activeOp
            ? `${activeOp.scope.subjectId} · ${activeOp.scope.roomId} · ${activeOp.scope.termId}`
            : `${props.subjectId} · ${props.roomId} · ${props.termId}`}
        </strong>{' '}
        · งาน <strong>{activeOp ? activeOp.workTitle : props.title}</strong> (เต็ม{' '}
        {activeOp ? activeOp.scope.maxScore : props.targetMax})
      </p>
      <small>
        หมายเหตุความปลอดภัย: ไม่เก็บคะแนนลง browser storage หากปิดแท็บหรือรีเฟรชจะไม่มีการกู้ payload อัตโนมัติ ให้ตรวจตารางคะแนนและนำเข้าไฟล์เดิมเพื่อเปรียบเทียบก่อนเริ่มใหม่
      </small>

      {scopeChangedDuringOp && activeOp && (
        <p role="alert">
          คำเตือน: งานหรือขอบเขตเปลี่ยนระหว่างดำเนินการ (ตรึงเดิมที่เต็ม {activeOp.scope.maxScore}
          {!props.workActive ? ' · งานปัจจุบันถูกเก็บถาวรแล้ว' : ` · ปัจจุบันเต็ม ${props.targetMax}`})
          — ปิดปุ่มส่งต่ออัตโนมัติแล้ว กรุณากดตรวจสถานะล่าสุดและปิดรอบเดิมก่อนเริ่มใหม่
        </p>
      )}

      {!activeOp && props.workActive && (
        <>
          <div className="filters">
            <label>
              เลือกไฟล์ CSV หรือ XLSX
              <input
                type="file"
                accept=".csv,.xlsx"
                disabled={running || isParsing || !props.ready}
                onChange={(e) => {
                  void handleFileChange(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <label>
              คะแนนเต็มในไฟล์ต้นทาง
              <input
                type="number"
                min="0.01"
                step="any"
                value={sourceMaxRaw}
                disabled={running || isParsing}
                onChange={(e) => setSourceMaxRaw(e.target.value)}
              />
            </label>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minHeight: '44px',
                cursor: running || isParsing ? 'not-allowed' : 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={allowUpdates}
                disabled={running || isParsing}
                onChange={(e) => setAllowUpdates(e.target.checked)}
                style={{
                  width: '20px',
                  height: '20px',
                  minHeight: '20px',
                  padding: 0,
                  margin: 0,
                  flexShrink: 0,
                  accentColor: '#963e61',
                }}
              />
              <span>อนุญาตแก้คะแนนเดิม (สร้างประวัติทุกแถว)</span>
            </label>
          </div>

          {isParsing && <p role="status">กำลังอ่านและตรวจสอบไฟล์…</p>}
          {parseError && <p role="alert">{parseError}</p>}

          {parsed && (
            <div className="filters">
              <label>
                คอลัมน์รหัสนักเรียน ({fileName})
                <select
                  value={idCol}
                  disabled={running || isParsing}
                  onChange={(e) => setIdCol(Number(e.target.value))}
                >
                  {parsed.header.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                คอลัมน์คะแนน
                <select
                  value={scoreCol}
                  disabled={running || isParsing}
                  onChange={(e) => setScoreCol(Number(e.target.value))}
                >
                  {parsed.header.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {preview && (
            <div>
              <p>
                ตรวจพบ {preview.rows.length} แถว · พร้อมบันทึก {plannedRows.rows.length} แถว · ข้อผิดพลาด{' '}
                {preview.errors} แถว · แบ่งส่ง {quota.totalChunks} ชุด (เขียน ~{quota.estimatedSourceWrites} เอกสาร · ไม่รวม Rules/Retry Reads)
              </p>
              {plannedRows.missingRevision > 0 && (
                <p role="alert">
                  พบ {plannedRows.missingRevision} แถวที่ยังไม่มี timestamp ล่าสุด กรุณารอข้อมูลจากเซิร์ฟเวอร์พร้อมก่อน
                </p>
              )}
              {quota.portalReadWarning && portalEnabled && (
                <p role="status">
                  คำเตือนโควตา: กรณีสร้าง Portal projection ใหม่ทั้งหมดอาจใช้ Reads สูงสุด ~{quota.estimatedPortalReadsWorstCase.toLocaleString()} (โควตาฟรีรวมโครงการ 50,000/วัน)
                </p>
              )}

              <div className="score-table-scroll" tabIndex={0} role="region" aria-label="ตารางตรวจสอบคะแนนก่อนนำเข้า">
                <table>
                  <caption>ตรวจสอบรายคนก่อนกดยืนยัน ({preview.rows.length} แถว)</caption>
                  <thead>
                    <tr>
                      <th scope="col">แถว</th>
                      <th scope="col">รหัสนักเรียน</th>
                      <th scope="col">คะแนนเดิม</th>
                      <th scope="col">คะแนนใหม่</th>
                      <th scope="col">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAllPreview ? preview.rows : preview.rows.slice(0, 100)).map((r) => (
                      <tr key={`${r.row}-${r.id}`}>
                        <td>{r.row}</td>
                        <td>{r.id || '—'}</td>
                        <td>{r.expected ? (r.expected.score ?? 'รอคะแนน') : '—'}</td>
                        <td>{r.score ?? '—'}</td>
                        <td>
                          {PREVIEW_STATUS_LABEL[r.status]}
                          {r.reason ? ` (${r.reason})` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {preview.rows.length > 100 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPreview((v) => !v)}
                  >
                    {showAllPreview
                      ? 'ย่อแสดง 100 แถวแรก'
                      : `แสดงครบทั้ง ${preview.rows.length} แถว`}
                  </button>
                )}
              </div>

              <button
                type="button"
                className="primary"
                disabled={
                  running ||
                  isParsing ||
                  !!parseError ||
                  !props.ready ||
                  preview.errors > 0 ||
                  plannedRows.missingRevision > 0 ||
                  plannedRows.rows.length === 0
                }
                onClick={() => void handleStartImport()}
              >
                ยืนยันนำเข้าคะแนน ({plannedRows.rows.length} คน)
              </button>
            </div>
          )}
        </>
      )}

      {progress && (
        <p role="status">
          กำลังบันทึกชุดที่ {progress.chunkIndex + 1}/{progress.totalChunks} ({progress.kind}) · สำเร็จแล้ว{' '}
          {progress.committedRows}/{progress.totalRows} คน
        </p>
      )}

      {statusMessage && <p role="status">{statusMessage}</p>}

      {activeOp && (
        <div>
          <p>
            <strong>Operation:</strong> <code>{activeOp.operationId}</code> · สถานะรวม:{' '}
            <strong>
              {activeOp.result.status === 'completed'
                ? 'เสร็จสิ้น'
                : activeOp.result.status === 'completed-with-review'
                  ? 'เสร็จสิ้น (มีแถวที่ตรวจสอบและยอมรับค่าปัจจุบัน)'
                  : activeOp.result.status === 'partial-failure'
                    ? 'ค้างบางส่วน (ต้องตรวจสถานะ)'
                    : 'ล้มเหลว'}
            </strong>
          </p>
          <p>
            <strong>สมุดคะแนน:</strong> สำเร็จ (พิสูจน์แล้ว) {activeOp.result.summary.committed} · ตรวจสอบแล้ว (ยอมรับค่าปัจจุบัน){' '}
            {activeOp.result.summary.reviewedAccepted} · ต้องตรวจสอบ{' '}
            {activeOp.result.summary.reviewRequired} · ขัดแย้ง {activeOp.result.summary.conflict} · ไม่ทราบผล{' '}
            {activeOp.result.summary.unknown} · ยังไม่เริ่ม {activeOp.result.summary.notStarted}
          </p>
          <p>
            <strong>พอร์ทัลนักเรียน:</strong>{' '}
            {!portalEnabled
              ? 'ปิดใช้งาน (Disabled)'
              : portalBuckets.allPendingIds.length === 0
                ? 'ส่งคำขอซิงก์ครบแล้ว (Acknowledged)'
                : `รอซิงก์ ${portalBuckets.committedPendingIds.length} คน (บันทึกสำเร็จ) · รอยืนยันซิงก์ค่าปัจจุบัน ${portalBuckets.reviewedSyncPendingIds.length} คน (แถวที่ตรวจสอบแล้ว)`}
          </p>
          <small>
            Observed Client Reads: {activeOp.result.telemetry.observedClientReads} · Source Writes:{' '}
            {activeOp.result.telemetry.sourceWrites} (ไม่รวม Rules-dependent Reads)
          </small>

          <div className="filters">
            {unresolvedOp && (
              <button type="button" disabled={running} onClick={() => void handleReconcile()}>
                ตรวจสถานะล่าสุดจากเซิร์ฟเวอร์
              </button>
            )}
            {canResume && (
              <button
                type="button"
                className="primary"
                disabled={running}
                onClick={() => void handleResume()}
              >
                ส่งซ้ำเฉพาะที่ยังไม่เริ่ม ({resumableRows.length} คน)
              </button>
            )}
            {portalEnabled && portalBuckets.committedPendingIds.length > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={() =>
                  void handlePortalSync(
                    portalBuckets.committedPendingIds,
                    'ซิงก์แถวที่บันทึกสำเร็จ',
                  )
                }
              >
                ซิงก์พอร์ทัลนักเรียน ({portalBuckets.committedPendingIds.length} คนที่บันทึกสำเร็จ)
              </button>
            )}
            {portalEnabled && portalBuckets.reviewedSyncPendingIds.length > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={() =>
                  void handlePortalSync(
                    portalBuckets.reviewedSyncPendingIds,
                    'ซิงก์ค่าปัจจุบันของแถวที่ตรวจสอบแล้ว',
                  )
                }
              >
                ยืนยันซิงก์คะแนนปัจจุบันของแถวที่ตรวจสอบแล้ว ({portalBuckets.reviewedSyncPendingIds.length} คน)
              </button>
            )}
            <button type="button" disabled={running} onClick={handleResetOperation}>
              {unresolvedOp || portalBuckets.allPendingIds.length > 0
                ? 'ปิดรอบการนำเข้านี้ (ปลดล็อกหน้าจอ)'
                : 'ปิดรอบและเริ่มนำเข้าไฟล์ใหม่'}
            </button>
          </div>

          {actionableRows.length > 0 && (
            <div>
              <p>
                <strong>รายการที่ยังต้องดำเนินการ ({actionableRows.length} คน):</strong>
              </p>
              <ul>
                {(showAllActionable ? actionableRows : actionableRows.slice(0, 50)).map((r) => (
                  <li key={r.id}>
                    <strong>{r.id}</strong>: {ROW_STATUS_LABEL[r.status]}
                    {r.reason ? ` (${r.reason})` : ''} · เป้าหมาย {r.score}
                    {r.observed?.exists && (
                      <>
                        {' '}
                        · ค่าปัจจุบันในระบบ {r.observed.score ?? 'ว่าง'}
                        {r.observed.updatedBy ? ` โดย ${r.observed.updatedBy}` : ''}
                      </>
                    )}
                    {r.status === 'review-required' && (
                      <>
                        {' '}
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => handleAcknowledgeReview(r.id)}
                        >
                          ยืนยันยอมรับค่าปัจจุบันในระบบ (ไม่เขียนทับ)
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {actionableRows.length > 50 && (
                <button
                  type="button"
                  onClick={() => setShowAllActionable((v) => !v)}
                >
                  {showAllActionable
                    ? 'ย่อแสดง 50 คนแรก'
                    : `แสดงครบทั้ง ${actionableRows.length} คน`}
                </button>
              )}
            </div>
          )}

          {editedAfterCommitRows.length > 0 && (
            <div role="status">
              <p>
                <strong>แจ้งเตือน ({editedAfterCommitRows.length} คน):</strong> Import สำเร็จก่อนหน้านี้ แต่ขณะนี้คะแนนถูกแก้ไขภายหลังจากอุปกรณ์อื่นแล้ว (ไม่เขียนทับ):
              </p>
              <ul>
                {editedAfterCommitRows.map((r) => (
                  <li key={r.id}>
                    {r.id}: คะแนนที่นำเข้าเดิม {r.score} → ปัจจุบันในระบบ {r.observed?.score ?? 'ว่าง'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {reviewedRows.length > 0 && (
            <details>
              <summary>แถวที่ตรวจสอบและยอมรับค่าปัจจุบันแล้ว ({reviewedRows.length} คน)</summary>
              <ul>
                {reviewedRows.map((r) => (
                  <li key={r.id}>
                    {r.id}: ค่าปัจจุบันในระบบ {r.observed?.score ?? '—'}
                    {r.evidenceAnomaly ? ' · ⚠️ พบความผิดปกติของหลักฐาน History (คงธงไว้)' : ''}
                    {portalEnabled
                      ? ` · พอร์ทัล: ${activeOp.result.portalStatuses[r.id] ?? 'review-sync-pending'}`
                      : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </details>
  );
}
