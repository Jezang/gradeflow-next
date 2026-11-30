'use client';

import {useState, type FormEvent} from 'react';
import type {User} from 'firebase/auth';

export default function GradeCodePanel({user, studentId}: {user: User; studentId: string}) {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    if (action !== 'issue' && action !== 'revoke') return;
    const fields = new FormData(event.currentTarget);
    const selected = String(fields.get('studentId') ?? '');
    if (!window.confirm(action === 'issue' ? 'ออกรหัสใหม่และยกเลิกรหัสเดิมของนักเรียนคนนี้หรือไม่' : 'ยกเลิกรหัสดูคะแนนของนักเรียนคนนี้หรือไม่')) return;
    setBusy(true);
    setCode('');
    setNotice('');
    setFailed(false);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/student/grade-code', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
        body: JSON.stringify({action, studentId: selected, ...(action === 'issue' && {opensAt: fields.get('opensAt'), closesAt: fields.get('closesAt')})}),
      });
      if (response.status === 400) {
        setFailed(true);
        setNotice('กรุณาตรวจเวลาเปิดและปิดให้ถูกต้อง โดยเวลาปิดต้องอยู่ภายใน 30 วัน');
        return;
      }
      if (!response.ok) throw Error('Unavailable');
      if (action === 'issue') {
        const result = await response.json();
        if (typeof result.code !== 'string') throw Error('Unavailable');
        setCode(result.code);
      } else {
        setNotice('ยกเลิกรหัสดูคะแนนแล้ว');
      }
    } catch {
      setFailed(true);
      setNotice('จัดการรหัสดูคะแนนไม่ได้ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>รหัสดูคะแนนนักเรียน</h2>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>รหัสระเบียนนักเรียน
            <input name="studentId" pattern="[A-Za-z0-9_\\-]{1,128}" maxLength={128} required
              defaultValue={studentId} onChange={() => {setCode(''); setNotice('')}} />
          </label>
          <label>เปิดดูคะแนน (เวลาไทย)<input name="opensAt" type="datetime-local" required /></label>
          <label>ปิดดูคะแนน (เวลาไทย)<input name="closesAt" type="datetime-local" required /></label>
          <button type="submit" value="issue">ออกรหัสดูคะแนนใหม่</button>
          <button type="submit" value="revoke" formNoValidate>ยกเลิกรหัสดูคะแนน</button>
        </fieldset>
      </form>
      {notice && <p role={failed ? 'alert' : 'status'}>{notice}</p>}
      {code && (
        <>
          <p>ส่งลิงก์หน้าคะแนนและรหัสนี้ให้นักเรียนผ่านช่องทางส่วนตัว รหัสใช้ได้ตามช่วงเวลาที่ระบุ</p>
          <p><a href="/student">ลิงก์หน้าคะแนน</a> <code>{code}</code></p>
          <button type="button" onClick={() => setCode('')}>ซ่อนรหัส</button>
        </>
      )}
    </section>
  );
}
