'use client';
import {useState,useRef} from 'react';
import {reviewExamEntries,parseExamEntry,type ExamPrevious,type ExamDraft} from '../../lib/exam-entry';
type Person={id:string;name:string;no?:number;previous:ExamPrevious};
type SaveResult={id:string;state:'saved'|'sync'|'failed'};
export default function ExamScoreEntry({people,max,title,scope,blocked,onSave}:{people:Person[];max:number;title:string;scope:string;blocked:boolean;onSave:(entries:{id:string;score:number;previous:ExamPrevious}[])=>Promise<SaveResult[]>}){
 const [drafts,setDrafts]=useState<Record<string,ExamDraft>>({}),[search,setSearch]=useState(''),[review,setReview]=useState(false),[message,setMessage]=useState(''),[results,setResults]=useState<SaveResult[]>([]);
 const lock=useRef(false);
 const current=new Map(people.map(p=>[p.id,p.previous]));
 const entries=reviewExamEntries(Object.values(drafts),current,max);
 const ready=entries.flatMap(r=>r.state==='ready'?[{id:r.id,score:r.score!,previous:r.previous}]:[]);
 const invalid=entries.some(r=>r.state==='invalid'||r.state==='stale');
 const visible=people.filter(p=>[p.id,p.name,String(p.no??'')].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 async function save(list:typeof ready){
  if(lock.current||blocked||!list.length||list.length>50)return;
  if(!window.confirm(scope+' · '+title+' · ยืนยันบันทึก '+list.length+' คน? คะแนนเดิมที่ต่างจะถูกแก้ไขพร้อมประวัติ'))return;
  lock.current=true;setMessage('กำลังบันทึก…');
  try{const next=await onSave(list);setResults(next);setDrafts(old=>Object.fromEntries(Object.entries(old).filter(([id])=>!next.some(r=>r.id===id&&r.state!=='failed'))));setReview(false);setMessage('บันทึกแล้ว '+next.filter(r=>r.state!=='failed').length+'/'+list.length+' คน · ซิงก์ไม่สำเร็จ '+next.filter(r=>r.state==='sync').length+' คน · ไม่สำเร็จ '+next.filter(r=>r.state==='failed').length+' คน (ตรวจสอบคะแนนก่อนลองอีกครั้ง)')}catch{setMessage('บันทึกไม่ได้ กรุณาตรวจสอบคะแนนบนเซิร์ฟเวอร์ก่อนลองใหม่')}finally{lock.current=false}
 }
 return <section className="panel"><h2>กรอกคะแนน · {title}</h2><p>{scope} · เต็ม {max} คะแนน · {people.length} คน</p><p>ช่องกรอกว่าง = ไม่เปลี่ยนคะแนนเดิม · กรอก 0 เมื่อตั้งใจให้ 0 · ไม่มีการบันทึกอัตโนมัติ</p><label>ค้นหาเลขที่ / ชื่อ / รหัส<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
 <div className="score-table-scroll" tabIndex={0} role="region" aria-label="ตารางกรอกคะแนนสอบ"><table className="sakura-score-table"><thead><tr><th>เลขที่</th><th>นักเรียน</th><th>คะแนนเดิม</th><th>คะแนนใหม่</th><th>สถานะ</th></tr></thead><tbody>{visible.map(p=>{
 const draft=drafts[p.id],entry=entries.find(r=>r.id===p.id),parsed=parseExamEntry(draft?.raw??'',max);
 return <tr key={p.id}><td>{p.no??'—'}</td><td>{p.name}<small>{p.id}</small></td><td>{p.previous?.score??'—'}</td><td><input aria-label={'คะแนนใหม่ '+p.id} inputMode="decimal" maxLength={24} value={draft?.raw??''} disabled={blocked} onChange={e=>{const raw=e.target.value;setReview(false);setDrafts(old=>({...old,[p.id]:{id:p.id,raw,previous:old[p.id]?old[p.id].previous:p.previous}}))}} style={{width:84}}/></td><td>{entry?.state==='stale'?<><small>ข้อมูลเปลี่ยนแล้ว</small><button type="button" disabled={blocked} onClick={()=>{setReview(false);setDrafts(old=>{const next={...old};delete next[p.id];return next})}}>โหลดใหม่</button></>:parsed.state==='invalid'?'คะแนนไม่ถูกต้อง':entry?.state==='ready'?<button type="button" disabled={blocked} onClick={()=>void save(ready.filter(r=>r.id===p.id))}>บันทึกคนนี้</button>:entry?.state==='same'?'คะแนนตรงกัน':results.find(r=>r.id===p.id)?.state==='sync'?'บันทึกแล้ว · รอซิงก์':results.find(r=>r.id===p.id)?.state==='saved'?'บันทึกแล้ว':'—'}</td></tr>
 })}</tbody></table></div>
 <p>มีคะแนนใหม่ {ready.length} รายการ{invalid?' · มีรายการไม่ถูกต้องหรือข้อมูลเปลี่ยนแล้ว':''}</p><div className="filters"><button type="button" disabled={blocked||invalid||!ready.length||ready.length>50} onClick={()=>setReview(true)}>ตรวจสอบก่อนบันทึกทั้งหมด</button><button type="button" disabled={blocked||!Object.keys(drafts).length} onClick={()=>{if(window.confirm('ล้างคะแนนที่ยังไม่ได้บันทึกทั้งหมด?')){setDrafts({});setReview(false)}}}>ล้างฉบับร่าง</button></div>
 {ready.length>50&&<small>บันทึกได้ไม่เกิน 50 คนต่อครั้ง กรุณาแบ่งชุดหรือบันทึกรายคน</small>}
 {review&&<div><h3>ยืนยันรายการที่จะบันทึก</h3><p>คะแนนเดิมที่ไม่ตรงกันจะถูกแก้ไขและเก็บประวัติ</p><div className="score-table-scroll"><table><thead><tr><th>รหัส</th><th>เดิม</th><th>ใหม่</th></tr></thead><tbody>{ready.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.previous?.score??'—'}</td><td>{r.score}</td></tr>)}</tbody></table></div><button type="button" className="primary" disabled={blocked||invalid||!ready.length||ready.length>50} onClick={()=>void save(ready)}>ยืนยันบันทึก {ready.length} คน</button></div>}
 <p role="status">{message}</p></section>
}
