'use client';
import {useState} from 'react';
import {demoAttendanceHistory,DEMO_COURSE,summarizeAttendanceHistory} from '../../../lib/attendance-history-demo';
import {ATTENDANCE_LABELS} from '../../../lib/class-attendance';
export default function AttendanceHistory(){
 const [present,setPresent]=useState('5'),[late,setLate]=useState('2'),[filter,setFilter]=useState('all'),[search,setSearch]=useState('');
 const {roster,sessions}=demoAttendanceHistory();
 const valid=present.trim()!==''&&late.trim()!==''&&Number.isInteger(Number(present))&&Number.isInteger(Number(late))&&Number(late)>=0&&Number(present)>=Number(late)&&Number(present)<=100;
 const review=summarizeAttendanceHistory(DEMO_COURSE,roster,sessions,valid?Number(present):0,valid?Number(late):0);
 const rows=review.rows.filter(r=>(filter==='all'||(filter==='unmarked'?r.unmarked>0:filter==='absent'?r.absent>0:r.late>0))&&(!search.trim()||r.name.includes(search.trim())||String(r.no).includes(search.trim())));
 return <main className="panel exam-manager-mobile exam-monitor">
 <header className="exam-manager-heading"><small>SAKURA · ATTENDANCE STUDIO</small><h1>Attendance History</h1><p>รายวิชาภาษาอังกฤษ · ห้อง DEMO · ข้อมูลสมมติ</p></header>
 <section className="exam-manager-section"><h2>จำลองคะแนนจิตพิสัยจากการเข้าเรียน</h2><p>{review.sessionCount} คาบ · {review.rows.length} คน · แต้มจำลองรวม {valid?review.meritTotal:'—'}</p><div className="exam-manager-fields"><label>แต้มเมื่อมา<input type="number" min="0" max="100" step="1" value={present} onChange={e=>setPresent(e.target.value)}/></label><label>แต้มเมื่อสาย<input type="number" min="0" max="100" step="1" value={late} onChange={e=>setLate(e.target.value)}/></label></div>{!valid&&<p role="alert">แต้มต้องเป็นจำนวนเต็ม 0–100 และแต้มสายไม่เกินแต้มมา</p>}<small>ลา ขาด และยังไม่เช็กแยกกัน ไม่หักคะแนน ไม่กำหนดเป็นขาดอัตโนมัติ ไม่มีการให้แต้มจริง</small></section>
 <section className="exam-manager-section"><h2>ประวัติรายคน · {rows.length}/{review.rows.length}</h2><label>ค้นหาชื่อหรือเลขที่<input value={search} onChange={e=>setSearch(e.target.value)}/></label><label>กรองประวัติ<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">ทั้งหมด</option><option value="unmarked">มีคาบยังไม่เช็ก</option><option value="absent">มีประวัติขาด</option><option value="late">มีประวัติมาสาย</option></select></label>
 <div className="exam-monitor-list">{rows.map(r=><article key={r.id} className="exam-monitor-card"><div className="exam-monitor-row"><strong>เลขที่ {r.no} · {r.name}</strong><span>{valid?r.merit:'—'} แต้มจำลอง</span></div><p>มา {r.present} · สาย {r.late} · ลา {r.leave} · ขาด {r.absent} · ยังไม่เช็ก {r.unmarked}</p><details><summary>ดูประวัติรายคาบ</summary><ul>{r.history.map(h=><li key={h.session}>{h.session.replace('_',' · คาบ ')} · {h.status==='unmarked'?'ยังไม่เช็ก':ATTENDANCE_LABELS[h.status]}</li>)}</ul></details></article>)}</div>{rows.length===0&&<p>ไม่พบรายการตามตัวกรอง</p>}</section>
 <footer>ตัวอย่างเท่านั้น · ไม่เชื่อม Firebase · ไม่มีการบันทึกคะแนนหรือแลกแต้ม</footer></main>
}
