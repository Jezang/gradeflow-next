'use client';
import {useEffect,useState} from 'react';
type Status={state:'open'|'scheduled'|'closed';opensAt:number|null;closesAt:number|null};
const format=(n:number)=>new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(n);
export default function ViewingWindowNotice(){
 const [status,setStatus]=useState<Status|null>(null);
 useEffect(()=>{const c=new AbortController();const refresh=()=>fetch('/api/student/viewing-window',{cache:'no-store',signal:c.signal}).then(async r=>{if(!r.ok)throw Error();const data=await r.json();if(!c.signal.aborted)setStatus(data);}).catch(()=>{if(!c.signal.aborted)setStatus(null)});void refresh();const timer=window.setInterval(refresh,15000);return()=>{c.abort();window.clearInterval(timer)}},[]);
 return <section className="student-window-card"><h2>เวลาเผยแพร่คะแนน</h2><span className="student-window-status" data-state={status?.state??'closed'} role="status">{status?.state==='open'?'อยู่ในช่วงเปิด':status?.state==='scheduled'?'รอเปิด':'ยังไม่เปิด'}</span>{status?.opensAt!=null&&<div className="student-window-row"><small>เปิด</small><strong>{format(status.opensAt)}</strong></div>}{status?.closesAt!=null&&<div className="student-window-row"><small>ปิด</small><strong>{format(status.closesAt)}</strong></div>}<small>{process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE==='preview'?'ข้อมูลทดสอบ':'ประกาศช่วงเวลาของโรงเรียน'}</small></section>
}
