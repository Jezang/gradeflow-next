'use client';
import {useState,useRef} from 'react';
import type {ExamPrevious} from '../../lib/exam-entry';
import {ZIP_IMPORT_LIMIT,ZIP_WRITE_LIMIT,type ZipWriteEntry,type ZipWriteReceipt} from '../../lib/zipgrade-staging-write';
import ExamRoundingControls from './exam-rounding-controls';
import {DEFAULT_ROUNDING,validRounding,type RoundingPolicy} from '../../lib/score-rounding';
import {previewZipGrade,zipMetadata,zipReviewKey,buildScopedZipReview,validateZipExamTarget,type ZipExamTarget,type ZipFile,type ZipRoster} from '../../lib/zipgrade-import';
export default function ZipGradePreview({file,room,roster,targetMax,numberingReady,target,ready,busy,writeEnabled,onApply}:{file:ZipFile;room:string;roster:(ZipRoster&{previous:ExamPrevious})[];targetMax:number;numberingReady:boolean;target:ZipExamTarget;ready:boolean;busy:boolean;writeEnabled:boolean;onApply:(target:ZipExamTarget,entries:ZipWriteEntry[],onProgress:(rows:ZipWriteReceipt[])=>void)=>Promise<ZipWriteReceipt[]>}){
 const [mode,setMode]=useState<'roll'|'id'>('roll'),[confirmed,setConfirmed]=useState(false),[policy,setPolicy]=useState<RoundingPolicy>({...DEFAULT_ROUNDING});
 const [filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[selection,setSelection]=useState<{key:string;ids:string[]}>({key:'',ids:[]}),[notice,setNotice]=useState('');
 let meta:ReturnType<typeof zipMetadata>|null=null,preview:ReturnType<typeof previewZipGrade>|null=null,error='';
 try{meta=zipMetadata(file);validateZipExamTarget(target,room,targetMax,meta.quiz);if(confirmed)preview=previewZipGrade({file,room,mode,roster,targetMax,decimals:policy.decimals,rounding:policy.mode,threshold:policy.threshold,confirmed,numberingReady})}catch(e){error=e instanceof Error?e.message:'ตรวจไฟล์ไม่ได้'}
 const key=preview?JSON.stringify([target,zipReviewKey(preview,room,targetMax,mode,policy),roster.map(r=>[r.id,r.previous])]):'';
 const applying=useRef(false);const [receipts,setReceipts]=useState<ZipWriteReceipt[]>([]);const [attempted,setAttempted]=useState(false);
 const [importTotal,setImportTotal]=useState(0);
 const selected=key&&selection.key===key?selection.ids:[];
 const visible=preview?.results.filter(r=>(filter==='all'||(filter==='issues'&&['missing','invalid','duplicate'].includes(r.state))||r.state===filter)&&[r.id,r.no,r.name,...r.sourceNames].join(' ').toLowerCase().includes(search.trim().toLowerCase()))??[];
 function choose(id:string,checked:boolean){setSelection({key,ids:checked?[...new Set([...selected,id])]:selected.filter(x=>x!==id)});setNotice('')}
 async function apply(){
  if(!preview||!ready||busy||!writeEnabled||applying.current||attempted||mode!=='id'||!selected.length||selected.length>ZIP_IMPORT_LIMIT)return;
  if(!window.confirm('ทดสอบบันทึกคะแนน '+selected.length+' คน เฉพาะ Staging/Emulator? ตรวจรายชื่อและคะแนนแล้วเท่านั้น'))return;
  applying.current=true;setAttempted(true);setImportTotal(selected.length);setNotice('');
  try{const review=buildScopedZipReview(preview,selected,target,true);
   const entries=review.entries.map(e=>({id:e.id,score:e.proposed!,previous:roster.find(r=>r.id===e.id)!.previous}));
   const result=await onApply(target,entries,setReceipts);
   setReceipts(result);setSelection({key:'',ids:[]});
   setNotice(result.some(row=>row.state==='blocked-or-unknown')
    ?'หยุดที่ชุดที่ยืนยันผลไม่ได้ · โหลดคะแนนล่าสุดแล้วตรวจไฟล์ใหม่ก่อนยืนยันอีกครั้ง'
    :result.some(row=>row.state==='saved'&&row.projection==='pending')
     ?'บันทึกครบชุดแล้ว หากยังไม่เห็นผล ให้ซิงก์คะแนนงานนี้ซ้ำ'
     :'บันทึกคะแนนครบชุดแล้ว');
  }catch(e){setNotice(e instanceof Error?e.message:'ไม่สามารถยืนยันผลได้ กรุณาตรวจคะแนนก่อนทำซ้ำ')}finally{applying.current=false}
 }
 function downloadReview(){
  if(!preview||!key)return;
  try{
   if(!window.confirm('ยืนยันว่าตรวจชื่อและคะแนนของนักเรียน '+selected.length+' คนแล้ว? ไฟล์นี้เป็นรายการตรวจสอบเท่านั้น ไม่บันทึกคะแนน'))return;
   const review=buildScopedZipReview(preview,selected,target,true);
   const url=URL.createObjectURL(new Blob([JSON.stringify({...review,rounding:policy,idMode:mode},null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='zipgrade-'+(target.period??'work')+'-review-only.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setNotice('สร้างไฟล์ตรวจสอบ '+selected.length+' คนแล้ว · ไม่ได้เขียนคะแนน');
  }catch(e){setNotice(e instanceof Error?e.message:'สร้างไฟล์ไม่ได้')}
 }
 return <div><h3>ตรวจพบ ZipGrade Export</h3><p><strong>{target.period==='midterm'?'สอบกลางภาค':target.period==='final'?'สอบปลายภาค':'งานทั่วไป'}</strong> · {target.title} · {target.subject} · ภาคเรียน {target.term} · ห้อง {target.room}</p>{target.period&&<p>คะแนนที่เสนอเป็นคะแนนสอบของงานนี้เท่านั้น (เต็ม {targetMax}) · แม่แบบ 30/20/30/20 ให้น้ำหนักสอบกลางและปลายช่วงละ 20 คะแนน โดยคำนวณที่ Smart Grading แยกจากคะแนนเต็มงาน · คะแนนเสริมกลาง/ปลายภาคเป็นตัวเลือกใน Smart Grading ไม่ถูกนำเข้าหรือบวกใน ZipGrade</p>}{meta&&<><p>ข้อสอบ: {meta.quiz} · คะแนนเต็มต้นทาง {meta.rawMax} → ปลายทาง {targetMax}</p><p>ห้องในไฟล์: {meta.rooms.map(r=>r.room+' ('+r.count+' รายการ)').join(' · ')}</p><p>ห้องปลายทางที่เลือกใน GradeFlow: {room}</p><label>ใช้ ExternalID เป็น<select value={mode} onChange={e=>{setMode(e.target.value==='id'?'id':'roll');setConfirmed(false);setSelection({key:'',ids:[]});setNotice('')}}><option value="roll">เลขที่นักเรียน (ต้องมีทะเบียนเลขที่)</option><option value="id">รหัสนักเรียน 5 หลัก</option></select></label><ExamRoundingControls policy={policy} onChange={next=>{setPolicy(next);setConfirmed(false);setSelection({key:'',ids:[]});setNotice('')}}/><label><input type="checkbox" checked={confirmed} disabled={!!error&&!confirmed||!validRounding(policy)||(mode==='roll'&&!numberingReady)} onChange={e=>{setConfirmed(e.target.checked);setSelection({key:'',ids:[]});setNotice('')}}/> ยืนยันว่า ExternalID ตรงกับวิธีจับคู่ที่เลือกและห้องเรียนนี้เป็นปลายทางที่ถูกต้อง</label>{mode==='roll'&&!numberingReady&&<p>ต้องโหลดทะเบียนเลขที่ที่ยืนยันแล้วก่อน</p>}</>}
 {preview&&<><p>เสนอเข้า {preview.results.filter(r=>r.state==='proposed').length} · ตรงกัน {preview.results.filter(r=>r.state==='same').length} · ขัดแย้ง {preview.results.filter(r=>r.state==='conflict').length} · ไม่มีผลสอบ {preview.results.filter(r=>r.state==='missing').length} · ซ้ำ/ไม่ถูกต้อง {preview.results.filter(r=>r.state==='duplicate'||r.state==='invalid').length}</p><p>แยกออก {preview.outside} รายการของห้องอื่น · จับคู่ไม่ได้ {preview.unmatched.length} รายการ</p><div className="filters"><label>กรองผลสอบ<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">ทั้งหมด</option><option value="proposed">คะแนนใหม่</option><option value="conflict">คะแนนต่างจากเดิม</option><option value="same">คะแนนตรงกัน</option><option value="issues">ไม่มีผล / ซ้ำ / ผิดปกติ</option></select></label><label>ค้นหาเลขที่ รหัส หรือชื่อ<input value={search} onChange={e=>setSearch(e.target.value)}/></label><button type="button" onClick={()=>{setSelection({key,ids:[...new Set([...selected,...visible.filter(r=>r.state==='proposed').map(r=>r.id)])]});setNotice('')}}>เลือกคะแนนใหม่ที่แสดงทั้งหมด</button><button type="button" onClick={()=>{setSelection({key,ids:[]});setNotice('')}}>ล้างรายการที่เลือก</button></div><p>แสดง {visible.length}/{preview.results.length} คน · เลือกตรวจแล้ว {selected.length} คน · คะแนนต่างจากเดิมต้องเลือกทีละคน</p><div className="score-table-scroll"><table className="sakura-score-table"><thead><tr><th>เลือก</th><th>เลขที่ / รหัส</th><th>ชื่อ GradeFlow</th><th>ชื่อ ZipGrade</th><th>เดิม</th><th>ดิบ</th><th>หลังแปลงก่อนปัด</th><th>เสนอ</th><th>สถานะ</th></tr></thead><tbody>{visible.map(r=><tr key={r.id}><td>{r.state==='proposed'||r.state==='conflict'?<input type="checkbox" aria-label={'เลือกตรวจคะแนน '+r.id} checked={selected.includes(r.id)} onChange={e=>choose(r.id,e.target.checked)}/>:'—'}</td><td>{r.no??'—'} / {r.id}</td><td>{r.name}</td><td>{r.sourceNames.join(' / ')||'—'}</td><td>{r.previous??'—'}</td><td>{r.raw??'—'}</td><td>{r.converted===null?'—':r.converted.toLocaleString('th-TH',{maximumFractionDigits:10})}</td><td>{r.proposed??'—'}</td><td>{({proposed:'เสนอเข้า',same:'ตรงกัน',conflict:'ตรวจคะแนนเดิม',missing:'ยังไม่มีผลสอบ',invalid:'คะแนนผิดปกติ',duplicate:'ซ้ำ'})[r.state]}</td></tr>)}</tbody></table></div><button type="button" disabled={busy||!ready||!selected.length} onClick={downloadReview}>ดาวน์โหลดรายการตรวจสอบ {selected.length} คน</button>{writeEnabled&&<><p>ทดสอบบันทึกเฉพาะรหัสนักเรียน 5 หลัก · แบ่งชุดละไม่เกิน {ZIP_WRITE_LIMIT} คนโดยอัตโนมัติ · ชุดที่บันทึกแล้วจะคงอยู่หากชุดถัดไปหยุด</p><button type="button" className="primary" disabled={!ready||busy||attempted||mode!=='id'||!selected.length||selected.length>ZIP_IMPORT_LIMIT} onClick={()=>void apply()}>ยืนยันบันทึกทดสอบ {selected.length} คน</button></>}<small>ไฟล์ JSON มีรหัสและคะแนน โปรดเก็บส่วนตัว · ไม่ใช่ไฟล์นำเข้าคะแนนจริง · เมื่อข้อมูลหรือเกณฑ์เปลี่ยน รายการที่เลือกจะไม่ถูกนำไปใช้กับผลใหม่</small>{preview.unmatched.length>0&&<details><summary>รายการที่ต้องตรวจสอบเอง ({preview.unmatched.length})</summary><ul>{preview.unmatched.map((r,i)=><li key={i}>{r.external||'ไม่มี ExternalID'} · {r.name} · {r.reason}</li>)}</ul></details>}<p>ตรวจชื่อทั้งสองฝั่งก่อนใช้คะแนน · ไม่จับคู่ด้วยชื่อหรือ ZipGradeID อัตโนมัติ · การทดสอบบันทึกต้องเปิดสิทธิ์แยกและไม่ใช้ Production</p></>}
 {importTotal>0&&receipts.length>0&&<>
  <p role="status">บันทึกแล้ว {receipts.filter(row=>row.state==='saved').length}/{importTotal} คน
   {' · ยืนยันผลไม่ได้ '+receipts.filter(row=>row.state==='blocked-or-unknown').length}
   {' · ยังไม่ส่ง '+(importTotal-receipts.filter(row=>row.state!=='not-attempted').length)}</p>
  <ul>{receipts.map(row=><li key={row.id}>{row.id} · {row.state==='saved'
   ?row.projection==='pending'?'บันทึกแล้ว · รอซิงก์':'บันทึกแล้ว'
   :row.state==='not-attempted'?'ยังไม่ส่ง':'ยืนยันผลไม่ได้ · ตรวจคะแนนล่าสุด'}</li>)}</ul>
 </>}
 <p role="status">{notice}</p>
 {error&&<p role="alert">{error}</p>}</div>
}
