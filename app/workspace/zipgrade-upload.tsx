'use client';
import {useRef,useState} from 'react';
import {parseExamCsv} from '../../lib/exam-import-preview';
import {matchesExamPeriod} from '../../lib/exam-entry';
import {zipMetadata,normalizeZipRoom,type ZipExamTarget,type ZipFile,type ZipRoster} from '../../lib/zipgrade-import';
import ZipGradePreview from './zipgrade-preview';
import type {ZipWriteEntry,ZipWriteReceipt} from '../../lib/zipgrade-staging-write';
import type {ExamPrevious} from '../../lib/exam-entry';

export default function ZipGradeUpload({target,ready,numberingReady,roster,busy,writeEnabled,onApply}:{target:Omit<ZipExamTarget,'period'>;ready:boolean;numberingReady:boolean;roster:(ZipRoster&{previous:ExamPrevious})[];busy:boolean;writeEnabled:boolean;onApply:(target:ZipExamTarget,entries:ZipWriteEntry[],onProgress:(rows:ZipWriteReceipt[])=>void)=>Promise<ZipWriteReceipt[]>}){
 const [file,setFile]=useState<ZipFile|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[generation,setGeneration]=useState(0);
 const request=useRef(0);
 const period=matchesExamPeriod(target.title,'midterm')?'midterm':matchesExamPeriod(target.title,'final')?'final':null;
 async function read(input:File){
  const version=++request.current;setFile(null);setError('');setLoading(true);setGeneration(version);
  try{
   if(!input.name.toLowerCase().endsWith('.csv')||input.size>2_000_000)throw Error('เลือกไฟล์ CSV ไม่เกิน 2 MB');
   const parsed=parseExamCsv(await input.text());zipMetadata(parsed);
   if(request.current===version)setFile(parsed);
  }catch(e){if(request.current===version)setError(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}
  finally{if(request.current===version)setLoading(false)}
 }
 if(!period)return null;
 return <details className="panel checking-tools"><summary>ZipGrade · นำเข้าและตรวจคะแนนสอบ (ตรวจสอบก่อนบันทึก)</summary>
 <p>เลือกไฟล์ CSV จาก ZipGrade เพื่อตรวจคะแนนของงาน {target.title} · ห้อง {target.room} · คะแนนเต็ม {target.max} ข้อมูลอยู่ในหน้านี้จนกว่าจะเปลี่ยนงานหรือปิดหน้า การบันทึกทดสอบปิดเป็นค่าเริ่มต้น และไม่รองรับ Production</p>
 {!ready&&<p role="status">รอข้อมูลรายวิชา รายชื่อ และคะแนนจากเซิร์ฟเวอร์ก่อน</p>}
 {!normalizeZipRoom(target.room)&&<p role="alert">รหัสห้องไม่อยู่ในรูปแบบที่รองรับ เช่น 2/2</p>}
 <label>ไฟล์ ZipGrade CSV<input type="file" accept=".csv,text/csv" disabled={busy||!ready||loading||!normalizeZipRoom(target.room)} onChange={e=>{const next=e.target.files?.[0];e.target.value='';if(next)void read(next)}}/></label>
 {loading&&<p role="status">กำลังตรวจไฟล์</p>}{error&&<p role="alert">{error}</p>}
 {file&&<button disabled={busy} type="button" onClick={()=>{request.current++;setFile(null);setError('');setLoading(false)}}>ล้างไฟล์</button>}
 {file&&<ZipGradePreview key={generation} ready={ready} busy={busy} writeEnabled={writeEnabled} onApply={onApply} file={file} room={target.room} roster={roster} targetMax={target.max} numberingReady={numberingReady} target={{...target,period}}/>}
 </details>
}
