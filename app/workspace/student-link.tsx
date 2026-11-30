'use client';
import {useRef,useState} from 'react';
import Link from 'next/link';

const studentUrl='https://gradeflow-next.vercel.app/student';
export default function StudentLink({admin=false}:{admin?:boolean}){
 const field=useRef<HTMLInputElement>(null);
 const [status,setStatus]=useState('');
 async function copy(){
  try{
   await navigator.clipboard.writeText(studentUrl);
   setStatus('คัดลอกลิงก์แล้ว');
  }catch{
   field.current?.focus();
   field.current?.select();
   setStatus('เลือกข้อความแล้ว กด ⌘/Ctrl+C เพื่อคัดลอก');
  }
 }
 return <section className="panel" aria-label="ลิงก์หน้าดูคะแนนนักเรียน">
  <h2>🌸 ลิงก์หน้าดูคะแนนนักเรียน</h2>
  <p>{process.env.NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED==='true'?'นักเรียนใช้ Gmail โรงเรียน @spw.ac.th เข้าดูคะแนนของตนเอง':'ลิงก์กลางสำหรับดูเวลาเผยแพร่ · ใช้ลิงก์ส่วนตัวสำหรับคะแนนจริง'}</p>
  <label>ลิงก์ Production<input ref={field} type="url" readOnly value={studentUrl} onFocus={e=>e.currentTarget.select()}/></label>
  <div className="filters">
   <button type="button" className="primary" onClick={copy}>คัดลอกลิงก์นักเรียน</button>
   <a href={studentUrl} target="_blank" rel="noopener noreferrer">เปิดหน้าดูคะแนน ↗</a>
  </div>
  {process.env.NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED!=='true'&&process.env.NEXT_PUBLIC_STUDENT_PERSONAL_LINK_ENABLED==='true'&&<p><Link href="/staff/student-scores">สร้างลิงก์ดูคะแนนส่วนตัว (ผู้ดูแล)</Link></p>}
  {admin&&<p><Link href="/staff/student-preview">🌸 ทดลองมุมมองนักเรียน</Link></p>}
  <small role="status" aria-live="polite">{status}</small>
 </section>;
}
