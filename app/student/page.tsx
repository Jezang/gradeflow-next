'use client';

import {useState, type FormEvent} from 'react';
import Link from 'next/link';
import {StudentDashboard, type PublishedScore, type ScoreTerm} from './student-dashboard';
import '../student-preview/student-preview.css';
import './student.css';

const enabled = process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';

async function fetchScores(code: string, termId?: string) {
  const response = await fetch('/api/student/grades', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    cache: 'no-store',
    body: JSON.stringify({code, termId}),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 400 || response.status === 403) throw Error('invalid');
  if (!response.ok) throw Error('unavailable');
  return response.json();
}

type GradeSession = {
  readTerms: () => Promise<ScoreTerm[]>;
  readWorks: (termId: string) => Promise<PublishedScore[]>;
};

export default function StudentPage() {
  const [code, setCode] = useState('');
  const [session, setSession] = useState<GradeSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const submittedCode = code.trim();
    setBusy(true);
    setError('');
    try {
      const {terms} = await fetchScores(submittedCode);
      const nextSession: GradeSession = {
        readTerms: async () => terms,
        readWorks: async termId => {
          try {
            return (await fetchScores(submittedCode, termId)).works;
          } catch (failure) {
            if (failure instanceof Error && failure.message === 'invalid') {
              setSession(current => current === nextSession ? null : current);
            }
            throw failure;
          }
        },
      };
      setSession(nextSession);
      setCode('');
    } catch (failure) {
      setError(failure instanceof Error && failure.message === 'invalid'
        ? 'รหัสดูคะแนนไม่ถูกต้องหรือใช้ไม่ได้แล้ว'
        : 'เปิดหน้าคะแนนไม่ได้ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="student-preview student-portal">
      <header><h1>คะแนนของฉัน</h1></header>
      {!enabled ? (
        <section>
          <h2>ยังไม่เปิดให้บริการ</h2>
          <Link href="/student-preview">ตัวอย่างหน้าคะแนน</Link>
        </section>
      ) : session ? (
        <StudentDashboard {...session} signOut={async () => setSession(null)} />
      ) : (
        <section>
          <form className="student-portal-form" onSubmit={lookup}>
            <label>
              รหัสดูคะแนนที่ได้รับจากโรงเรียน
              <input type="password" name="gradeCode" autoComplete="off" autoCapitalize="none"
                spellCheck={false} required maxLength={22} disabled={busy}
                value={code} onChange={event => setCode(event.target.value)} />
            </label>
            <button type="submit" disabled={busy}>{busy ? 'กำลังตรวจสอบ…' : 'ดูคะแนน'}</button>
          </form>
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </main>
  );
}
