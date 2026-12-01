'use client';
import {useState} from 'react';
import type {PortalWork} from '../../lib/student-portal-overview';
import {summarizeCriteriaProgress} from '../../lib/smart-criteria';
const fmt=(n:number)=>n.toLocaleString('th-TH',{maximumFractionDigits:2});
export default function StudentCriteria({works}:{works:readonly PortalWork[]}){
 const subjects=summarizeCriteriaProgress(works);
 const [choice,setChoice]=useState('');
 const current=subjects.find(s=>s.id===choice)??subjects[0];
 return <section className="student-criteria-panel"><h2>เกณฑ์และความก้าวหน้า</h2><p>แสดงจากงานที่เปิดให้ดูในภาคเรียนนี้เท่านั้น ไม่ใช่คะแนนเต็มทั้งเทอมหรือเกรดที่ยืนยันแล้ว</p>
 {!current?<p>ยังไม่มีข้อมูลคะแนนรายวิชา</p>:<><label>รายวิชา<select value={current.id} onChange={e=>setChoice(e.target.value)}>{subjects.map((s,i)=><option key={s.id} value={s.id}>{s.label}{subjects.filter(x=>x.label===s.label).length>1?' · ชุดการสอน '+(i+1):''}</option>)}</select></label>
 {current.invalid?<p role="alert">ข้อมูลคะแนนไม่ครบหรือไม่ถูกต้อง กรุณาติดต่อครู</p>:<><div className="student-criteria-metrics"><div><small>คะแนนที่ได้รับจริง</small><strong>{fmt(current.earned)} / {fmt(current.gradedMax)}</strong><small>เฉพาะงานที่ตรวจแล้ว</small></div><div><small>คะแนนเต็มของงานที่แสดง</small><strong>{fmt(current.listedMax)}</strong></div><div><small>คะแนนเต็มของงานที่ยังไม่มีคะแนน</small><strong>{fmt(current.remainingMax)}</strong><small>ไม่รับประกันว่าจะได้รับครบ</small></div><div><small>สถานะงาน</small><strong>{current.graded} ตรวจแล้ว</strong><small>รอตรวจ {current.pending} · ยังไม่ส่ง {current.missing}</small></div></div>
 {current.listedMax>0&&<><label>คะแนนสะสมเทียบงานที่แสดง<progress value={current.earned} max={current.listedMax}/></label><small>{fmt(current.earned/current.listedMax*100)}% ของคะแนนเต็มงานที่แสดง ไม่ใช่ร้อยละตัดเกรด</small></>}</>}
 </>}
 <details><summary>เกณฑ์ตัดเกรดและคะแนนพิเศษ</summary><p>ยังไม่มีเกณฑ์ที่ครูเผยแพร่ผ่าน Smart Criteria ในรุ่นนี้ จึงไม่คำนวณเกรดหรือจำนวนคะแนนที่ต้องเพิ่มเพื่อให้ได้เกรดใดโดยอัตโนมัติ โปรดใช้เกณฑ์ที่ครูประกาศในชั้นเรียน</p><p>Sakura Coin สำหรับของตกแต่ง ไม่ใช่คะแนนวิชา · เกณฑ์ Merit และจิตพิสัยจะต้องได้รับอนุมัติก่อนเปิดใช้</p></details></section>
}
