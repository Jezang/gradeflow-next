'use client';
import {useRef,useState} from 'react';
import {MAX_CSV_BYTES,parseScoreCsv,mapScoreRows,previewScoreImport,type ParsedScoreFile,type RosterRow,type SubmissionRow} from '../../lib/v1-score-import-preview';
type Props={title:string;scope:string;targetMax:number;roster:RosterRow[];submissions:SubmissionRow[];ready:boolean};
const labels:Record<string,string>={'invalid-id':'รหัสไม่ถูกต้อง','duplicate-id':'รหัสซ้ำ','unknown-or-inactive-id':'ไม่มีรายชื่อหรือถูกถอน','blank-score':'ช่องว่าง — ข้าม','invalid-score':'คะแนนไม่ถูกต้อง','unchanged':'คะแนนเท่าเดิม','existing-record-requires-confirmation':'มีคะแนนเดิม — ต้องยืนยัน'};
export default function ScoreImportPreview({title,scope,targetMax,roster,submissions,ready}:Props){
 const [file,setFile]=useState<ParsedScoreFile|null>(null),[idCol,setIdCol]=useState(-1),[scoreCol,setScoreCol]=useState(-1),[sourceMax,setSourceMax]=useState(String(targetMax)),[allowUpdates,setAllowUpdates]=useState(false),[error,setError]=useState('');
 const revision=useRef(0);
 async function read(f:File|undefined){
  const request=++revision.current;setFile(null);setIdCol(-1);setScoreCol(-1);setError('');setAllowUpdates(false);
  if(!f)return;
  try{
   if(!/\.(csv|xlsx)$/i.test(f.name)||f.size>MAX_CSV_BYTES)throw Error('รองรับ CSV / XLSX ไม่เกิน 2 MB');
   const bytes=await f.arrayBuffer();
   const parsed:ParsedScoreFile=/\.xlsx$/i.test(f.name)?await (await import('../../lib/v1-score-xlsx-browser.mjs')).parseXlsx(bytes):parseScoreCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(revision.current!==request)return;
   setFile(parsed);
   setIdCol(parsed.header.findIndex(x=>/^(id|student[ _]?id|student[ _]?code|รหัสนักเรียน)$/i.test(x.trim())));
   setScoreCol(parsed.header.findIndex(x=>/^(score|points|คะแนน)$/i.test(x.trim())));
  }catch(e){if(revision.current===request)setError(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}
 }
 let preview:ReturnType<typeof previewScoreImport>|null=null,previewError='';
 if(file&&ready&&idCol>=0&&scoreCol>=0&&sourceMax.trim()){
  try{preview=previewScoreImport({rows:mapScoreRows(file,idCol,scoreCol),roster,submissions,targetMax,sourceMax:Number(sourceMax),allowUpdates})}
  catch{previewError='ตรวจการจับคู่คอลัมน์และคะแนนเต็ม'}
 }
 return <details className="panel checking-tools"><summary>นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)</summary>
 <p>RELEASE HOLD — ยังไม่บันทึกคะแนนและไม่ซิงก์ Student Portal</p><p>{scope} · {title} · {targetMax} คะแนน</p>
 {!ready&&<p role="status">รอข้อมูลรายชื่อและคะแนนที่ยืนยันจากเซิร์ฟเวอร์</p>}
 <label>เลือกไฟล์ CSV / ZipGrade (UTF-8) หรือ XLSX<input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={!ready} onChange={e=>{void read(e.target.files?.[0]);e.target.value=''}}/></label>
 {error&&<p role="alert">{error}</p>}
 {file&&<><div className="filters"><label>คอลัมน์รหัส<select value={idCol} onChange={e=>setIdCol(Number(e.target.value))}><option value={-1}>เลือก</option>{file.header.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label><label>คอลัมน์คะแนน<select value={scoreCol} onChange={e=>setScoreCol(Number(e.target.value))}><option value={-1}>เลือก</option>{file.header.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label><label>คะแนนเต็มในไฟล์<input type="number" min="0.01" step="any" value={sourceMax} onChange={e=>setSourceMax(e.target.value)}/></label></div>
 <label><input type="checkbox" checked={allowUpdates} onChange={e=>setAllowUpdates(e.target.checked)}/> แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)</label>
 {previewError&&<p role="alert">{previewError}</p>}
 {preview&&<><p role="status">รายการที่เสนอ {preview.proposedChanges} · ข้อผิดพลาด {preview.errors} · ยังไม่เขียนฐานข้อมูล</p><div className="score-table-scroll" role="region" aria-label="ตัวอย่างนำเข้าคะแนน" tabIndex={0}><table className="sakura-score-table"><thead><tr><th>รายการ</th><th>รหัส</th><th>คะแนนเดิม</th><th>คะแนนใหม่</th><th>สถานะ</th></tr></thead><tbody>{preview.rows.map((r,i)=><tr key={i}><td>{r.row}</td><td>{r.id}</td><td>{submissions.find(s=>s.id===r.id)?.score??'—'}</td><td>{r.score??'—'}</td><td>{r.reason?labels[r.reason]??r.reason:r.status==='update'?'แก้ไข (ตัวอย่าง)':'เพิ่ม (ตัวอย่าง)'}</td></tr>)}</tbody></table></div></>}
 <button type="button" onClick={()=>{revision.current++;setFile(null);setAllowUpdates(false);setError('')}}>ล้างตัวอย่าง</button></>}
 <small>XLSX: ใช้ชีตแรกและรหัสนักเรียนแบบข้อความ · Atomic Save ยังไม่เปิดใช้</small></details>
}
