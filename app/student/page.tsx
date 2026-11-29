'use client';

import {useEffect, useState, type FormEvent} from 'react';
import {onIdTokenChanged, type User} from 'firebase/auth';
import {firebaseServices} from '../../lib/firebase';
import Link from 'next/link';
import '../student-preview/student-preview.css';
import './student.css';

const productionStaff = process.env.NEXT_PUBLIC_STAFF_GRADE_LOOKUP_ENABLED === 'true';
const enabled = productionStaff || process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';
type Term = {id: string; label: string};
type Work = {id: string; title: string; subject: string; score: number | null; maxScore: number; submitted: boolean; attendance?: 'leave' | 'absent'};
type Standings = {room: number | null; overall: number | null};
type Result = {summary: {points: number; possible: number; champions: number}; works: Work[]; standings: Standings | null};

async function lookupGrades(code: string, termId?: string, ranks = false, staff?: User) {
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  if (staff) {
    const auth = firebaseServices().auth;
    if (auth.currentUser?.uid !== staff.uid) throw Error('invalid');
    headers.Authorization = 'Bearer ' + await staff.getIdToken();
  }
  const response = await fetch(staff ? '/api/student/staff-grades' : '/api/student/grades', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({studentNumber: code, termId, ranks}),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 403 || response.status === 400) throw Error('invalid');
  if (response.status === 429) throw Error('limited');
  if (!response.ok) throw Error('unavailable');
  const data = await response.json();
  if (staff && firebaseServices().auth.currentUser?.uid !== staff.uid) throw Error('invalid');
  return data;
}

function errorMessage(error: unknown, staff = false) {
  if (error instanceof Error && error.message === 'invalid') return staff ? 'ไม่มีสิทธิ์หรือไม่พบเลขประจำตัวนักเรียน' : 'ไม่พบเลขประจำตัวนักเรียนตัวอย่าง';
  if (error instanceof Error && error.message === 'limited') return 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
  return 'โหลดข้อมูลไม่ได้ กรุณาลองอีกครั้ง';
}

export default function StudentPage() {
  const [staffMode,setStaffMode] = useState(productionStaff);
  const [staff,setStaff] = useState<User|null>(null);
  const [checking,setChecking] = useState(productionStaff);
  useEffect(() => {
    if (!staffMode || !enabled) return;
    try {
      return onIdTokenChanged(firebaseServices().auth,user=>{setStaff(user);setChecking(false)},()=>{setStaff(null);setChecking(false)});
    } catch {setStaff(null);setChecking(false);}
  },[staffMode]);
  if (!enabled) return <ScoreLookup />;
  return <>
    {staffMode ? (checking ? <main className="student-preview"><p role="status">กำลังตรวจสอบบัญชีผู้ดูแล…</p></main> : staff
      ? <ScoreLookup key={staff.uid} staff={staff} />
      : <main className="student-preview"><section><h1>{productionStaff?'ตรวจสอบคะแนนนักเรียน — ผู้ดูแล':'ทดลองสำหรับผู้ดูแล'}</h1><Link href="/login/teacher">เข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่เดิม</Link><p>หลังเข้าสู่ระบบ ให้กลับมาที่หน้าคะแนน</p></section></main>)
      : <ScoreLookup />}
    {!productionStaff && <div className="student-preview"><button type="button" onClick={()=>{setStaff(null);setChecking(!staffMode);setStaffMode(!staffMode)}}>{staffMode?'กลับไปข้อมูลสมมติ':'ทดลองสำหรับผู้ดูแล'}</button></div>}
  </>;
}

function ScoreLookup({staff}: {staff?:User}) {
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
      const {terms: published}: {terms: Term[]} = await lookupGrades(input,undefined,false,staff);
      const firstTerm = published[0]?.id ?? '';
      const initial: Result | null = firstTerm ? await lookupGrades(input, firstTerm,false,staff) : null;
      setTerms(published);
      setTerm(firstTerm);
      setResult(initial);
      setCode(input);
      setInput('');
    } catch (failure) {
      setError(errorMessage(failure,!!staff));
    } finally {
      setBusy(false);
    }
  }

  async function load(nextTerm: string, ranks = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setResult(await lookupGrades(code, nextTerm, ranks,staff));
      setTerm(nextTerm);
    } catch (failure) {
      if (failure instanceof Error && failure.message === 'invalid') close();
      setError(errorMessage(failure,!!staff));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="student-preview student-portal">
      <header><h1>{staff?'ตรวจสอบคะแนนนักเรียน':'คะแนนของฉัน'}</h1><p>{staff?(productionStaff?'ข้อมูลระบบตรวจงาน — ผู้ดูแลเท่านั้น':'ทดลองอ่านข้อมูลจาก Firebase Staging — ผู้ดูแลเท่านั้น'):'หน้าทดลอง — ข้อมูลสมมติเท่านั้น'}</p></header>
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
            {!staff && <p>ทดลองด้วยเลข 00001 หรือ 00002 (ไม่ใช่ข้อมูลจริง)</p>}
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
            </label> : <p>ยังไม่มีข้อมูลภาคเรียน</p>}
            <button className="score-close" type="button" disabled={busy} onClick={close}>ปิดหน้าคะแนน</button>
          </section>
          {result && <>
            <section aria-label="สรุปคะแนน">
              <h2>คะแนนสะสม</h2>
              <p><strong>{result.summary.points} / {result.summary.possible}</strong> คะแนนจากงานที่ตรวจแล้ว</p>
              <p>Sakura Champions <strong>{result.summary.champions}</strong> เหรียญ</p>
            </section>
            <section aria-label="อันดับของฉัน">
              <h2>อันดับตามสัดส่วนการส่งงาน</h2>{staff && <p>อันดับใช้ข้อมูลที่เผยแพร่และตรงกับคะแนนต้นทางเท่านั้น</p>}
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
