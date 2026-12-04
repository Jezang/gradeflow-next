'use client';
import {useState} from 'react';
import {demoMonitorRows,filterMonitor,monitorSummary,reviewSignals,simulateMonitorStep,MONITOR_LABELS,type MonitorFilter} from '../../../lib/exam-monitor-demo';
const fmt=(at:number|null)=>at===null?'—':new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(at);
const eventLabels={hidden:'หน้าสอบไม่แสดง',visible:'กลับเข้าหน้าสอบ',offline:'ขาดการเชื่อมต่อ',online:'เชื่อมต่ออีกครั้ง'};
const filters:MonitorFilter[]=['all','running','submitted','not-started','expired','review'];
const label=(f:MonitorFilter)=>f==='all'?'ทั้งหมด':f==='review'?'มีเหตุการณ์ให้ตรวจสอบ':MONITOR_LABELS[f];
export default function ExamMonitor(){
 const [rows,setRows]=useState(demoMonitorRows),[filter,setFilter]=useState<MonitorFilter>('all'),[search,setSearch]=useState(''),[selected,setSelected]=useState<string|null>(null);
 const counts=monitorSummary(rows),visible=filterMonitor(rows,filter,search),detail=rows.find(r=>r.id===selected);
 return <main className="panel exam-manager-mobile exam-monitor">
 <header className="exam-manager-heading"><small>SAKURA · TEACHER STUDIO</small><h1>Exam Monitor</h1><p>English Midterm · ห้อง DEMO · ข้อมูลสมมติ ไม่ใช่การติดตามสด</p></header>
 <section className="exam-manager-section"><h2>ภาพรวมการสอบ</h2><div className="exam-monitor-metrics">{filters.map(f=><button key={f} type="button" aria-pressed={filter===f} onClick={()=>{setFilter(f);setSelected(null)}}><strong>{f==='all'?counts.total:counts[f]}</strong><span>{label(f)}</span></button>)}</div><p>จำนวนผู้มีเหตุการณ์อาจซ้ำกับสถานะการสอบ ไม่ถือเป็นการทุจริต</p><div className="filters"><button type="button" onClick={()=>setRows(old=>simulateMonitorStep(old))}>จำลองความคืบหน้า</button><button type="button" onClick={()=>{setRows(demoMonitorRows());setFilter('all');setSearch('');setSelected(null)}}>เริ่มจำลองใหม่</button></div></section>
 <section className="exam-manager-section"><h2>รายชื่อนักเรียน · {visible.length}/{counts.total}</h2><label>ค้นหาชื่อหรือเลขที่<input value={search} onChange={e=>{setSearch(e.target.value);setSelected(null)}}/></label>
 <label>กรองสถานะ<select aria-label="กรองสถานะ" value={filter} onChange={e=>{setFilter(e.target.value as MonitorFilter);setSelected(null)}}>{filters.map(f=><option key={f} value={f}>{label(f)}</option>)}</select></label>
 <div className="exam-monitor-list">{visible.map(r=><article key={r.id} className="exam-monitor-card"><div className="exam-monitor-row"><strong>เลขที่ {r.no} · {r.name}</strong><span className="exam-monitor-state" data-state={r.status}>{MONITOR_LABELS[r.status]}</span></div><p>ตอบแล้ว {r.answered}/{r.total} ข้อ</p><progress aria-label={'ความคืบหน้าของ '+r.name} value={r.answered} max={r.total}/><small>อัปเดตจำลอง {fmt(r.lastSeen)} · เหตุการณ์ให้ตรวจสอบ {reviewSignals(r)}</small><button type="button" aria-expanded={selected===r.id} onClick={()=>setSelected(old=>old===r.id?null:r.id)}>ดูเหตุการณ์ {r.name}</button>{detail?.id===r.id&&<section className="exam-monitor-detail" aria-label={'เหตุการณ์ '+r.name}><h3>ประวัติเหตุการณ์</h3>{r.events.length?<ol>{r.events.map((e,i)=><li key={i}>{fmt(e.at)} · {eventLabels[e.kind]}</li>)}</ol>:<p>ไม่พบเหตุการณ์ในข้อมูลจำลอง</p>}<small>ให้ครูพิจารณาบริบทก่อนสรุป ไม่มีการตัดคะแนน</small></section>}</article>)}</div>{!visible.length&&<p role="status">ไม่พบรายการตามตัวกรอง</p>}</section>
 <footer>ไม่เชื่อมฐานข้อมูล ไม่มีการบันทึกคะแนน ไม่มีการควบคุมอุปกรณ์นักเรียน</footer>
 </main>
}
