'use client';

import {useState, type FormEvent} from 'react';
import Link from 'next/link';
import '../student-preview/student-preview.css';
import './student.css';

const enabled = process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';
type Term = {id: string; label: string};
type Work = {id: string; title: string; subject: string; score: number | null; maxScore: number; submitted: boolean; attendance?: 'leave' | 'absent'};
type Standings = {room: number | null; overall: number | null};
type Result = {summary: {points: number; possible: number; champions: number}; works: Work[]; standings: Standings | null};

async function lookupGrades(code: string, termId?: string, ranks = false) {
  const response = await fetch('/api/student/grades', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    cache: 'no-store',
    body: JSON.stringify({studentNumber: code, termId, ranks}),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 403 || response.status === 400) throw Error('invalid');
  if (response.status === 429) throw Error('limited');
  if (!response.ok) throw Error('unavailable');
  return response.json();
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message === 'invalid') return 'ไม่พบเลขประจำตัวนักเรียนตัวอย่าง';
  if (error instanceof Error && error.message === 'limited') return 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
  return 'โหลดข้อมูลไม่ได้ กรุณาลองอีกครั้ง';
}

export default function StudentPage() {
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function close() {
    setCode('');
    setTerms([]);
    setTerm('');
    setResult(null);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const {terms: published}: {terms: Term[]} = await lookupGrades(input);
      const firstTerm = published[0]?.id ?? '';
      const initial: Result | null = firstTerm ? await lookupGrades(input, firstTerm) : null;
      setTerms(published);
      setTerm(firstTerm);
      setResult(initial);
      setCode(input);
      setInput('');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function load(nextTerm: string, ranks = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setResult(await lookupGrades(code, nextTerm, ranks));
      setTerm(nextTerm);
    } catch (failure) {
      if (failure instanceof Error && failure.message === 'invalid') close();
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="student-preview student-portal">
      <header><h1>คะแนนของฉัน</h1><p>หน้าทดลอง — ข้อมูลสมมติเท่านั้น</p></header>
      {!enabled ? (
        <section><h2>ยังไม่เปิดให้บริการ</h2><Link href="/student-preview">ตัวอย่างหน้าคะแนน</Link></section>
      ) : !code ? (
        <section>
          <form className="student-portal-form" onSubmit={submit}>
            <label>เลขประจำตัวนักเรียน
              <input type="text" name="studentNumber" inputMode="numeric" pattern="[0-9]{1,32}"
                autoComplete="off" required maxLength={32} disabled={busy} value={input}
                onChange={event => setInput(event.target.value)} />
            </label>
            <p>ทดลองด้วยเลข 00001 หรือ 00002 (ไม่ใช่ข้อมูลจริง)</p>
            <button type="submit" disabled={busy}>{busy ? 'กำลังโหลด…' : 'ดูคะแนน'}</button>
          </form>
        </section>
      ) : (
        <>
          <section>
            {terms.length ? <label>ภาคเรียน
              <select value={term} disabled={busy} onChange={event => void load(event.target.value)}>
                {terms.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label> : <p>ยังไม่มีภาคเรียนที่เผยแพร่</p>}
            <button className="score-close" type="button" disabled={busy} onClick={close}>ปิดหน้าคะแนน</button>
          </section>
          {result && <>
            <section aria-label="สรุปคะแนน">
              <h2>คะแนนสะสม</h2>
              <p><strong>{result.summary.points} / {result.summary.possible}</strong> คะแนนจากงานที่ตรวจแล้ว</p>
              <p>Sakura Champions <strong>{result.summary.champions}</strong> เหรียญ</p>
            </section>
            <section aria-label="อันดับของฉัน">
              <h2>อันดับตามสัดส่วนการส่งงาน</h2>
              {result.standings ? <>
                <p>อันดับในห้อง <strong>{result.standings.room ?? 'ข้อมูลไม่เพียงพอ'}</strong></p>
                <p>อันดับรวม <strong>{result.standings.overall ?? 'ข้อมูลไม่เพียงพอ'}</strong></p>
              </> : <button type="button" disabled={busy} onClick={() => void load(term, true)}>{busy ? 'กำลังโหลด…' : 'ดูอันดับของฉัน'}</button>}
            </section>
            <WorkGroup label="งานค้าง / ยังไม่ส่ง" works={result.works.filter(work => !work.submitted)} />
            <WorkGroup label="ส่งแล้วรอตรวจ" works={result.works.filter(work => work.submitted && work.score === null)} />
            <WorkGroup label="ตรวจแล้ว" works={result.works.filter(work => work.score !== null)} />
          </>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function WorkGroup({label, works}: {label: string; works: Work[]}) {
  return <section aria-label={label}>
    <h2>{label} ({works.length})</h2>
    {works.length ? <ul className="student-score-work">{works.map(work => (
      <li key={work.id}>
        <div><strong>{work.title}</strong><br /><small>{work.subject}</small></div>
        {work.score !== null ? <span>{work.score} / {work.maxScore}</span> :
          work.attendance && <span>{work.attendance === 'leave' ? 'ลา' : 'ขาด'}</span>}
      </li>
    ))}</ul> : <p>ไม่มีรายการ</p>}
  </section>;
}
