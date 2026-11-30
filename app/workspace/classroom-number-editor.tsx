'use client';
import {useState,useRef} from 'react';
import {firebaseServices} from '../../lib/firebase';
import {parseClassroomNumbers,parseNumberSheet,type ClassroomNumber} from '../../lib/classroom-numbering';
import {parseCsv} from '../../lib/reports';
export async function fetchClassroomNumbers(uid:string,courseId:string,changes?:ClassroomNumber[],expected?:ClassroomNumber[],signal?:AbortSignal){
 const auth=firebaseServices().auth,user=auth.currentUser;if(!user||user.uid!==uid)throw Error();
 const token=await user.getIdToken();if(auth.currentUser?.uid!==uid)throw Error();
 const r=await fetch('/api/student/classroom-numbers',{method:changes?'PUT':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({courseId,...(changes?{numbers:changes,expected}: {})}),cache:'no-store',signal});
 if(r.status===409)throw Error('เลขที่ซ้ำหรือข้อมูลเปลี่ยน กรุณาโหลดใหม่และตรวจสอบเลขที่ทั้งห้อง');if(!r.ok||auth.currentUser?.uid!==uid)throw Error('อ่านหรือบันทึกเลขที่ไม่ได้ กรุณาตรวจสอบสิทธิ์');
 const data=parseClassroomNumbers((await r.json()).numbers);if(!data)throw Error();return data;
}
export default function ClassroomNumberEditor({uid,courseId,room,term,roster,numbers,onSaved}:{uid:string;courseId:string;room:string;term:string;roster:{id:string;name:string}[];numbers:ClassroomNumber[];onSaved:(rows:ClassroomNumber[])=>void}){
 const [draft,setDraft]=useState<Record<string,string>>({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const current=new Map(numbers.map(r=>[r.id,r.no]));
 const rows=roster.map(r=>({...r,raw:Object.hasOwn(draft,r.id)?draft[r.id]:String(current.get(r.id)??'')}));
 const changes=Object.entries(draft).map(([id,raw])=>({id,no:/^\d{1,3}$/.test(raw.trim())?Number(raw):NaN}));
 const parsed=parseClassroomNumbers(changes);
 async function load(file:File){if(lock.current)return;lock.current=true;setBusy(true);try{if(file.size>2*1024*1024)throw Error('ไฟล์ใหญ่เกิน 2 MB');let data:unknown[][];if(file.name.toLowerCase().endsWith('.csv'))data=parseCsv(await file.text());else if(file.name.toLowerCase().endsWith('.xlsx')){const {Workbook}=await import('exceljs');const wb=new Workbook();await wb.xlsx.load(await file.arrayBuffer());const sh=wb.worksheets[0];if(!sh||wb.worksheets.length!==1||sh.rowCount>501||sh.columnCount!==2)throw Error('ใช้แผ่นงานเดียว สองคอลัมน์ id,no');data=Array.from({length:sh.rowCount},(_,i)=>[sh.getRow(i+1).getCell(1).value,sh.getRow(i+1).getCell(2).value])}else throw Error('รองรับ XLSX / CSV');const imported=parseNumberSheet(data);if(!imported||imported.some(r=>!roster.some(s=>s.id===r.id)))throw Error('ตรวจหัวตาราง id,no รหัสนักเรียนแบบข้อความ เลขที่ซ้ำ และรายชื่อในห้อง');setDraft(Object.fromEntries(imported.map(r=>[r.id,String(r.no)])));setMessage('นำเข้าตัวอย่างแล้ว ตรวจสอบก่อนบันทึก')}catch(e){setMessage(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}finally{lock.current=false;setBusy(false)}}
 async function save(){if(lock.current||!parsed?.length||!window.confirm('บันทึกเลขที่สำหรับห้อง '+room+' ภาคเรียน '+term+'? ใช้ร่วมกันทุกวิชาของห้องนี้'))return;lock.current=true;setBusy(true);try{onSaved(await fetchClassroomNumbers(uid,courseId,parsed,numbers));setDraft({});setMessage('บันทึกเลขที่แล้ว')}catch(e){setMessage(e instanceof Error?e.message:'บันทึกไม่ได้')}finally{lock.current=false;setBusy(false)}}
 return <section className="panel"><h2>จัดการเลขที่นักเรียน</h2><p>ห้อง {room} · ภาคเรียน {term} · ใช้ร่วมกันทุกวิชา</p><p>เลขที่ 1–500 · ไฟล์ Excel/CSV หัวตาราง id,no (รหัสนักเรียนต้องเป็นข้อความ)</p><label>นำเข้าเลขที่<input type="file" accept=".xlsx,.csv" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void load(file)}}/></label><div className="score-table-scroll"><table className="sakura-score-table"><thead><tr><th>รหัส</th><th>ชื่อ</th><th>เลขที่</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.name}</td><td><input aria-label={'เลขที่ '+r.name} inputMode="numeric" maxLength={3} disabled={busy} value={r.raw} onChange={e=>setDraft(old=>({...old,[r.id]:e.target.value}))}/></td></tr>)}</tbody></table></div><button type="button" disabled={busy||!parsed?.length} className="primary" onClick={()=>void save()}>บันทึกเลขที่</button><button type="button" disabled={busy} onClick={()=>setDraft({})}>ยกเลิกการแก้ไข</button><p role="status">{message}{changes.length>0&&!parsed?' · ตรวจเลขที่ซ้ำหรือเลขที่ไม่ถูกต้อง':''}</p></section>
}
