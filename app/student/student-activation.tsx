import {useRef,useState,type FormEvent} from 'react';
import {validStudentPassword} from '../../lib/student-login-identity';

export function StudentActivation({onActivated,onCancel}:{onActivated:()=>void;onCancel:()=>void}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(pending.current)return;
  const form=event.currentTarget,fields=new FormData(form);
  const studentNumber=String(fields.get('studentNumber')??'');
  const initialPassword=String(fields.get('initialPassword')??'');
  const activationCode=String(fields.get('activationCode')??'').trim();
  const newPassword=String(fields.get('newPassword')??'');
  if(initialPassword!==studentNumber||!validStudentPassword(studentNumber,newPassword)||
     newPassword!==fields.get('confirmPassword')||newPassword===activationCode){
   setMessage('ตรวจสอบรหัสเริ่มต้นและตั้งรหัสใหม่อย่างน้อย 10 ตัวอักษร ไม่ซ้ำรหัสประจำตัวหรือรหัสยืนยัน');return;
  }
  pending.current=true;setBusy(true);setMessage('');
  try{
   const response=await fetch('/api/student/onboarding/activate',{
    method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({studentNumber,initialPassword,activationCode,newPassword}),
    signal:AbortSignal.timeout(45000),
   });
   if(response.ok&&(await response.json())?.ok===true){form.reset();onActivated();return}
   setMessage(response.status===429?'ลองหลายครั้งเกินไป กรุณารอสักครู่':
    'ยังยืนยันการเปิดบัญชีไม่ได้ ตรวจสอบรหัสยืนยันหรือสอบถามผู้ดูแลโรงเรียน');
  }catch{setMessage('การเชื่อมต่อขัดข้อง หากเปิดบัญชีไปแล้วให้ลองเข้าสู่ระบบด้วยรหัสใหม่ก่อนติดต่อผู้ดูแล')}
  finally{form.reset();pending.current=false;setBusy(false)}
 }
 return <section>
  <h2>เปิดใช้งานบัญชีครั้งแรก 🌸</h2>
  <p>ใช้เลขประจำตัวเป็นรหัสผ่านเริ่มต้นพร้อมรหัสยืนยันส่วนตัวที่ได้รับจากผู้ดูแล แล้วตั้งรหัสใหม่ก่อนเข้าใช้งาน</p>
  <form className="student-portal-form" onSubmit={submit}>
   <fieldset disabled={busy}>
    <label>เลขประจำตัวนักเรียน<input name="studentNumber" inputMode="numeric" pattern="[0-9]{1,32}" maxLength={32} autoComplete="username" required/></label>
    <label>รหัสผ่านเริ่มต้น<input name="initialPassword" type="password" inputMode="numeric" maxLength={32} autoComplete="off" required/></label>
    <label>รหัสยืนยันจากคุณครู<input name="activationCode" type="password" minLength={32} maxLength={32} autoComplete="off" required/></label>
    <label>รหัสผ่านใหม่<input name="newPassword" type="password" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
    <label>ยืนยันรหัสผ่านใหม่<input name="confirmPassword" type="password" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
    <button type="submit">{busy?'กำลังเปิดบัญชี…':'เปิดใช้งานบัญชี'}</button>
   </fieldset>
  </form>
  {message&&<p role="alert">{message}</p>}
  <button type="button" disabled={busy} onClick={onCancel}>กลับไปเข้าสู่ระบบ</button>
 </section>
}
