'use client';

import {useRef, useState, type FormEvent} from 'react';
import type {User} from 'firebase/auth';
import {studentAuth} from '../../lib/firebase';

export function StudentPasswordChange({user, onChanged}: {user: User; onChanged: () => Promise<void>}) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [changed, setChanged] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || changed) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const currentPassword = String(fields.get('currentPassword') ?? '');
    const newPassword = String(fields.get('newPassword') ?? '');
    const confirmation = String(fields.get('confirmation') ?? '');
    if (newPassword.length < 10 || newPassword.length > 128 ||
        newPassword !== confirmation || newPassword === currentPassword) {
      setMessage('รหัสผ่านใหม่ต้องมี 10–128 ตัวอักษร ไม่ซ้ำรหัสเดิม และตรงกับช่องยืนยัน');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const auth = studentAuth();
      if (auth.currentUser !== user) throw Error('Session changed');
      const token = await user.getIdToken();
      if (auth.currentUser !== user) throw Error('Session changed');
      const response = await fetch('/api/student/change-password', {
        method: 'POST', cache: 'no-store',
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
        body: JSON.stringify({currentPassword, newPassword}),
        signal: AbortSignal.timeout(30_000),
      });
      if (auth.currentUser !== user) return;
      if (response.status === 429) {
        setMessage('ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่');
        return;
      }
      if (!response.ok) {
        setMessage(response.status === 403 || response.status === 401
          ? 'เปลี่ยนรหัสผ่านไม่ได้ กรุณาตรวจสอบรหัสเดิมและเข้าสู่ระบบใหม่หากจำเป็น'
          : 'ยังยืนยันผลไม่ได้ กรุณาตรวจสอบด้วยการเข้าสู่ระบบใหม่ หรือติดต่อผู้ดูแล');
        return;
      }
      const result = await response.json();
      if (result?.ok !== true) throw Error('Unconfirmed response');
      setChanged(true);
      setMessage('เปลี่ยนรหัสผ่านแล้ว กรุณาออกจากระบบและเข้าสู่ระบบด้วยรหัสใหม่');
      await onChanged();
    } catch {
      setMessage('กรุณาเข้าสู่ระบบใหม่เพื่อตรวจสอบผล หากยังไม่ได้ให้ติดต่อผู้ดูแลโรงเรียน');
    } finally {
      form.reset();
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <details>
    <summary>เปลี่ยนรหัสผ่านของฉัน</summary>
    <form className="student-portal-form" onSubmit={submit}>
      <fieldset disabled={busy || changed}>
        <label>รหัสผ่านปัจจุบัน
          <input name="currentPassword" type="password" autoComplete="current-password" required minLength={10} maxLength={128} />
        </label>
        <label>รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร)
          <input name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} />
        </label>
        <label>ยืนยันรหัสผ่านใหม่
          <input name="confirmation" type="password" autoComplete="new-password" required minLength={10} maxLength={128} />
        </label>
        <button type="submit">{busy ? 'กำลังเปลี่ยนรหัสผ่าน…' : 'บันทึกรหัสผ่านใหม่'}</button>
      </fieldset>
    </form>
    {message && <p role="status">{message}</p>}
  </details>;
}
