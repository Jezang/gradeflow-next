'use client';
import {useRef,useState} from 'react';
import {firebaseServices} from '../../lib/firebase';
import type {LiveSheet} from '../../lib/sheet-live-preview';
import {buildReviewDraft,restoreReviewDraft,reviewDraftMaxBytes,buildSyncMemory,readSyncMemory,buildReviewHistory,previewReviewRecovery,decideTwoWay,suggestColumnMappings,type ReviewRow,type SyncMemory,type ReviewHistory} from '../../lib/sheet-two-way';
import type {Workbook,Worksheet} from 'exceljs';
import type {advisorPreview} from '../../lib/advisor-preview';
import {planSheetGradeSync,reviewSheetMatches,sheetScoreColumns,type SyncDirection,type SheetGrade,type SheetColumn} from '../../lib/sheet-grade-sync';
type Report=ReturnType<typeof advisorPreview>;
type Snapshot={name:string;columns:SheetColumn[];rows:{row:number;name:string;studentId?:string}[];read:(row:number,column:number)=>{value:unknown;formula:boolean}};
const hasFormula=(value:unknown)=>!!value&&typeof value==='object'&&('formula' in value||'sharedFormula' in value);
function readTab(sheet:Worksheet):Snapshot{
 if(sheet.rowCount>2000||sheet.columnCount>100)throw Error('ไฟล์เกินขอบเขต 2,000 แถว / 100 คอลัมน์');
 const headers=Array.from({length:4},(_,r)=>Array.from({length:sheet.columnCount},(_,c)=>{
  const value=sheet.getCell(r+1,c+1).value;
  return typeof value==='string'||typeof value==='number'?value:null;
 }));
 const rows:{row:number;name:string;studentId?:string}[]=[];
 const withIds=headers[0][2]==='รหัสนักเรียน';
 const blocked=new Set<number>();
 for(let c=4;c<=sheet.columnCount;c++)if(hasFormula(sheet.getCell(4,c).value))blocked.add(c);
 for(let r=5;r<=sheet.rowCount;r++){
  const number=sheet.getCell(r,1).value,name=sheet.getCell(r,2).value,id=withIds?sheet.getCell(r,3).value:null;
  if((number===null||number==='')&&(name===null||name==='')&&(id===null||id===''))continue;
  if(typeof name!=='string'||!name.trim()||(!withIds&&!/^\d+$/.test(String(number??'').trim()))||(withIds&&(typeof id!=='string'||!(/^[A-Za-z0-9_-]{1,60}$/).test(id))))throw Error('พบแถวที่ไม่ใช่รายชื่อนักเรียนที่แถว '+r+' กรุณาใช้สำเนาที่มีเฉพาะตารางคะแนน');
  rows.push({row:r,name,...(withIds?{studentId:String(id)}:{})});
  for(let c=4;c<=sheet.columnCount;c++)if(hasFormula(sheet.getCell(r,c).value))blocked.add(c);
 }
 if(!rows.length||rows.length>500)throw Error('ต้องมีรายชื่อนักเรียน 1–500 คน');
 return {name:sheet.name,rows,columns:sheetScoreColumns(headers,[...blocked]),read:(r,c)=>{const value=sheet.getCell(r,c).value;return {value,formula:hasFormula(value)}}};
}
function letter(n:number){let out='';while(n){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26)}return out}
const stateLabel={protected:'สูตร (ไม่แก้ไข)',invalid:'ข้อมูลไม่ถูกต้อง',same:'ตรงกัน',conflict:'คะแนนต่างกัน ต้องตรวจสอบ',reviewImport:'เสนอให้นำเข้า',reviewExport:'เสนอให้ส่งออก',skip:'ข้าม'};
export default function SheetSyncPreview({report,courseId}:{report:Report;courseId:string}){
 const [book,setBook]=useState<Workbook|null>(null),[tabs,setTabs]=useState<string[]>([]),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[fileName,setFileName]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [work,setWork]=useState(''),[column,setColumn]=useState(''),[direction,setDirection]=useState<SyncDirection|'both'>('both'),[confirmed,setConfirmed]=useState(false),[plan,setPlan]=useState<ReturnType<typeof planSheetGradeSync>|null>(null);
 const [twoWay,setTwoWay]=useState<{studentId:string;row:number;webScore:number|null;sheetScore:unknown;state:ReturnType<typeof decideTwoWay>['state'];proposed?:number}[]|null>(null);
 const [manual,setManual]=useState<Record<string,number>>({});
 const [reviewFilter,setReviewFilter]=useState<'all'|'changes'|'conflict'|'blocked'|'same'>('all');
 const [conflictChoices,setConflictChoices]=useState<Record<string,'web'|'sheet'>>({});
 const lock=useRef(false);
 const historyRef=useRef<ReviewHistory[]>([]);
 const [recovery,setRecovery]=useState<{source:typeof twoWay;result:ReturnType<typeof previewReviewRecovery>}|null>(null);
 const [memory,setMemory]=useState<{scope:string;values:SyncMemory}|null>(null);
 const draftContextRef=useRef<null|((override?:{scope:string;values:SyncMemory}|null)=>{scope:string;rows:ReviewRow[];max:number})>(null);
 function reset(){setPlan(null);setTwoWay(null);setMemory(null);setConfirmed(false);setManual({})}
 async function load(file:File){
  if(lock.current)return;
  lock.current=true;setBusy(true);setBook(null);setSnapshot(null);setTabs([]);setFileName('');reset();setWork('');setColumn('');setStatus('กำลังอ่านไฟล์บนอุปกรณ์');
  try{
   if(!/\.xlsx$/i.test(file.name)||file.size>8*1024*1024)throw Error('รองรับไฟล์ XLSX ไม่เกิน 8 MB');
   const {Workbook}=await import('exceljs');
   const wb=new Workbook();await wb.xlsx.load(await file.arrayBuffer());
   const names=wb.worksheets.filter(s=>s.state==='visible').map(s=>s.name);
   if(!names.length)throw Error('ไม่พบแท็บที่แสดงอยู่');
   setBook(wb);setTabs(names);setFileName(file.name);setStatus('เลือกแท็บที่จะตรวจสอบ');
  }catch(e){setStatus(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}
  finally{lock.current=false;setBusy(false)}
 }
 async function loadLive(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setBook(null);setSnapshot(null);setTabs([]);setFileName('');reset();setWork('');setColumn('');setStatus('กำลังอ่านชีตนำร่อง…');
  try{
   const auth=firebaseServices().auth,user=auth.currentUser;if(!user)throw Error('กรุณาเข้าสู่ระบบ');
   const bearer=await user.getIdToken();
   const res=await fetch('/api/sheets/pilot-preview',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify({courseId}),cache:'no-store',signal:AbortSignal.timeout(30000)});
   if(!res.ok||auth.currentUser?.uid!==user.uid)throw Error('ยังไม่ได้เปิดหรือกำหนดชีตนำร่องสำหรับรายวิชานี้');
   const live:LiveSheet=await res.json();
   if(auth.currentUser?.uid!==user.uid)throw Error('บัญชีเปลี่ยน');
   setSnapshot({name:live.name,columns:live.columns,rows:live.rows.map(({row,name,studentId})=>({row,name,studentId})),read:(r,c)=>live.rows.find(x=>x.row===r)?.cells[c-1]??{value:null,formula:true}});
   setFileName('Google Sheets · '+live.name);setStatus('อ่านข้อมูลสำเร็จ · ไม่เขียนคะแนน · '+live.warnings.join(' · '));
  }catch(e){setStatus(e instanceof Error?e.message:'อ่านชีตไม่ได้')}finally{lock.current=false;setBusy(false)}
 }
 function chooseTab(name:string){
  setSnapshot(null);setColumn('');reset();setStatus('');
  if(!name||!book)return;
  try{const s=book.getWorksheet(name);if(!s||s.state!=='visible')throw Error('ไม่พบแท็บ');
   const data=readTab(s);setSnapshot(data);setStatus('พบ '+data.rows.length+' รายชื่อ และ '+data.columns.length+' คอลัมน์คะแนนที่ไม่พบสูตรในช่วงตรวจสอบ');
  }catch(e){setStatus(e instanceof Error?e.message:'ตรวจแท็บไม่ได้')}
 }
 let review:ReturnType<typeof reviewSheetMatches>|null=null,matchError='';
 if(snapshot){try{review=reviewSheetMatches(report.students.map(s=>({studentId:s.id,name:s.name})),snapshot.rows,manual)}catch(e){matchError=e instanceof Error?e.message:'จับคู่ไม่ได้'}}
 const matches=review?.complete?review.matches:null;
 const suggestions=snapshot?suggestColumnMappings(report.works,snapshot.columns):[];
 const suggested=suggestions.find(s=>s.workId===work)?.suggested;
 const w=report.works.find(x=>x.id===work),c=snapshot?.columns.find(x=>String(x.column)===column);
 function compare(){
  setPlan(null);setTwoWay(null);setMemory(null);setReviewFilter('all');setConflictChoices({});
  if(!snapshot||!matches||!confirmed||!w||!c)return;
  try{
   const rows:SheetGrade[]=snapshot.rows.map(s=>{const cell=snapshot.read(s.row,c.column);return {...s,...cell}});
   const web=report.students.map(s=>{const cell=s.cells.find(x=>x.workId===w.id);if(!cell)throw Error('ข้อมูลเว็บไม่ครบ');return {studentId:s.id,name:s.name,score:cell.score,submitted:cell.state!=='missing'}});
   if(direction==='both'){
    // Reuse the existing complete roster and identity validation before proposing any changes.
    const checked=planSheetGradeSync({direction:'import',webMax:w.maxScore,sheetMax:c.maxScore,web,sheet:rows,matches});
    setTwoWay(checked.map(row=>({...row,...decideTwoWay({web:row.webScore,sheet:row.sheetScore,webSubmitted:web.find(x=>x.studentId===row.studentId)!.submitted,formula:row.state==='protected',max:w.maxScore})})));
   }else setPlan(planSheetGradeSync({direction,webMax:w.maxScore,sheetMax:c.maxScore,web,sheet:rows,matches}));setStatus('เปรียบเทียบสำเร็จ · ไม่มีการบันทึกคะแนน');
  }catch(e){setStatus(e instanceof Error?e.message:'เปรียบเทียบไม่ได้')}
 }
 function currentDraftContext(override:{scope:string;values:SyncMemory}|null=memory){
  if(busy||!twoWay||direction!=='both'||!snapshot||!matches||!confirmed||!w||!c||w.maxScore!==c.maxScore)throw Error('กรุณายืนยันรายชื่อและเปรียบเทียบคะแนนล่าสุดก่อน');
  const auth=firebaseServices().auth,user=auth.currentUser;if(!user)throw Error('กรุณาเข้าสู่ระบบ');
  const sheet=snapshot.rows.map(s=>({...s,...snapshot.read(s.row,c.column)}));
  const web=report.students.map(s=>{const cell=s.cells.find(x=>x.workId===w.id);if(!cell)throw Error('ข้อมูลเว็บไม่ครบ');return {studentId:s.id,name:s.name,score:cell.score,submitted:cell.state!=='missing'}});
  const checked=planSheetGradeSync({direction:'import',webMax:w.maxScore,sheetMax:c.maxScore,web,sheet,matches});
  const roster=matches.map(m=>[m.studentId,m.row,m.name,m.sheetName]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
  const scope=JSON.stringify([auth.app.options.projectId,user.uid,courseId,w.id,w.title,w.maxScore,fileName,snapshot.name,c.column,c.label,roster]);
  if(override&&override.scope!==scope)throw Error('ความจำคะแนนไม่ตรงกับขอบเขตปัจจุบัน กรุณาเปรียบเทียบใหม่');
  const rows=checked.map(row=>({...row,...decideTwoWay({web:row.webScore,sheet:row.sheetScore,webSubmitted:web.find(x=>x.studentId===row.studentId)!.submitted,formula:row.state==='protected',max:w.maxScore,baseline:override?.values.get(row.studentId)})}));
  return {scope,rows,max:w.maxScore};
 }
 draftContextRef.current=currentDraftContext;
 function saveDraft(){
  try{
   const current=currentDraftContext();
   const raw=buildReviewDraft(current.scope,twoWay??[],conflictChoices);
   restoreReviewDraft(raw,current.scope,current.rows);
   const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='gradeflow-sync-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setStatus('ดาวน์โหลดฉบับร่างแล้ว · เก็บไฟล์คะแนนไว้ในพื้นที่ส่วนตัว');
  }catch(e){setStatus(e instanceof Error?e.message:'บันทึกฉบับร่างไม่ได้')}
 }
 async function loadDraft(file:File){
  try{
   if(!/\.json$/i.test(file.name)||file.size>reviewDraftMaxBytes)throw Error('รองรับไฟล์ฉบับร่าง JSON ไม่เกิน 256 KB');
   const initial=currentDraftContext();
   const raw=await file.text();
   const current=draftContextRef.current?.();
   if(!current||initial.scope!==current.scope)throw Error('ขอบเขตการตรวจเปลี่ยนระหว่างอ่านไฟล์');
   const choices=restoreReviewDraft(raw,current.scope,current.rows);
   setTwoWay(current.rows);setConflictChoices(choices);setReviewFilter('all');setStatus('กู้คืนฉบับร่าง '+Object.keys(choices).length+' รายการ · ยังไม่มีการเขียนคะแนน');
  }catch(e){setStatus(e instanceof Error?e.message:'กู้คืนฉบับร่างไม่ได้')}
 }
 function saveMemory(){
  try{
   const current=currentDraftContext(null);
   if(!window.confirm('ยืนยันว่าใช้รายงานเว็บและไฟล์คะแนนล่าสุดจากห้องเดียวกันแล้วหรือไม่? ระบบจะบันทึกเฉพาะคะแนนตัวเลขที่ตรงกัน ไม่รวมคะแนนขัดแย้ง'))return;
   const raw=buildSyncMemory(current.scope,current.max,current.rows,true);
   const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='gradeflow-sync-memory.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setStatus('สร้างไฟล์ความจำคะแนนแล้ว · เก็บไว้ในพื้นที่ส่วนตัว');
  }catch(e){setStatus(e instanceof Error?e.message:'บันทึกความจำคะแนนไม่ได้')}
 }
 async function loadMemory(file:File){
  try{
   if(!/\.json$/i.test(file.name)||file.size>reviewDraftMaxBytes)throw Error('รองรับไฟล์ JSON ไม่เกิน 256 KB');
   const initial=currentDraftContext(null);
   const raw=await file.text();
   const current=draftContextRef.current?.(null);
   if(!current||current.scope!==initial.scope)throw Error('ขอบเขตเปลี่ยนระหว่างอ่านไฟล์');
   const values=readSyncMemory(raw,current.scope,current.max,current.rows);
   if(!window.confirm('ยืนยันว่าเป็นไฟล์ความจำคะแนนที่บันทึกจากข้อมูลล่าสุดครั้งก่อนของรายวิชานี้? ผลเป็นคำแนะนำเท่านั้น'))return;
   const next={scope:current.scope,values};
   const reviewed=draftContextRef.current?.(next);
   if(!reviewed)throw Error('ไม่พบผลตรวจล่าสุด');
   setMemory(next);setTwoWay(reviewed.rows);setConflictChoices({});setReviewFilter('all');
   setStatus('ใช้ความจำคะแนน '+values.size+' คน · เปรียบเทียบสามทางแล้ว · ยังไม่เขียนคะแนน');
  }catch(e){setStatus(e instanceof Error?e.message:'เปิดความจำคะแนนไม่ได้')}
 }
 function clearMemory(){
  try{const current=currentDraftContext(null);setMemory(null);setTwoWay(current.rows);setConflictChoices({});setReviewFilter('all');setStatus('ยกเลิกความจำคะแนนแล้ว · ใช้การเปรียบเทียบรอบแรก')}
  catch(e){setStatus(e instanceof Error?e.message:'ยกเลิกความจำคะแนนไม่ได้')}
 }
 function exportReviewHistory(){
  try{
   const current=currentDraftContext();
   const recordedAt=new Date().toISOString();
   const values=memory?.values;
   const displayed=buildReviewHistory(current.scope,current.max,twoWay??[],conflictChoices,values,recordedAt);
   const latest=buildReviewHistory(current.scope,current.max,current.rows,conflictChoices,values,recordedAt);
   if(JSON.stringify(displayed.entries)!==JSON.stringify(latest.entries))throw Error('ข้อมูลที่แสดงเปลี่ยนแล้ว กรุณาเปรียบเทียบใหม่ก่อนบันทึกประวัติ');
   if(!window.confirm('บันทึกประวัติการตรวจคะแนนรอบนี้เป็นไฟล์ส่วนตัว? รายการทั้งหมดเป็นข้อเสนอ ยังไม่ได้เขียนคะแนน'))return;
   // Keep only the current scope, at most ten snapshots and a bounded file size.
   const entries=[...historyRef.current.filter(item=>item.scope===current.scope).slice(-9),latest];
   let raw=JSON.stringify({version:1,kind:'gradeflow-sync-review-journal',writeStatus:'not-written',records:entries});
   while(entries.length>1&&new TextEncoder().encode(raw).length>reviewDraftMaxBytes){
    entries.shift();raw=JSON.stringify({version:1,kind:'gradeflow-sync-review-journal',writeStatus:'not-written',records:entries});
   }
   if(new TextEncoder().encode(raw).length>reviewDraftMaxBytes)throw Error('ประวัติเกินขนาดกำหนด');
   const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='gradeflow-sync-history-'+recordedAt.replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   historyRef.current=entries;
   setStatus('สร้างไฟล์ประวัติการตรวจ '+entries.length+' รอบ · ไม่ได้เขียนคะแนน');
  }catch(e){setStatus(e instanceof Error?e.message:'บันทึกประวัติไม่ได้')}
 }
 async function loadRecovery(file:File){
  setRecovery(null);
  try{
   if(!/\.json$/i.test(file.name)||file.size>reviewDraftMaxBytes)throw Error('รองรับไฟล์ประวัติ JSON ไม่เกิน 256 KB');
   const initial=currentDraftContext(null);
   const raw=await file.text();
   const current=draftContextRef.current?.(null);
   if(!current||initial.scope!==current.scope)throw Error('ขอบเขตเปลี่ยนระหว่างอ่านไฟล์');
   if(JSON.stringify(initial.rows)!==JSON.stringify(current.rows))throw Error('คะแนนเปลี่ยนระหว่างอ่านไฟล์ กรุณาตรวจใหม่');
   const result=previewReviewRecovery(raw,current.scope,current.max,current.rows);
   setRecovery({source:twoWay,result});
   setStatus('ตรวจแผนย้อนคะแนน '+result.rows.length+' รายการ · ไม่ได้ย้อนหรือเขียนคะแนน');
  }catch(e){setStatus(e instanceof Error?e.message:'ตรวจแผนย้อนคะแนนไม่ได้')}
 }
 const recoveryView=recovery?.source===twoWay?recovery?.result:null;
 const visibleTwoWay=twoWay?.filter(row=>reviewFilter==='all'||(reviewFilter==='changes'&&['toWeb','toSheet'].includes(row.state))||(reviewFilter==='blocked'&&['invalid','protected','clearReview'].includes(row.state))||row.state===reviewFilter)??[];
 const conflicts=twoWay?.filter(row=>row.state==='conflict')??[];
 const resolved=conflicts.filter(row=>conflictChoices[row.studentId]!==undefined).length;
 return <details className="panel checking-tools"><summary>Sakura Smart Sync · ทดลองซิงก์สองทาง</summary>
 <p>ดาวน์โหลด Google Sheets เป็น Microsoft Excel (.xlsx) แล้วเลือกไฟล์ที่นี่ ระบบอ่านบนอุปกรณ์เท่านั้น หรืออ่านชีตนำร่องที่กำหนดไว้ใน Preview เท่านั้น · ไม่เขียนข้อมูลจริง · การเปรียบเทียบสองทางรอบแรกไม่มีประวัติซิงก์ จึงไม่เลือกคะแนนที่ต่างกันให้เอง รองรับหัวตาราง 4 แถว ชื่อในคอลัมน์ B และรายชื่อเริ่มแถว 5 · ไฟล์ต้นแบบใหม่ตรวจรหัสในคอลัมน์ C เพิ่มเติม</p>
 {process.env.NEXT_PUBLIC_VERCEL_ENV==='preview'&&<button type="button" disabled={busy} onClick={()=>void loadLive()}>อ่าน Google Sheets นำร่อง (อ่านอย่างเดียว)</button>}
 <label>ไฟล์คะแนน<input type="file" accept=".xlsx" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f)}}/></label>
 {fileName&&<small>{fileName}</small>}
 {book&&<label>แท็บคะแนน<select value={snapshot?.name??''} onChange={e=>chooseTab(e.target.value)}><option value="">เลือกแท็บ</option>{tabs.map(t=><option key={t}>{t}</option>)}</select></label>}
 {snapshot&&<><p>{matchError||'จับคู่แล้ว '+(review?.matches.length??0)+' / '+report.students.length+' คน · รายชื่อในไฟล์ '+snapshot.rows.length+' คน'}</p>
 {review&&<><div className="score-table-scroll"><table><thead><tr><th>รหัสในเว็บ</th><th>ชื่อในเว็บ</th><th>ชื่อในไฟล์ / แถว</th></tr></thead><tbody>{review.matches.map(m=><tr key={m.studentId}><td>{m.studentId}</td><td>{m.name}</td><td>{m.sheetName} · {m.row}{manual[m.studentId]!==undefined&&<button type="button" onClick={()=>{setManual(old=>{const next={...old};delete next[m.studentId];return next});setConfirmed(false);setPlan(null);setTwoWay(null)}}>ยกเลิกการจับคู่</button>}</td></tr>)}</tbody></table></div>
 {review.unresolved.length>0&&<><p role="alert">ยังไม่ตรง {review.unresolved.length} คน · ตรวจชื่อและเลือกแถวของนักเรียนคนเดียวกันเท่านั้น</p>{review.unresolved.map(s=><label key={s.studentId}>{s.name} ({s.studentId})<select value="" onChange={e=>{if(!e.target.value)return;setManual(old=>({...old,[s.studentId]:Number(e.target.value)}));setConfirmed(false);setPlan(null);setTwoWay(null)}}><option value="">เลือกชื่อในไฟล์</option>{review.unused.filter(r=>r.studentId===undefined||r.studentId===s.studentId).map(r=><option key={r.row} value={r.row}>{r.name} · แถว {r.row}</option>)}</select></label>)}</>}
 {review.unused.length>0&&<p>แถวในไฟล์ที่ยังไม่จับคู่: {review.unused.map(r=>r.row+' '+r.name).join(' · ')}</p>}
 {snapshot.rows.length!==report.students.length&&<p role="alert">จำนวนรายชื่อไม่เท่ากัน กรุณาตรวจห้องและแท็บคะแนน</p>}
 {matches&&<label><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setPlan(null);setTwoWay(null)}}/> ตรวจยืนยันรายชื่อทั้งสองฝั่งและขอบเขตห้องนี้แล้ว</label>}</>}
 <div className="filters">
 <label>งานใน GradeFlow<select value={work} onChange={e=>{setWork(e.target.value);setPlan(null);setTwoWay(null)}}><option value="">เลือกงาน</option>{report.works.map(x=><option key={x.id} value={x.id}>{x.title} ({x.maxScore})</option>)}</select></label>
 <label>คอลัมน์คะแนนในไฟล์<select value={column} onChange={e=>{setColumn(e.target.value);setPlan(null);setTwoWay(null)}}><option value="">เลือกคอลัมน์</option>{snapshot.columns.map(x=><option key={x.column} value={x.column}>{letter(x.column)} · {x.label} ({x.maxScore})</option>)}</select></label>
 {suggested!==null&&suggested!==undefined&&<button type="button" onClick={()=>{setColumn(String(suggested));setPlan(null);setTwoWay(null)}}>ใช้คอลัมน์ที่แนะนำ {letter(suggested)}</button>}
 <label>ทิศทาง<select value={direction} onChange={e=>{setDirection(e.target.value as SyncDirection|'both');setPlan(null);setTwoWay(null)}}><option value="both">สองทาง · ตรวจตัวอย่าง</option><option value="import">จากชีตเข้าเว็บ</option><option value="export">จากเว็บไปชีต</option></select></label>
 <button type="button" className="primary" disabled={!confirmed||!matches||!w||!c||w.maxScore!==c.maxScore} onClick={compare}>ตรวจตัวอย่างคะแนน</button>
 </div>{w&&c&&w.maxScore!==c.maxScore&&<p role="alert">คะแนนเต็มไม่ตรงกัน รุ่นแรกยังไม่แปลงสัดส่วน</p>}</>}
 <p role="status" aria-live="polite">{status}</p>
 {twoWay&&<><h3>ผลตรวจซิงก์สองทาง · ไม่มีการเขียนคะแนน</h3>
 <p>ตรงกัน {twoWay.filter(x=>x.state==='same').length} · เข้าเว็บ {twoWay.filter(x=>x.state==='toWeb').length} · ไปชีต {twoWay.filter(x=>x.state==='toSheet').length} · ขัดแย้ง {conflicts.length} · ป้องกัน/ตรวจสอบ {twoWay.filter(x=>['invalid','protected','clearReview'].includes(x.state)).length}</p>
 <div className="filters"><label>กรองผลเปรียบเทียบ<select value={reviewFilter} onChange={e=>setReviewFilter(e.target.value as typeof reviewFilter)}><option value="all">ทั้งหมด</option><option value="changes">เสนอเปลี่ยนคะแนน</option><option value="conflict">คะแนนขัดแย้ง</option><option value="blocked">ป้องกัน / ตรวจสอบ</option><option value="same">คะแนนตรงกัน</option></select></label><small>แสดง {visibleTwoWay.length}/{twoWay.length} คน · เลือกแล้ว {resolved}/{conflicts.length} รายการขัดแย้ง</small></div>
 <div className="score-table-scroll"><table><thead><tr><th>รหัส</th><th>แถว</th><th>เว็บ</th><th>ชีต</th><th>ผลตรวจ</th><th>เลือกคะแนน (ฉบับร่าง)</th></tr></thead><tbody>{visibleTwoWay.map(x=><tr key={x.studentId}><td>{x.studentId}</td><td>{x.row}</td><td>{x.webScore??'—'}</td><td>{typeof x.sheetScore==='number'||typeof x.sheetScore==='string'?String(x.sheetScore)||'—':'—'}</td><td>{({same:'ตรงกัน',toWeb:'เสนอเข้าเว็บ',toSheet:'เสนอไปชีต',conflict:'รอครูเลือก',protected:'ป้องกันสูตร',invalid:'ข้อมูลไม่ถูกต้อง',clearReview:'ตรวจสอบช่องว่าง'})[x.state]}</td><td>{x.state==='conflict'?<select aria-label={'เลือกคะแนนสำหรับ '+x.studentId} value={conflictChoices[x.studentId]??''} onChange={e=>{const choice=e.target.value;setConflictChoices(old=>{const next={...old};if(choice==='web'||choice==='sheet')next[x.studentId]=choice;else delete next[x.studentId];return next})}}><option value="">ยังไม่เลือก</option><option value="web">ใช้คะแนนเว็บ ({x.webScore??'—'})</option><option value="sheet">ใช้คะแนนชีต ({typeof x.sheetScore==='number'?x.sheetScore:'—'})</option></select>:'—'}</td></tr>)}</tbody></table></div>
 {visibleTwoWay.length===0&&<p>ไม่พบรายการในตัวกรองนี้</p>}
 <div className="filters"><button type="button" disabled={busy} onClick={saveMemory}>บันทึกความจำคะแนนที่ตรงกัน</button><label>เปิดไฟล์ความจำคะแนน<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadMemory(file)}}/></label>{memory&&<button type="button" onClick={clearMemory}>ยกเลิกความจำคะแนน</button>}</div>
 <small>{memory?'ใช้ความจำคะแนน '+memory.values.size+' คน · รายการที่ไม่มีความจำใช้การเปรียบเทียบรอบแรก':'ยังไม่มีความจำคะแนน · เก็บเฉพาะคะแนนตัวเลขที่ตรงกันและครูยืนยัน ไม่รวมช่องว่างหรือคะแนนขัดแย้ง'} · ใช้ไฟล์ชื่อเดิมและแท็บเดิม · เมื่อเปรียบเทียบใหม่ให้เปิดไฟล์ความจำอีกครั้ง · ไม่ใช่หลักฐานว่าซิงก์สำเร็จ</small>
 <div className="filters"><button type="button" disabled={busy||resolved===0} onClick={saveDraft}>ดาวน์โหลดฉบับร่าง</button><label>เปิดฉบับร่างเดิม<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadDraft(file)}}/></label></div>
 <div className="filters"><button type="button" disabled={busy} onClick={exportReviewHistory}>บันทึกและดาวน์โหลดประวัติการตรวจ</button></div>
 <small>ประวัติบันทึกวันเวลาจากอุปกรณ์ คะแนนที่ตรวจพบ คะแนนร่วมเดิม และข้อเสนอเปลี่ยนคะแนน · สูงสุด 10 รอบในหน้าที่เปิดอยู่และขอบเขตเดียวกัน (หรือน้อยกว่าตามขนาดไฟล์) · ไม่ใช่หลักฐานการเขียนคะแนน · ไม่เก็บ Cloud หรืออัตโนมัติ</small>
 <details className="academic-fold"><summary>Undo &amp; Recovery · ทดลองตรวจแผนย้อนคะแนน</summary>
 <p>เปิดไฟล์ประวัติการตรวจรอบก่อนเพื่อเทียบกับคะแนนในรายงานและไฟล์ล่าสุด ระบบใช้รอบสุดท้ายในไฟล์เท่านั้น · ไฟล์นี้ไม่ยืนยันว่าเคยซิงก์สำเร็จ จึงไม่มีปุ่มย้อนคะแนนจริง</p>
 <label>เปิดไฟล์ประวัติ<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadRecovery(file)}}/></label>
 {recoveryView&&<><p>ประวัติรอบ {new Date(recoveryView.recordedAt).toLocaleString('th-TH')} · เข้าเงื่อนไขเบื้องต้น {recoveryView.rows.filter(x=>x.state==='candidate').length} / {recoveryView.rows.length} รายการ</p>
 <div className="score-table-scroll"><table><thead><tr><th>รหัส</th><th>ปลายทาง</th><th>ก่อนเสนอ</th><th>ที่เสนอ</th><th>ปัจจุบัน</th><th>ผลตรวจ</th></tr></thead><tbody>{recoveryView.rows.map(x=><tr key={x.studentId}><td>{x.studentId}</td><td>{x.destination==='web'?'GradeFlow':'Sheets'}</td><td>{x.before??'—'}</td><td>{x.proposed}</td><td>{x.current??'—'}</td><td>{({candidate:'เข้าเงื่อนไขจำลอง · ไม่ยืนยันการเขียน',unchanged:'ตรงคะแนนก่อนเสนอ',changed:'ข้อมูลต่างจากข้อเสนอ · ห้ามย้อน',blocked:'ป้องกัน / ข้อมูลไม่ถูกต้อง',blankReview:'ช่องเดิมว่าง · ต้องตรวจสอบ'})[x.state]}</td></tr>)}</tbody></table></div>
 {recoveryView.rows.length===0&&<p>ไม่พบข้อเสนอเปลี่ยนคะแนนในประวัติรอบนี้</p>}<button type="button" onClick={()=>setRecovery(null)}>ปิดแผนทดลอง</button></>}
 <small>ทุกผลเป็นการตรวจจากข้อมูลที่โหลดไว้ ไม่ใช่การยืนยันสถานะล่าสุดบนเซิร์ฟเวอร์ · การย้อนจริงต้องใช้บันทึกการเขียนที่เชื่อถือได้และตรวจ revision อีกครั้ง</small></details>
 <small>ไฟล์ฉบับร่างมีข้อมูลนักเรียนและคะแนน โปรดเก็บในพื้นที่ส่วนตัว · โหลดไฟล์คะแนนล่าสุด จับคู่รายชื่อ และเปรียบเทียบก่อนเปิดฉบับร่าง · ระบบตรวจบัญชี รายวิชา งาน รายชื่อ แถว และคะแนนที่เลือกก่อนกู้คืน · คะแนน 0 ไม่ใช่ช่องว่าง · ไฟล์ความจำและฉบับร่างไม่ใช่สิทธิ์เขียนคะแนนจริง</small></>}

 {plan&&<><p>เสนอเปลี่ยน {plan.filter(x=>x.state==='reviewImport'||x.state==='reviewExport').length} · คะแนนต่าง {plan.filter(x=>x.state==='conflict').length} · ไม่ถูกต้อง {plan.filter(x=>x.state==='invalid').length} · ตรงกัน {plan.filter(x=>x.state==='same').length}</p><div className="score-table-scroll"><table><thead><tr><th>รหัส</th><th>แถว</th><th>เว็บ</th><th>ชีต</th><th>ผลตรวจ</th></tr></thead><tbody>{plan.map(x=><tr key={x.studentId}><td>{x.studentId}</td><td>{x.row}</td><td>{x.webScore??'—'}</td><td>{typeof x.sheetScore==='number'||typeof x.sheetScore==='string'?String(x.sheetScore)||'—':'—'}</td><td>{stateLabel[x.state]}</td></tr>)}</tbody></table></div><small>ตัวอย่างเท่านั้น ไม่สามารถยืนยันเขียนคะแนนได้ในรุ่นนี้ · ใช้ไฟล์ล่าสุดและโหลดรายงานเว็บใหม่ก่อนเปรียบเทียบ</small></>}
 </details>
}
