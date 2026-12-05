'use client';
import {useRef,useState} from 'react';
import {parseScoreCsv,parseScoreCells,previewScoreFile,type ScoreFile} from '../../lib/score-file-import';
import {matchesExamPeriod,type ExamPrevious} from '../../lib/exam-entry';
import type {ZipExamTarget,ZipRoster} from '../../lib/zipgrade-import';
import {ZIP_IMPORT_LIMIT,type ZipWriteEntry,type ZipWriteReceipt} from '../../lib/zipgrade-staging-write';

export default function ScoreFileUpload({target,ready,numberingReady,roster,busy,writeEnabled,onApply}:{target:Omit<ZipExamTarget,'period'>;ready:boolean;numberingReady:boolean;roster:(ZipRoster&{previous:ExamPrevious})[];busy:boolean;writeEnabled:boolean;onApply:(target:ZipExamTarget,entries:ZipWriteEntry[],onProgress:(rows:ZipWriteReceipt[])=>void)=>Promise<ZipWriteReceipt[]>}){
 const [file,setFile]=useState<ScoreFile|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[idCol,setIdCol]=useState(-1),[scoreCol,setScoreCol]=useState(-1),[mode,setMode]=useState<'id'|'roll'>('id'),[confirmed,setConfirmed]=useState(false);
 const [selection,setSelection]=useState<{key:string;ids:string[]}>({key:'',ids:[]}),[receipts,setReceipts]=useState<ZipWriteReceipt[]>([]),[attempted,setAttempted]=useState(false),[notice,setNotice]=useState('');
 const request=useRef(0),applying=useRef(false);
 const period=matchesExamPeriod(target.title,'midterm')?'midterm':matchesExamPeriod(target.title,'final')?'final':null;
 function reset(){setConfirmed(false);setSelection({key:'',ids:[]});setNotice('')}
 async function read(input:File){
  const version=++request.current;setFile(null);setError('');setLoading(true);setAttempted(false);setReceipts([]);reset();setIdCol(-1);setScoreCol(-1);
  try{
   if(input.size>2*1024*1024)throw Error('ไฟล์ต้องไม่เกิน 2 MB');
   let parsed:ScoreFile;
   if(input.name.toLowerCase().endsWith('.csv'))parsed=parseScoreCsv(await input.text());
   else if(input.name.toLowerCase().endsWith('.xlsx')){
    const {Workbook}=await import('exceljs');const workbook=new Workbook();await workbook.xlsx.load(await input.arrayBuffer());
    const sheet=workbook.worksheets[0];
    if(workbook.worksheets.length!==1||!sheet||sheet.rowCount>1501||sheet.columnCount>100)throw Error('ใช้แผ่นงานเดียว ไม่เกิน 1,500 แถวและ 100 คอลัมน์');
    parsed=parseScoreCells(Array.from({length:sheet.rowCount},(_,i)=>Array.from({length:sheet.columnCount},(_,j)=>sheet.getRow(i+1).getCell(j+1).value)));
   }else throw Error('รองรับ CSV และ XLSX เท่านั้น');
   if(version===request.current)setFile(parsed);
  }catch(e){if(version===request.current)setError(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}
  finally{if(version===request.current)setLoading(false)}
 }
 let preview:ReturnType<typeof previewScoreFile>|null=null,previewError='';
 if(file&&confirmed&&ready)try{preview=previewScoreFile({file,idCol,scoreCol,mode,roster,max:target.max,numberingReady,confirmed})}catch(e){previewError=e instanceof Error?e.message:'ตรวจไฟล์ไม่ได้'}
 const key=preview?JSON.stringify([target,file,idCol,scoreCol,mode,preview,roster.map(r=>[r.id,r.previous])]):'';
 const selected=key&&selection.key===key?selection.ids:[];
 const canChange=!busy&&!loading&&!attempted;
 async function apply(){
  if(!preview||!key||!ready||busy||!writeEnabled||attempted||applying.current||!selected.length||selected.length>ZIP_IMPORT_LIMIT)return;
  if(!window.confirm('ยืนยันบันทึกทดสอบ '+selected.length+' คน · '+target.title+' · ห้อง '+target.room+'?'))return;
  applying.current=true;setAttempted(true);setNotice('');
  try{
   const entries=selected.map(id=>{
    const row=preview!.results.find(r=>r.id===id),member=roster.find(r=>r.id===id);
    if(!row||!member||!['proposed','conflict'].includes(row.state)||row.proposed===null)throw Error('ข้อมูลเปลี่ยน กรุณาตรวจใหม่');
    return {id,score:row.proposed,previous:member.previous};
   });
   const result=await onApply({...target,period},entries,setReceipts);
   setReceipts(result);setNotice(result.some(r=>r.state!=='saved')?'หยุดนำเข้า · โหลดคะแนนล่าสุดแล้วเลือกไฟล์ใหม่':result.some(r=>r.state==='saved'&&r.projection==='pending')?'บันทึกครบ · ใช้ปุ่มซิงก์คะแนนงานนี้ซ้ำ':'บันทึกคะแนนครบ');
  }catch(e){setNotice(e instanceof Error?e.message:'ยืนยันผลไม่ได้ กรุณาตรวจคะแนนล่าสุด')}
  finally{applying.current=false}
 }
 return <details className="panel checking-tools"><summary>นำเข้าคะแนนจากไฟล์ · Excel / CSV</summary>
 <p>งาน {target.title} · ห้อง {target.room} · คะแนนเต็ม {target.max} · ใช้คะแนนตามไฟล์โดยไม่แปลงสัดส่วน รองรับไฟล์ที่ส่งออกจากโปรแกรมอื่นเมื่อเลือกคอลัมน์ได้</p>
 <p>เลือกไฟล์ของห้องนี้เท่านั้น โดยเฉพาะเมื่อจับคู่ด้วยเลขที่ · รหัสที่มีศูนย์นำหน้าให้เก็บเป็นข้อความ · คะแนนว่างไม่ใช่ศูนย์</p>
 <label>ไฟล์คะแนน<input type="file" accept=".csv,.xlsx" disabled={busy||loading||!ready} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/></label>
 {loading&&<p role="status">กำลังอ่านไฟล์</p>}{error&&<p role="alert">{error}</p>}
 {file&&<><label>จับคู่ด้วย<select disabled={!canChange} value={mode} onChange={e=>{setMode(e.target.value==='roll'?'roll':'id');reset()}}><option value="id">รหัสนักเรียน 5 หลัก</option><option value="roll">เลขที่ในห้องเรียน</option></select></label>
 <label>คอลัมน์รหัส/เลขที่<select disabled={!canChange} value={idCol} onChange={e=>{setIdCol(Number(e.target.value));reset()}}><option value={-1}>เลือกคอลัมน์</option>{file.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
 <label>คอลัมน์คะแนน<select disabled={!canChange} value={scoreCol} onChange={e=>{setScoreCol(Number(e.target.value));reset()}}><option value={-1}>เลือกคอลัมน์</option>{file.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
 <label><input type="checkbox" checked={confirmed} disabled={!canChange||idCol<0||scoreCol<0||idCol===scoreCol||(mode==='roll'&&!numberingReady)} onChange={e=>{setConfirmed(e.target.checked);setSelection({key:'',ids:[]})}}/> ยืนยันว่าไฟล์เป็นของวิชา งาน และห้องนี้ และเลือกคอลัมน์ถูกต้อง</label></>}
 {previewError&&<p role="alert">{previewError}</p>}
 {preview&&<><p>คะแนนใหม่ {preview.results.filter(r=>r.state==='proposed').length} · ต่างจากเดิม {preview.results.filter(r=>r.state==='conflict').length} · จับคู่ไม่ได้/นอกห้อง {preview.unmatched}</p>
 <button type="button" disabled={!canChange} onClick={()=>setSelection({key,ids:[...new Set([...selected,...preview!.results.filter(r=>r.state==='proposed').map(r=>r.id)])]})}>เลือกคะแนนใหม่ทั้งหมด</button>
 <button type="button" disabled={!canChange} onClick={()=>setSelection({key,ids:[]})}>ล้างรายการที่เลือก</button>
 <div className="score-table-scroll"><table className="sakura-score-table"><thead><tr><th>เลือก</th><th>รหัส / ชื่อ</th><th>เดิม</th><th>เสนอ</th><th>ผลตรวจ</th></tr></thead><tbody>{preview.results.map(r=><tr key={r.id}><td>{['proposed','conflict'].includes(r.state)&&<input type="checkbox" aria-label={'เลือก '+r.id} disabled={!canChange} checked={selected.includes(r.id)} onChange={e=>setSelection({key,ids:e.target.checked?[...new Set([...selected,r.id])]:selected.filter(id=>id!==r.id)})}/>}</td><td>{r.id} · {roster.find(x=>x.id===r.id)?.name}</td><td>{r.previous??'—'}</td><td>{r.proposed??'—'}</td><td>{{proposed:'คะแนนใหม่',same:'ตรงกัน',conflict:'ต่างจากเดิม',missing:'ไม่มีคะแนน',invalid:'ไม่ถูกต้อง',duplicate:'ซ้ำ'}[r.state]}</td></tr>)}</tbody></table></div>
 {writeEnabled?<button type="button" className="primary" disabled={!canChange||!ready||!selected.length||selected.length>ZIP_IMPORT_LIMIT} onClick={()=>void apply()}>ยืนยันบันทึกทดสอบ {selected.length} คน</button>:<p>ตรวจไฟล์เท่านั้น · การบันทึกปิดใน Production</p>}
 </>}
 {receipts.length>0&&<ul>{receipts.map(r=><li key={r.id}>{r.id} · {r.state==='saved'?(r.projection==='pending'?'บันทึกแล้ว · รอซิงก์':'บันทึกแล้ว'):r.state==='not-attempted'?'ยังไม่ส่ง':'ยืนยันผลไม่ได้'}</li>)}</ul>}
 <p role="status">{notice}</p></details>
}
