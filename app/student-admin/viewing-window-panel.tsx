'use client';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import type {User} from 'firebase/auth';
import {bangkokInput,parseBangkokDate} from '../../lib/work-tracking';
import {studentAdminAuth} from './student-admin-auth';
type Status={state:'open'|'scheduled'|'closed';opensAt:number|null;closesAt:number|null};
export default function ViewingWindowPanel({user,inWorkspace=false}:{user:User;inWorkspace?:boolean}){
 const [status,setStatus]=useState<Status|null>(null),[opens,setOpens]=useState(''),[closes,setCloses]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 useEffect(()=>{const c=new AbortController();fetch('/api/student/viewing-window',{cache:'no-store',signal:c.signal}).then(async r=>{if(!r.ok)throw Error();const data=await r.json() as Status;setStatus(data);setOpens(bangkokInput(data.opensAt));setCloses(bangkokInput(data.closesAt));}).catch(()=>{if(!c.signal.aborted)setMessage('โหลดการตั้งค่าไม่ได้')});return()=>c.abort()},[]);
 async function save(action:'schedule'|'close'){
  if(lock.current||!status)return;
  let body:object={action};
  try{if(action==='schedule'){const opensAt=parseBangkokDate(opens),closesAt=parseBangkokDate(closes);if(opensAt===null||closesAt===null||closesAt<=opensAt||closesAt<=Date.now()||closesAt-opensAt>31*86400000)throw Error();body={action,opensAt,closesAt}}}catch{setMessage('ระบุช่วงเวลาให้ถูกต้อง ไม่เกิน 31 วัน และวันปิดต้องอยู่ในอนาคต');return}
  if(!window.confirm(action==='close'?'ปิดช่วงเวลาเผยแพร่ทันที?':'บันทึกช่วงเวลาเผยแพร่สำหรับนักเรียนทั้งโรงเรียน?'))return;
  lock.current=true;setBusy(true);setMessage('');
  try{const token=await user.getIdToken();if(studentAdminAuth().currentUser?.uid!==user.uid)throw Error();const r=await fetch('/api/student/viewing-window',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});if(r.status===403){setMessage('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลในการตั้งเวลาทั้งโรงเรียน');return}if(!r.ok||studentAdminAuth().currentUser?.uid!==user.uid)throw Error();const data=await r.json() as Status;setStatus(data);setOpens(bangkokInput(data.opensAt));setCloses(bangkokInput(data.closesAt));setMessage('บันทึกการตั้งค่าแล้ว');}catch{setMessage('บันทึกไม่ได้ กรุณาโหลดหน้าตรวจสอบอีกครั้ง')}finally{lock.current=false;setBusy(false)}
 }
 return <section className={inWorkspace?"panel":undefined}><h2>ช่วงเวลาเปิด–ปิดการดูคะแนน</h2><p>ตั้งค่ากลางทั้งโรงเรียน · เวลาไทย · {process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE==='preview'?'ทดลองเฉพาะ Staging':'ประกาศเวลาเผยแพร่ · ยังไม่เปิดดูคะแนนรายบุคคล'}</p><p role="status">{status?status.state==='open'?'อยู่ในช่วงเปิด':status.state==='scheduled'?'รอถึงเวลาเปิด':'ปิดอยู่':'กำลังโหลดการตั้งค่า'}</p><form className={inWorkspace?"teaching-form":undefined} onSubmit={(e:FormEvent)=>{e.preventDefault();void save('schedule')}}><label>วันเวลาเปิด<input type="datetime-local" required value={opens} onChange={e=>setOpens(e.target.value)} disabled={busy||!status}/></label><label>วันเวลาปิด<input type="datetime-local" required value={closes} onChange={e=>setCloses(e.target.value)} disabled={busy||!status}/></label><button className={inWorkspace?"primary":undefined} disabled={busy||!status}>บันทึกช่วงเวลา</button><button type="button" disabled={busy||!status} onClick={()=>void save('close')}>ปิดทันที</button></form><p role="status">{message}</p></section>
}
