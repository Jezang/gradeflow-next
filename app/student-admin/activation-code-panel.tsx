import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {User} from 'firebase/auth';
import {studentAdminAuth} from './student-admin-auth';

export default function ActivationCodePanel({user,studentId}:{user:User;studentId:string}){
 const [issued,setIssued]=useState<{code:string;expiresAt:number}|null>(null);
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState(false);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!studentId||request.current||!window.confirm('ยืนยันออกรหัสเปิดบัญชีให้นักเรียนที่เลือกหรือไม่'))return;
  const controller=new AbortController();
  request.current=controller;setIssued(null);setStatus('');setBusy(true);
  const auth=studentAdminAuth();
  const current=()=>!controller.signal.aborted&&auth.currentUser===user;
  try{
   const token=await user.getIdToken();
   if(!current())return;
   const response=await fetch('/api/student/onboarding/issue',{
    method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({studentId}),signal:controller.signal,
   });
   if(!current())return;
   if(!response.ok){setStatus(response.status===409?'ยังออกรหัสไม่ได้ หรือมีรหัสที่ยังไม่หมดอายุ':'ออกรหัสไม่สำเร็จ กรุณาตรวจสอบสิทธิ์และสถานะระบบ');return}
   const data=await response.json();
   if(!current())return;
   if(data.studentId!==studentId||typeof data.activationCode!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(data.activationCode)||
      !Number.isSafeInteger(data.expiresAt)||data.expiresAt<=Date.now()){setStatus('ไม่สามารถยืนยันผลได้ กรุณาตรวจสอบกับผู้ดูแล');return}
   setIssued({code:data.activationCode,expiresAt:data.expiresAt});
   setStatus('ออกรหัสยืนยันแล้ว ยังไม่ได้เปิดบัญชี');
  }catch{if(current())setStatus('การเชื่อมต่อขัดข้อง กรุณาตรวจสอบก่อนส่งคำขอซ้ำ')}
  finally{if(request.current===controller)request.current=null;if(current())setBusy(false)}
 }
 return <section aria-labelledby="activation-code-heading">
  <h2 id="activation-code-heading">ออกรหัสเปิดบัญชีครั้งแรก</h2>
  <p>เลือกนักเรียนจาก Smart Student Manager ก่อน ออกรหัสให้เฉพาะผู้เรียนที่ยืนยันตัวตนแล้ว</p>
  <form onSubmit={submit}>
   <p>รหัสระเบียนที่เลือก: {studentId||'ยังไม่ได้เลือก'}</p>
   <button type="submit" disabled={!studentId||busy}>{busy?'กำลังออกรหัส…':'ออกรหัสยืนยันส่วนตัว'}</button>
  </form>
  <p role="status">{status}</p>
  {issued&&<div>
   <p>ส่งให้นักเรียนคนนี้โดยตรงเท่านั้น ห้ามเผยแพร่ในกลุ่มห้องเรียน ระบบแสดงรหัสเพียงครั้งเดียว</p>
   <p><code>{issued.code}</code></p>
   <p>หมดอายุ {new Date(issued.expiresAt).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})}</p>
   <button type="button" onClick={()=>setIssued(null)}>ซ่อนรหัส</button>
  </div>}
 </section>
}
