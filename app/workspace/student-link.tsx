'use client';
import {useRef,useState} from 'react';

const studentUrl='https://gradeflow-next.vercel.app/student';
export default function StudentLink(){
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
  <p>ลิงก์กลางสำหรับตรวจสอบคะแนน · ขณะนี้ข้อมูลจริงเปิดเฉพาะผู้ดูแลระบบ</p>
  <label>ลิงก์ Production<input ref={field} type="url" readOnly value={studentUrl} onFocus={e=>e.currentTarget.select()}/></label>
  <div className="filters">
   <button type="button" className="primary" onClick={copy}>คัดลอกลิงก์นักเรียน</button>
   <a href={studentUrl} target="_blank" rel="noopener noreferrer">เปิดหน้าดูคะแนน ↗</a>
  </div>
  <small role="status" aria-live="polite">{status}</small>
 </section>;
}
