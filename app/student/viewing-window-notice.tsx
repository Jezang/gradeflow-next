'use client';
import {useEffect,useState} from 'react';
type Status={state:'open'|'scheduled'|'closed';opensAt:number|null;closesAt:number|null};
const format=(n:number)=>new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(n);
export default function ViewingWindowNotice(){
 const [status,setStatus]=useState<Status|null>(null);
 useEffect(()=>{const c=new AbortController();const refresh=()=>fetch('/api/student/viewing-window',{cache:'no-store',signal:c.signal}).then(async r=>{if(!r.ok)throw Error();setStatus(await r.json());}).catch(()=>{if(!c.signal.aborted)setStatus(null)});void refresh();const timer=window.setInterval(refresh,30000);return()=>{c.abort();window.clearInterval(timer)}},[]);
 return <section><h2>เวลาเผยแพร่คะแนน (ทดลอง)</h2><p role="status">{status?.state==='open'?'อยู่ในช่วงเปิด':status?.state==='scheduled'?'รอถึงเวลาเปิด':'ยังไม่เปิด'}</p>{status?.opensAt!=null&&<p>เปิด {format(status.opensAt)}</p>}{status?.closesAt!=null&&<p>ปิด {format(status.closesAt)}</p>}<small>ข้อมูลคะแนนใน Preview เป็นข้อมูลสมมติ ไม่ใช่คะแนนจริง</small></section>
}
