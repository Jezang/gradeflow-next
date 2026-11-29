'use client';

import {useEffect, useState} from 'react';
import {type StudentWork} from '../../lib/student-foundation';

export type ScoreTerm = {id: string; label: string};
export type PublishedScore = Pick<StudentWork, 'id' | 'course' | 'subjectName' | 'title' | 'score' | 'maxScore'>;
type Load<T> = {state: 'loading' | 'error'} | {state: 'ready'; items: T[]};

export function StudentDashboard({readTerms, readWorks, signOut}: {
  readTerms: () => Promise<ScoreTerm[]>;
  readWorks: (termId: string) => Promise<PublishedScore[]>;
  signOut?: () => Promise<void>;
}) {
  const [terms, setTerms] = useState<Load<ScoreTerm>>({state: 'loading'});
  const [termAttempt, setTermAttempt] = useState(0);
  const [termId, setTermId] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  useEffect(() => {
    let current = true;
    readTerms().then((items) => {
      if (!current) return;
      setTerms({state: 'ready', items});
      setTermId(items[0]?.id ?? '');
    }).catch(() => {
      if (current) setTerms({state: 'error'});
    });
    return () => { current = false; };
  }, [readTerms, termAttempt]);

  async function logout() {
    if (!signOut || signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOut();
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    }
  }

  return (
    <>
      <section aria-labelledby="student-term-heading">
        <h2 id="student-term-heading">ผลการเรียนรายภาคเรียน</h2>
        {terms.state === 'loading' && <p role="status">กำลังโหลดภาคเรียน…</p>}
        {terms.state === 'error' && (
          <>
            <p role="alert">โหลดภาคเรียนไม่ได้</p>
            <button type="button" onClick={() => {
              setTerms({state: 'loading'});
              setTermAttempt((attempt) => attempt + 1);
            }}>โหลดภาคเรียนอีกครั้ง</button>
          </>
        )}
        {terms.state === 'ready' && (terms.items.length ? (
          <label>
            ภาคเรียน
            <select value={termId} disabled={signingOut} onChange={(event) => setTermId(event.target.value)}>
              {terms.items.map((term) => <option key={term.id} value={term.id}>{term.label}</option>)}
            </select>
          </label>
        ) : <p>ยังไม่มีภาคเรียนที่เผยแพร่</p>)}
      </section>
      {!signingOut && termId && <TermResults key={termId} termId={termId} readWorks={readWorks} />}
      {signOut && <section aria-label="ปิดหน้าคะแนน">
        {signOutError && <p role="alert">ปิดหน้าคะแนนไม่สำเร็จ กรุณาลองอีกครั้ง</p>}
        <button type="button" disabled={signingOut} onClick={logout}>
          {signingOut ? 'กำลังปิด…' : 'ปิดหน้าคะแนน'}
        </button>
      </section>}
    </>
  );
}

function TermResults({termId, readWorks}: {termId: string; readWorks: (termId: string) => Promise<PublishedScore[]>}) {
  const [works, setWorks] = useState<Load<PublishedScore>>({state: 'loading'});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    readWorks(termId).then((items) => {
      if (current) setWorks({state: 'ready', items});
    }).catch(() => {
      if (current) setWorks({state: 'error'});
    });
    return () => { current = false; };
  }, [readWorks, termId, attempt]);

  return (
    <section aria-labelledby="student-scores-heading">
      <h2 id="student-scores-heading">คะแนนรายวิชา</h2>
      {works.state === 'loading' && <p role="status">กำลังโหลดคะแนน…</p>}
      {works.state === 'error' && (
        <>
          <p role="alert">โหลดคะแนนไม่ได้ กรุณาลองอีกครั้งหรือติดต่อผู้ดูแลโรงเรียน</p>
          <button type="button" onClick={() => {
            setWorks({state: 'loading'});
            setAttempt((previous) => previous + 1);
          }}>โหลดคะแนนอีกครั้ง</button>
        </>
      )}
      {works.state === 'ready' && <CourseScores works={works.items} />}
    </section>
  );
}

function CourseScores({works}: {works: PublishedScore[]}) {
  const courses = new Map<string, {label: string; works: PublishedScore[]}>();
  for (const work of works) {
    if (work.score === null) continue;
    const course = courses.get(work.course) ?? {label: work.course, works: []};
    if (work.subjectName) course.label = work.subjectName;
    course.works.push(work);
    courses.set(work.course, course);
  }

  if (!courses.size) return <p>ยังไม่มีคะแนนที่เผยแพร่ในภาคเรียนนี้</p>;

  return [...courses.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label, 'th')).map(([id, course]) => {
    const points = course.works.reduce((total, work) => total + (work.score ?? 0), 0);
    const possible = course.works.reduce((total, work) => total + work.maxScore, 0);
    return (
      <article key={id}>
        <h3>{course.label}</h3>
        <p>รวมคะแนนที่เผยแพร่ <strong>{points} / {possible}</strong></p>
        <dl className="student-scores">
          {course.works.map(work => (
            <div key={work.id}>
              <dt>{work.title}</dt>
              <dd>{work.score} / {work.maxScore}</dd>
            </div>
          ))}
        </dl>
      </article>
    );
  });
}
