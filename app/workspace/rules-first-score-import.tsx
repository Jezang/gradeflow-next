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
  estimateImportQuota,
  extractResumableRows,
  hasUnresolvedOperation,
  mergeResumeResults,
  pendingPortalStudentIds,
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

export type RulesFirstImportProps = {
  uid: string;
  admin: boolean;
  courseId: string;
  workId: string;
  roomId: string;
  subjectId: string;
  termId: string;
  title: string;
  targetMax: number;
  ready: boolean;
  roster: RosterRow[];
  submissions: RulesFirstSubmissionSnapshot[];
  setBusy: (busy: boolean) => void;
};

type FrozenOperation = {
  operationId: string;
  scope: RulesFirstImportScope;
  allowUpdates: boolean;
  checkGlobalStudentActive: boolean;
  result: ImportRunResult;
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

  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedScoreFile | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [idCol, setIdCol] = useState(0);
  const [scoreCol, setScoreCol] = useState(1);
  const [sourceMaxRaw, setSourceMaxRaw] = useState(String(props.targetMax));
  const [allowUpdates, setAllowUpdates] = useState(false);
  const [parseError, setParseError] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);
  const [activeOp, setActiveOp] = useState<FrozenOperation | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const runLock = useRef(false);
  const parseSeqRef = useRef(0);

  const subById = useMemo(
    () => new Map(props.submissions.map((s) => [s.id, s])),
    [props.submissions],
  );

  // RFI-05: warn before leaving/reloading while importing or while an unresolved operation is active.
  const unresolvedOp = activeOp ? hasUnresolvedOperation(activeOp.result.rows) : false;
  useEffect(() => {
    if (!running && !unresolvedOp) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [running, unresolvedOp]);

  const sourceMax = Number(sourceMaxRaw);
  const preview = useMemo(() => {
    if (!parsed || !Number.isFinite(sourceMax) || sourceMax <= 0) return null;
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
  }, [parsed, idCol, scoreCol, props.roster, props.submissions, props.targetMax, sourceMax, allowUpdates]);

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

  const pendingPortalIds = activeOp
    ? pendingPortalStudentIds(
        activeOp.result.rows,
        activeOp.result.portalStatuses,
        portalEnabled,
      )
    : [];

  // RFI-07: clear stale preview immediately and guard async parsing against out-of-order races.
  async function handleFileChange(file: File | undefined) {
    if (activeOp || running) return;
    const seq = ++parseSeqRef.current;
    setParsed(null);
    setFileName('');
    setParseError('');
    setStatusMessage('');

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

  async function runPortalSyncForOp(op: FrozenOperation): Promise<FrozenOperation> {
    const ids = pendingPortalStudentIds(
      op.result.rows,
      op.result.portalStatuses,
      portalEnabled,
    );
    if (!portalEnabled || ids.length === 0) return op;
    setStatusMessage(`กำลังซิงก์พอร์ทัลนักเรียน (${ids.length} คน)…`);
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

  // RFI-01: Freeze scope, operationId, and expected revisions when starting a new operation.
  async function handleStartImport() {
    if (
      runLock.current ||
      running ||
      isParsing ||
      !!parseError ||
      !!activeOp ||
      !props.ready ||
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
      let op: FrozenOperation = {
        operationId,
        scope: frozenScope,
        allowUpdates,
        checkGlobalStudentActive: props.admin,
        result,
      };
      setActiveOp(op);

      if (portalEnabled && result.summary.committed > 0) {
        op = await runPortalSyncForOp(op);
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

  // RFI-02 + RFI-03: Reconcile from server (fail-closed) and enqueue newly reconciled commits for Portal Sync.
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
        status: !hasUnresolvedOperation(reconciled.rows)
          ? 'completed'
          : reconciled.summary.committed > 0
            ? 'partial-failure'
            : activeOp.result.status,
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

  // RFI-02: Resume ONLY confirmed not-started rows using the SAME operationId and MERGE cumulative results.
  async function handleResume() {
    if (!activeOp || runLock.current || running || !props.ready) return;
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
      let mergedOp: FrozenOperation = {
        ...activeOp,
        result: mergeResumeResults(activeOp.result, resumed, portalEnabled),
      };
      setActiveOp(mergedOp);

      if (
        portalEnabled &&
        pendingPortalStudentIds(
          mergedOp.result.rows,
          mergedOp.result.portalStatuses,
          portalEnabled,
        ).length > 0
      ) {
        mergedOp = await runPortalSyncForOp(mergedOp);
        setActiveOp(mergedOp);
      }

      setStatusMessage(
        mergedOp.result.status === 'completed'
          ? `ส่งต่อครบแล้ว · สะสมสำเร็จ ${mergedOp.result.summary.committed}/${mergedOp.result.summary.total} คน`
          : `หยุดระหว่างส่งต่อ · สะสมสำเร็จ ${mergedOp.result.summary.committed}/${mergedOp.result.summary.total} คน (กดตรวจสถานะล่าสุดก่อนทำต่อ)`,
      );
    } finally {
      setProgress(null);
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  // RFI-02: Explicit user acknowledgement for REVIEW_REQUIRED rows (zero Firestore write, zero fake history).
  function handleAcknowledgeReview(studentId: string) {
    if (!activeOp || running) return;
    const nextResult = acknowledgeReviewRow(activeOp.result, studentId, portalEnabled);
    setActiveOp({ ...activeOp, result: nextResult });
    setStatusMessage(`รับทราบค่าปัจจุบันของ ${studentId} แล้ว (ไม่มีการเขียนทับคะแนน)`);
  }

  // RFI-03: Sync ALL committed students whose portal status is pending or failed (including newly reconciled).
  async function handleRetryPortalSync() {
    if (!activeOp || !portalEnabled || runLock.current || running) return;
    if (pendingPortalIds.length === 0) return;
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    try {
      const updatedOp = await runPortalSyncForOp(activeOp);
      setActiveOp(updatedOp);
      const remaining = pendingPortalStudentIds(
        updatedOp.result.rows,
        updatedOp.result.portalStatuses,
        portalEnabled,
      );
      setStatusMessage(
        remaining.length === 0
          ? 'ส่งคำขอซิงก์พอร์ทัลนักเรียนครบแล้ว (Acknowledged)'
          : `ซิงก์ไม่สำเร็จ ${remaining.length} คน (คะแนนในสมุดคะแนนปลอดภัยแล้ว)`,
      );
    } finally {
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  function handleResetOperation() {
    if (!activeOp || running) return;
    if (unresolvedOp || pendingPortalIds.length > 0) {
      const ok = window.confirm(
        'ยังมีรายการที่ยังไม่คลี่คลายหรือรอซิงก์พอร์ทัลอยู่ การล้างหน้าจอนี้ไม่ย้อนคืนคะแนนที่บันทึกไปแล้ว ต้องการปิดรอบนี้จริงหรือไม่?',
      );
      if (!ok) return;
    }
    setActiveOp(null);
    setParsed(null);
    setFileName('');
    setParseError('');
    setStatusMessage('ล้างรอบการนำเข้าแล้ว พร้อมเลือกไฟล์ใหม่');
  }

  const resumableRows = activeOp ? extractResumableRows(activeOp.result.rows) : [];
  const canResume =
    !!activeOp &&
    !running &&
    props.ready &&
    activeOp.result.summary.unknown === 0 &&
    activeOp.result.summary.reviewRequired === 0 &&
    resumableRows.length > 0;

  const scopeChangedDuringOp =
    !!activeOp &&
    (activeOp.scope.maxScore !== props.targetMax ||
      activeOp.scope.roomId !== props.roomId ||
      activeOp.scope.subjectId !== props.subjectId ||
      activeOp.scope.termId !== props.termId);

  return (
    <details className="panel checking-tools">
      <summary>นำเข้าคะแนน CSV / XLSX (Rules-first · ทดลอง)</summary>
      <p>
        ขอบเขต: <strong>{props.subjectId} · {props.roomId} · {props.termId}</strong> · งาน{' '}
        <strong>{props.title}</strong> (เต็ม {props.targetMax})
      </p>
      <small>
        หมายเหตุความปลอดภัย: ไม่เก็บคะแนนลง browser storage หากปิดแท็บหรือรีเฟรชจะไม่มีการกู้ payload อัตโนมัติ ให้ตรวจตารางคะแนนและนำเข้าไฟล์เดิมเพื่อเปรียบเทียบก่อนเริ่มใหม่
      </small>

      {scopeChangedDuringOp && (
        <p role="alert">
          คำเตือน: ขอบเขตหรือคะแนนเต็มของงานเปลี่ยนระหว่างดำเนินการ (ตรึงเดิมที่เต็ม {activeOp.scope.maxScore} · ปัจจุบันเต็ม {props.targetMax}) กรุณาตรวจสถานะล่าสุดและปิดรอบเดิมก่อนเริ่มใหม่
        </p>
      )}

      <div className="filters">
        <label>
          เลือกไฟล์ CSV หรือ XLSX
          <input
            type="file"
            accept=".csv,.xlsx"
            disabled={running || isParsing || !!activeOp || !props.ready}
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
            disabled={running || isParsing || !!activeOp}
            onChange={(e) => setSourceMaxRaw(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowUpdates}
            disabled={running || isParsing || !!activeOp}
            onChange={(e) => setAllowUpdates(e.target.checked)}
          />{' '}
          อนุญาตแก้คะแนนเดิม (สร้างประวัติทุกแถว)
        </label>
      </div>

      {isParsing && <p role="status">กำลังอ่านและตรวจสอบไฟล์…</p>}
      {parseError && <p role="alert">{parseError}</p>}

      {parsed && !activeOp && (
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

      {preview && !activeOp && (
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

          {/* RFI-07: Per-row preview review table before Confirm */}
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
                {preview.rows.slice(0, 100).map((r) => (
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
            {preview.rows.length > 100 && <p>แสดง 100 แถวแรกจากทั้งหมด {preview.rows.length} แถว</p>}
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
            <strong>Operation:</strong> <code>{activeOp.operationId}</code>
          </p>
          <p>
            <strong>สมุดคะแนน:</strong> สำเร็จ {activeOp.result.summary.committed} · ตรวจสอบแล้ว{' '}
            {activeOp.result.summary.reviewedAccepted} · ต้องตรวจสอบ{' '}
            {activeOp.result.summary.reviewRequired} · ขัดแย้ง {activeOp.result.summary.conflict} · ไม่ทราบผล{' '}
            {activeOp.result.summary.unknown} · ยังไม่เริ่ม {activeOp.result.summary.notStarted}
          </p>
          <p>
            <strong>พอร์ทัลนักเรียน:</strong>{' '}
            {!portalEnabled
              ? 'ปิดใช้งาน (Disabled)'
              : pendingPortalIds.length === 0
                ? `ส่งคำขอซิงก์ครบแล้ว (Acknowledged · ${activeOp.result.summary.committed} คน)`
                : `รอ/ไม่สำเร็จ ${pendingPortalIds.length} คน (คะแนนในสมุดคะแนนบันทึกไว้แล้ว)`}
          </p>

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
            {portalEnabled && pendingPortalIds.length > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={() => void handleRetryPortalSync()}
              >
                ซิงก์พอร์ทัลนักเรียน ({pendingPortalIds.length} คน)
              </button>
            )}
            <button type="button" disabled={running} onClick={handleResetOperation}>
              {unresolvedOp || pendingPortalIds.length > 0
                ? 'ปิดรอบการนำเข้านี้ (เริ่มใหม่)'
                : 'เริ่มนำเข้าไฟล์ใหม่'}
            </button>
          </div>

          {activeOp.result.rows.some((r) => r.status !== 'committed') && (
            <ul>
              {activeOp.result.rows
                .filter((r) => r.status !== 'committed')
                .slice(0, 50)
                .map((r) => (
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
          )}
        </div>
      )}
    </details>
  );
}
