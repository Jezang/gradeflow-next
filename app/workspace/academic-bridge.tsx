'use client';
import {useLayoutEffect,useRef,useState} from 'react';
import {academicPreview,ACADEMIC_HEADERS,type AcademicScope,type AcademicRow} from '../../lib/academic-bridge';
import {scoreExportXlsx} from '../../lib/score-export-xlsx';
import AssessmentReview from './assessment-review';
import type {RoundingPolicy} from '../../lib/score-rounding';
type Props={scope:AcademicScope;rows:AcademicRow[];bonusEnabled:boolean;bonuses:Record<string,{mid:string;final:string}>;policy:RoundingPolicy;criteria:string};
export default function AcademicBridge(props:Props){
 let data:ReturnType<typeof academicPreview>|null=null,error='';
 try{data=academicPreview(props)}catch(e){error=e instanceof Error?e.message:'ตรวจข้อมูลไม่ได้'}
 const identity=data?JSON.stringify(data.table):null;
 const [snapshot,setSnapshot]=useState({identity,version:0});
 if(snapshot.identity!==identity)setSnapshot({identity,version:snapshot.version+1});
 return data?<><Review key={snapshot.version} scope={props.scope} data={data}/><AssessmentReview key={'assessment-'+snapshot.version} scope={props.scope} data={data}/></>:<p role="alert">Academic Bridge: {error}</p>;
}
function Review({scope,data}:{scope:AcademicScope;data:ReturnType<typeof academicPreview>}){
 const [open,setOpen]=useState(false),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false),revision=useRef(0);
 useLayoutEffect(()=>()=>{revision.current++},[]);
 async function download(){
  if(!open||!approved||lock.current)return;lock.current=true;setBusy(true);const id=revision.current;
  try{const bytes=await scoreExportXlsx(data.table);if(id!==revision.current)return;const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-academic-review.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('ส่งออกฉบับร่างแล้ว เก็บไฟล์เป็นส่วนตัว')}
  catch{if(id===revision.current)setMessage('ส่งออกไม่ได้')}finally{lock.current=false;if(id===revision.current)setBusy(false)}
 }
 return <section className="panel"><h3>Sakura Academic Bridge · เตรียมข้อมูล SGS</h3><p>{scope.term} · {scope.subject} · {scope.room} · {scope.course}</p><p>แม่แบบ 30/20/30/20 สำหรับตรวจทานและกรอกเอง ไม่ใช่ไฟล์นำเข้า SGS ทางการ · ยังไม่ได้ตรวจรูปแบบหน้าจอ SGS จริง</p><p>พร้อมตรวจทาน {data.ready}/{data.rows.length} คน · คะแนนที่ยังไม่ครบหรือข้อมูลผิดปกติจะไม่สร้างเกรดจำลอง</p><button type="button" disabled={busy} onClick={()=>{setOpen(v=>!v);setApproved(false);setMessage('')}}>{open?'ปิดตัวอย่าง':'ตรวจตัวอย่างส่งออก'}</button>
 {open&&<><div className="score-table-scroll" style={{maxHeight:360,overflow:'auto'}}><table className="sakura-score-table"><thead><tr>{ACADEMIC_HEADERS.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={String(r.cells[0])}>{r.cells.map((v,i)=><td key={i}>{v===null?'—':typeof v==='number'?v.toLocaleString('th-TH',{maximumFractionDigits:8}):v}</td>)}</tr>)}</tbody></table></div><p>แสดงคะแนนเสริมที่ใช้จริงแยกจากคะแนนเก็บและสอบ ไม่จัดสรรส่วนต่างการปัดลงหมวดใดโดยอัตโนมัติ หาก SGS มีเพียงสี่ช่อง ต้องตรวจเกณฑ์และวิธีกรอกก่อน · ไฟล์เก็บรหัสเป็นข้อความเพื่อรักษาเลขศูนย์นำหน้า · ช่องคะแนนไม่ครบเว้นว่าง ไม่ใช่ 0</p><label><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/> ตรวจรายชื่อ ขอบเขต และคะแนนแล้ว ยืนยันดาวน์โหลดฉบับร่างเท่านั้น</label><button type="button" disabled={!approved||busy} onClick={()=>void download()}>ดาวน์โหลด XLSX ฉบับตรวจทาน</button></>}<p role="status">{message}</p></section>
}
