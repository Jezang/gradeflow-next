'use client';
import { useMemo, useRef, useState } from 'react';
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
  estimateImportQuota,
  extractResumableRows,
  reconcileRulesFirstImport,
  rulesFirstImportEnabled,
  runRulesFirstImport,
  syncRulesFirstPortal,
  type ChunkImportRow,
  type ImportProgressEvent,
  type ImportRunResult,
  type PortalSyncResult,
  type RevisionTimestamp,
  type RowExecutionRecord,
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

const ROW_STATUS_LABEL: Record<RowExecutionRecord['status'], string> = {
  committed: 'บันทึกสำเร็จ',
  'review-required': 'ต้องตรวจสอบ (REVIEW_REQUIRED)',
  conflict: 'ข้อมูลเปลี่ยน / ขัดแย้ง',
  failed: 'ปฏิเสธสิทธิ์ / ล้มเหลว',
  unknown: 'ไม่ทราบผล (ต้องตรวจสถานะ)',
  'not-started': 'ยังไม่เริ่ม',
};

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
  const [idCol, setIdCol] = useState(0);
  const [scoreCol, setScoreCol] = useState(1);
  const [sourceMaxRaw, setSourceMaxRaw] = useState(String(props.targetMax));
  const [allowUpdates, setAllowUpdates] = useState(false);
  const [parseError, setParseError] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);
  const [runResult, setRunResult] = useState<ImportRunResult | null>(null);
  const [portalSync, setPortalSync] = useState<PortalSyncResult | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const runLock = useRef(false);

  const subById = useMemo(
    () => new Map(props.submissions.map((s) => [s.id, s])),
    [props.submissions],
  );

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

  async function handleFileChange(file: File | undefined) {
    setParseError('');
    setRunResult(null);
    setPortalSync(null);
    setStatusMessage('');
    if (!file) {
      setParsed(null);
      setFileName('');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setParseError('ไฟล์ใหญ่เกิน 2 MB');
      return;
    }
    try {
      const lower = file.name.toLowerCase();
      const next = lower.endsWith('.xlsx')
        ? await parseXlsx(await file.arrayBuffer())
        : parseScoreCsv(await file.text());
      setFileName(file.name);
      setParsed(next);
      setIdCol(0);
      setScoreCol(Math.min(1, next.header.length - 1));
    } catch (e) {
      setParsed(null);
      setFileName('');
      setParseError(e instanceof Error ? e.message : 'อ่านไฟล์ไม่ได้');
    }
  }

  async function executeRows(rowsToRun: ChunkImportRow[], operationId: string) {
    if (runLock.current || running || !props.ready || rowsToRun.length === 0) return;
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setProgress(null);
    setPortalSync(null);
    setStatusMessage('กำลังทยอยบันทึกคะแนนผ่าน Firestore Rules…');

    // Freeze scope and confirmed payload for the duration of this run.
    const frozenRows = rowsToRun.map((r) => ({
      ...r,
      expected: r.expected ? { ...r.expected, updatedAt: { ...r.expected.updatedAt } } : null,
    }));

    try {
      const { db } = firebaseServices();
      const result = await runRulesFirstImport(
        db,
        {
          actor: props.uid,
          courseId: props.courseId,
          workId: props.workId,
          roomId: props.roomId,
          subjectId: props.subjectId,
          termId: props.termId,
          maxScore: props.targetMax,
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
      setRunResult(result);

      const committedIds = result.rows
        .filter((r) => r.status === 'committed')
        .map((r) => r.id);

      if (committedIds.length > 0 && portalEnabled) {
        setStatusMessage('บันทึกคะแนนต้นทางแล้ว · กำลังซิงก์พอร์ทัลนักเรียน…');
        const syncRes = await syncRulesFirstPortal({
          actor: props.uid,
          courseId: props.courseId,
          workId: props.workId,
          studentIds: committedIds,
          portalEnabled,
          syncFn: syncStudentWork,
        });
        setPortalSync(syncRes);
      } else if (!portalEnabled) {
        setPortalSync({ status: 'disabled', attempted: 0, failedIds: [] });
      }

      setStatusMessage(
        result.status === 'completed'
          ? `บันทึกคะแนนครบ ${result.summary.committed} รายการแล้ว`
          : `หยุดที่ชุด ${String((result.stoppedAtChunk ?? 0) + 1)} (${result.stopReason ?? 'ข้อผิดพลาด'}) · กรุณากดตรวจสถานะล่าสุดก่อนทำต่อ`,
      );
    } finally {
      setProgress(null);
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  async function handleReconcile() {
    if (!runResult || runLock.current || running) return;
    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setStatusMessage('กำลังอ่านสถานะล่าสุดจากเซิร์ฟเวอร์…');
    try {
      const { db } = firebaseServices();
      const reconciled = await reconcileRulesFirstImport(
        db,
        { courseId: props.courseId, workId: props.workId },
        runResult.operationId,
        runResult.rows,
      );
      setRunResult({
        ...runResult,
        rows: reconciled.rows,
        summary: reconciled.summary,
      });
      setStatusMessage(
        `ตรวจสถานะล่าสุดแล้ว: สำเร็จ ${reconciled.summary.committed} · ต้องตรวจสอบ ${reconciled.summary.reviewRequired} · ขัดแย้ง ${reconciled.summary.conflict} · ยังไม่เริ่ม ${reconciled.summary.notStarted}`,
      );
    } catch {
      setStatusMessage('อ่านสถานะล่าสุดไม่ได้ กรุณาตรวจสอบการเชื่อมต่อ');
    } finally {
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  async function handleRetryPortalSync() {
    if (!runResult || !portalEnabled || runLock.current || running) return;
    const ids =
      portalSync && portalSync.failedIds.length > 0
        ? portalSync.failedIds
        : runResult.rows.filter((r) => r.status === 'committed').map((r) => r.id);
    if (ids.length === 0) return;

    runLock.current = true;
    setRunning(true);
    props.setBusy(true);
    setStatusMessage('กำลังซิงก์พอร์ทัลนักเรียนซ้ำ (ไม่บันทึกคะแนนซ้ำ)…');
    try {
      const syncRes = await syncRulesFirstPortal({
        actor: props.uid,
        courseId: props.courseId,
        workId: props.workId,
        studentIds: ids,
        portalEnabled,
        syncFn: syncStudentWork,
      });
      setPortalSync(syncRes);
      setStatusMessage(
        syncRes.status === 'synced'
          ? 'ซิงก์พอร์ทัลนักเรียนเรียบร้อยแล้ว'
          : `ซิงก์ไม่สำเร็จ ${syncRes.failedIds.length} รายการ (คะแนนในสมุดคะแนนบันทึกไว้แล้ว)`,
      );
    } finally {
      runLock.current = false;
      setRunning(false);
      props.setBusy(false);
    }
  }

  const resumableRows = runResult ? extractResumableRows(runResult.rows) : [];
  const canResume =
    !!runResult &&
    !running &&
    props.ready &&
    runResult.summary.unknown === 0 &&
    runResult.summary.reviewRequired === 0 &&
    resumableRows.length > 0;

  return (
    <details className="panel checking-tools">
      <summary>นำเข้าคะแนน CSV / XLSX (Rules-first · ทดลอง)</summary>
      <p>
        ขอบเขต: <strong>{props.subjectId} · {props.roomId} · {props.termId}</strong> · งาน{' '}
        <strong>{props.title}</strong> (เต็ม {props.targetMax})
      </p>
      <div className="filters">
        <label>
          เลือกไฟล์ CSV หรือ XLSX
          <input
            type="file"
            accept=".csv,.xlsx"
            disabled={running || !props.ready}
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
            disabled={running}
            onChange={(e) => setSourceMaxRaw(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowUpdates}
            disabled={running}
            onChange={(e) => setAllowUpdates(e.target.checked)}
          />{' '}
          อนุญาตแก้คะแนนเดิม (สร้างประวัติทุกแถว)
        </label>
      </div>

      {parseError && <p role="alert">{parseError}</p>}

      {parsed && (
        <div className="filters">
          <label>
            คอลัมน์รหัสนักเรียน ({fileName})
            <select
              value={idCol}
              disabled={running}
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
              disabled={running}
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
            {preview.errors} แถว · แบ่งส่ง {quota.totalChunks} ชุด (เขียน ~{quota.estimatedSourceWrites} เอกสาร)
          </p>
          {plannedRows.missingRevision > 0 && (
            <p role="alert">
              พบ {plannedRows.missingRevision} แถวที่ยังไม่มี timestamp ล่าสุด กรุณารอข้อมูลจากเซิร์ฟเวอร์พร้อมก่อน
            </p>
          )}
          {quota.portalReadWarning && portalEnabled && (
            <p role="status">
              คำเตือนโควตา: การซิงก์พอร์ทัลนักเรียนอาจใช้ยอด Reads สูงในกรณีสร้าง projection ใหม่ทั้งหมด
            </p>
          )}
          <button
            type="button"
            className="primary"
            disabled={
              running ||
              !props.ready ||
              preview.errors > 0 ||
              plannedRows.missingRevision > 0 ||
              plannedRows.rows.length === 0
            }
            onClick={() => void executeRows(plannedRows.rows, makeOperationId())}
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

      {runResult && (
        <div>
          <p>
            <strong>สมุดคะแนน:</strong> สำเร็จ {runResult.summary.committed} · ต้องตรวจสอบ{' '}
            {runResult.summary.reviewRequired} · ขัดแย้ง {runResult.summary.conflict} · ไม่ทราบผล{' '}
            {runResult.summary.unknown} · ยังไม่เริ่ม {runResult.summary.notStarted}
          </p>
          <p>
            <strong>พอร์ทัลนักเรียน:</strong>{' '}
            {portalSync?.status === 'disabled'
              ? 'ปิดใช้งาน (Disabled)'
              : portalSync?.status === 'synced'
                ? `ซิงก์สำเร็จ (${portalSync.attempted} คน)`
                : portalSync?.status === 'failed'
                  ? `ซิงก์ไม่สำเร็จ ${portalSync.failedIds.length} คน (คะแนนในสมุดคะแนนปลอดภัยแล้ว)`
                  : 'รอซิงก์'}
          </p>
          <div className="filters">
            {(runResult.summary.unknown > 0 ||
              runResult.summary.notStarted > 0 ||
              runResult.summary.conflict > 0) && (
              <button type="button" disabled={running} onClick={() => void handleReconcile()}>
                ตรวจสถานะล่าสุดจากเซิร์ฟเวอร์
              </button>
            )}
            {canResume && (
              <button
                type="button"
                className="primary"
                disabled={running}
                onClick={() => void executeRows(resumableRows, makeOperationId())}
              >
                ส่งซ้ำเฉพาะที่ยังไม่เริ่ม ({resumableRows.length} คน)
              </button>
            )}
            {portalEnabled && portalSync?.status === 'failed' && (
              <button type="button" disabled={running} onClick={() => void handleRetryPortalSync()}>
                ซิงก์พอร์ทัลนักเรียนอีกครั้ง ({portalSync.failedIds.length} คน)
              </button>
            )}
          </div>
          {runResult.rows.some((r) => r.status !== 'committed') && (
            <ul>
              {runResult.rows
                .filter((r) => r.status !== 'committed')
                .slice(0, 50)
                .map((r) => (
                  <li key={r.id}>
                    {r.id}: {ROW_STATUS_LABEL[r.status]}
                    {r.reason ? ` (${r.reason})` : ''}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}
