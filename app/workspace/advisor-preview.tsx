'use client';
import {useEffect,useRef,useState} from 'react';
import {collection,getDocsFromServer,query,limit,doc,getDocFromServer,where} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {advisorPreview,confirmedRosterNumbers,type AdvisorWork} from '../../lib/advisor-preview';
import {normalizeSheetLink} from '../../lib/sheet-link';
import SheetSyncPreview from './sheet-sync-preview';
import ScoreSummary from './score-summary';
import type {ScoreSummaryRow} from '../../lib/score-summary';
import {attendanceFor} from '../../lib/work-tracking';

export default function AdvisorPreview({uid}:{uid:string}){
 const [courses,setCourses]=useState<{id:string;name:string}[]>([]),[course,setCourse]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[report,setReport]=useState<ReturnType<typeof advisorPreview>|null>(null);
 const [summaryWork,setSummaryWork]=useState(''),[summaryRows,setSummaryRows]=useState<Record<string,ScoreSummaryRow[]>>({});
 const [sheetDraft,setSheetDraft]=useState(''),[sheetSaved,setSheetSaved]=useState<{key:string;url:string}|null>(null),[sheetStatus,setSheetStatus]=useState('');
 const sheetKey=course?'gradeflow:advisor-sheet:v1:'+encodeURIComponent(uid)+':'+encodeURIComponent(course):'';
 useEffect(()=>{
  setSheetDraft('');setSheetSaved(null);setSheetStatus('');
  if(!sheetKey)return;
  try{const value=normalizeSheetLink(window.localStorage.getItem(sheetKey)||'');if(value){setSheetSaved({key:sheetKey,url:value});setSheetDraft(value)}}catch{setSheetStatus('อ่านลิงก์ที่บันทึกไว้ไม่ได้ กรุณาใส่ใหม่')}
 },[sheetKey]);
 function saveSheet(remove=false){
  if(!sheetKey||busy)return;
  try{
   const url=remove?null:normalizeSheetLink(sheetDraft);
   if(url){window.localStorage.setItem(sheetKey,url);setSheetSaved({key:sheetKey,url});setSheetDraft(url);setSheetStatus('บันทึกลิงก์สำหรับรายวิชานี้บนเบราว์เซอร์แล้ว')}
   else{window.localStorage.removeItem(sheetKey);setSheetSaved(null);setSheetDraft('');setSheetStatus('ลบลิงก์ที่บันทึกบนเบราว์เซอร์แล้ว')}
  }catch(e){setSheetStatus(e instanceof Error?e.message:'บันทึกลิงก์ไม่ได้')}
 }
 const [creatingTemplate,setCreatingTemplate]=useState(false);
 const locked=useRef(false);
 async function downloadNewSheet(){
  if(!report||!course||busy||locked.current||creatingTemplate)return;
  if(!window.confirm('สร้างไฟล์ตารางคะแนนใหม่จากรายชื่อและคะแนนที่โหลดอยู่? ไม่แก้ไขชีตเดิม'))return;
  locked.current=true;setCreatingTemplate(true);setSheetStatus('กำลังสร้างไฟล์ต้นแบบ…');
  try{
   const {db,auth}=firebaseServices();
   if(auth.currentUser?.uid!==uid)throw Error('บัญชีเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
   const profile=await getDocFromServer(doc(db,'profiles',uid));
   if(profile.metadata.hasPendingWrites||profile.data()?.role!=='super_admin'||profile.data()?.active!==true)throw Error('เฉพาะเจ้าของระบบ');
   let numbers=new Map<string,number>(),numberWarning='';
   try{
    const archive=await getDocsFromServer(query(collection(db,'legacyArchives',course,'assignments'),limit(41)));
    if(archive.size>40||archive.metadata.hasPendingWrites)throw Error('ประวัติยังไม่พร้อม');
    const history:{id:string;name:string;no:unknown}[]=[];
    for(const a of archive.docs){const rows=await getDocsFromServer(query(collection(a.ref,'students'),limit(501)));if(rows.size>500||rows.metadata.hasPendingWrites)throw Error('ประวัติยังไม่พร้อม');for(const row of rows.docs)history.push({id:row.id,name:String(row.data().name??''),no:row.data().no})}
    numbers=confirmedRosterNumbers(report.students,history);
   }catch{numberWarning=' · อ่านประวัติเลขที่ไม่ได้ จึงเว้นเลขที่ไว้'}
   if(auth.currentUser?.uid!==uid)throw Error('บัญชีเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
   const {Workbook}=await import('exceljs');const wb=new Workbook(),sheet=wb.addWorksheet('คะแนน');
   const title=courses.find(c=>c.id===course)?.name??course;
   sheet.addRow(['ที่','ชื่อ-นามสกุล','รหัสนักเรียน',...report.works.map(()=> 'คะแนนเก็บ')]);
   sheet.addRow(['','','',...report.works.map(w=>w.title)]);
   sheet.addRow(['','','',...report.works.map(()=> '')]);
   sheet.addRow(['','','',...report.works.map(w=>w.maxScore)]);
   const ordered=[...report.students].sort((a,b)=>(numbers.get(a.id)??Infinity)-(numbers.get(b.id)??Infinity)||a.name.localeCompare(b.name,'th')||a.id.localeCompare(b.id));
   for(const s of ordered){sheet.addRow([numbers.get(s.id)??'',s.name,s.id,...report.works.map(w=>{const cell=s.cells.find(c=>c.workId===w.id);return cell?.state==='graded'?cell.score:null})])}
   sheet.getColumn(1).width=9;sheet.getColumn(2).width=34;sheet.getColumn(3).width=20;sheet.getColumn(3).numFmt='@';
   for(let i=4;i<=sheet.columnCount;i++)sheet.getColumn(i).width=20;
   for(let row=1;row<=4;row++){const r=sheet.getRow(row);r.height=30;r.eachCell({includeEmpty:true},cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFECE5EF'}};cell.font={bold:true,color:{argb:'FF332D39'}};cell.alignment={vertical:'middle',horizontal:'center',wrapText:true}})}
   sheet.views=[{state:'frozen',xSplit:3,ySplit:4}];
   wb.creator='GradeFlow';wb.subject=title;
   const bytes=await wb.xlsx.writeBuffer();const url=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='GradeFlow-'+title.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,100)+'.xlsx';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   setSheetStatus('สร้างไฟล์สำเร็จ · ยืนยันเลขที่ได้ '+numbers.size+'/'+report.students.length+' คน'+numberWarning+' · เปิด Google Sheets ใหม่ แล้วนำเข้าไฟล์นี้ จากนั้นวางลิงก์กลับมาบันทึก');
  }catch(e){setSheetStatus(e instanceof Error?e.message:'สร้างไฟล์ไม่ได้')}
  finally{locked.current=false;setCreatingTemplate(false)}
 }
 async function read(action:'courses'|'report'){
  if(locked.current)return;
  locked.current=true;setBusy(true);setReport(null);setSummaryRows({});setSummaryWork('');setStatus('กำลังอ่านข้อมูลจากเซิร์ฟเวอร์…');
  try{
   const {db,auth}=firebaseServices();
   const checkOwner=async()=>{
    if(auth.currentUser?.uid!==uid)throw Error('บัญชีเปลี่ยน กรุณาเข้าสู่ระบบใหม่');
    const profile=await getDocFromServer(doc(db,'profiles',uid));
    if(profile.metadata.hasPendingWrites||profile.data()?.role!=='super_admin'||profile.data()?.active!==true)throw Error('เฉพาะเจ้าของระบบ');
   };
   await checkOwner();
   if(action==='courses'){
    setCourse('');setCourses([]);
    const docs=await getDocsFromServer(query(collection(db,'teachingAssignments'),where('active','==',true),limit(501)));
    if(docs.size>500||docs.metadata.hasPendingWrites)throw Error('ข้อมูลรายวิชาเกินขีดจำกัดหรือยังไม่พร้อม');
    setCourses(docs.docs.map(d=>({id:d.id,name:[d.data().subjectId,d.data().roomId,d.data().termId].join(' · ')})));
    setStatus('เลือกรายวิชาและห้องที่ต้องการจำลอง');
   }else{
    if(!courses.some(c=>c.id===course))throw Error('กรุณาเลือกรายวิชา');
    const base=doc(db,'teachingAssignments',course);
    const selected=await getDocFromServer(base);
    if(selected.metadata.hasPendingWrites||selected.data()?.active!==true)throw Error('รายวิชาไม่เปิดใช้งาน');
    const [roster,works]=await Promise.all([
     getDocsFromServer(query(collection(base,'roster'),limit(501))),
     getDocsFromServer(query(collection(base,'work'),where('active','==',true),limit(41)))
    ]);
    if(roster.size>500||works.size>40||roster.metadata.hasPendingWrites||works.metadata.hasPendingWrites)throw Error('ข้อมูลยังไม่พร้อม หรือเกินขีดจำกัด 500 นักเรียน / 40 งาน');
    const assignments:AdvisorWork[]=[];
    const activeRoster=roster.docs.filter(r=>r.data().active===true).map(r=>({id:r.id,name:String(r.data().name)}));
    let numbers=new Map<string,number>();
    try{const archive=await getDocsFromServer(query(collection(db,'legacyArchives',course,'assignments'),limit(41)));if(archive.size>40||archive.metadata.hasPendingWrites)throw Error();const history:{id:string;name:string;no:unknown}[]=[];for(const a of archive.docs){const rs=await getDocsFromServer(query(collection(a.ref,'students'),limit(501)));if(rs.size>500||rs.metadata.hasPendingWrites)throw Error();for(const row of rs.docs)history.push({id:row.id,name:String(row.data().name??''),no:row.data().no})}numbers=confirmedRosterNumbers(activeRoster,history)}catch{/* No confirmed number: score-only copy remains disabled. */}
    const summaries:Record<string,ScoreSummaryRow[]>={};
    for(const w of works.docs){
     const records=await getDocsFromServer(query(collection(w.ref,'submissions'),limit(501)));
     if(records.size>500||records.metadata.hasPendingWrites)throw Error('ข้อมูลคะแนนยังไม่พร้อมหรือเกินขีดจำกัด');
     const attendance=await getDocsFromServer(query(collection(w.ref,'attendance'),limit(501)));
     if(attendance.size>500||attendance.metadata.hasPendingWrites)throw Error('สถานะลา/ขาดยังไม่พร้อม');
     const manual=new Map(attendance.docs.map(r=>[r.id,r.data().status]));
     const byId=new Map(records.docs.map(r=>[r.id,r.data()]));
     summaries[w.id]=activeRoster.map(r=>{const rec=byId.get(r.id),legacy=rec?.auditId?null:rec?.legacy?.status;return {...r,no:numbers.get(r.id),submitted:rec?.submitted===true,score:rec?.submitted===true&&typeof rec.score==='number'?rec.score:null,attendance:attendanceFor(rec?.submitted===true,manual.get(r.id),legacy)}});
     const d=w.data();
     assignments.push({id:w.id,title:String(d.title),maxScore:d.maxScore,active:d.active,records:records.docs.map(r=>({id:r.id,score:r.data().score,submitted:r.data().submitted}))});
    }
    const result=advisorPreview(roster.docs.map(r=>({id:r.id,name:String(r.data().name),active:r.data().active})),assignments);
    await checkOwner();
    setSummaryRows(summaries);setSummaryWork(result.works[0]?.id??'');setReport(result);setStatus('อ่านข้อมูลสำเร็จ · ไม่ได้แก้ไขคะแนนหรือเผยแพร่รายงาน');
   }
  }catch(e){setReport(null);setStatus(e instanceof Error?e.message:'อ่านข้อมูลไม่ได้')}
  finally{locked.current=false;setBusy(false)}
 }
 return <section className="panel">
  <small>ADVISOR PORTAL · OWNER PREVIEW</small>
  <h2>ตัวอย่างรายงานครูที่ปรึกษา</h2>
  <p>เฉพาะเจ้าของระบบ · ยังไม่มีลิงก์สำหรับบุคคลอื่น · ข้อมูลอ่านอย่างเดียว</p>
  <div className="filters"><button type="button" disabled={busy||creatingTemplate} onClick={()=>void read('courses')}>โหลดรายวิชา</button>
   <label>รายวิชาและห้อง<select disabled={busy||creatingTemplate} value={course} onChange={e=>{setCourse(e.target.value);setReport(null);setStatus('')}}><option value="">เลือกรายวิชา</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <button type="button" className="primary" disabled={busy||creatingTemplate||!course} onClick={()=>void read('report')}>ดูตัวอย่างรายงาน</button>
  </div>
  {course&&<div className="advisor-sheet-link">
   <strong>Google Sheets · ตารางคะแนนของรายวิชานี้</strong><small>1 · เชื่อมตารางเดิม</small>
   <div className="advisor-sheet-actions">
    <label>ลิงก์ตารางคะแนน<input type="url" value={sheetDraft} disabled={busy} onChange={e=>setSheetDraft(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/..." autoComplete="off"/></label>
    <button type="button" disabled={busy||!sheetDraft.trim()} onClick={()=>saveSheet()}>บันทึกลิงก์</button>
    <button type="button" disabled={busy||sheetSaved?.key!==sheetKey} onClick={()=>saveSheet(true)}>ลบลิงก์</button>
    {sheetSaved?.key===sheetKey&&<a className="advisor-sheet-open" href={sheetSaved.url} target="_blank" rel="noopener noreferrer">เปิด Google Sheets ↗</a>}
   </div>
   <small>ตัวอย่างสำหรับเจ้าของระบบ · จำลิงก์ในเบราว์เซอร์นี้แยกตามบัญชีและรายวิชาเท่านั้น ยังไม่ซิงก์หรือแชร์ให้ครูคนอื่น โปรดตั้งสิทธิ์ Google Sheets เฉพาะผู้ได้รับอนุญาต และใช้ไฟล์แยกห้องหากครูไม่ควรเห็นห้องอื่น (การเลือกแท็บไม่ได้จำกัดสิทธิ์)</small>
   <div className="advisor-sheet-new"><strong>2 · สร้างตารางคะแนนใหม่</strong><p>โหลดรายงานก่อนเพื่อสร้างไฟล์พร้อมรายชื่อ รหัสนักเรียน หัวข้องาน คะแนนเต็ม และคะแนนที่ตรวจแล้ว (เลขที่จากประวัติรายวิชาที่ชื่อและรหัสตรงกันเท่านั้น หากไม่พบหรือขัดแย้งจะเว้นว่าง)</p><div className="advisor-sheet-actions"><button type="button" disabled={!report||busy||creatingTemplate} onClick={()=>void downloadNewSheet()}>{creatingTemplate?'กำลังสร้าง…':'สร้างไฟล์ต้นแบบตารางคะแนน'}</button><a className="advisor-sheet-open" href="https://docs.google.com/spreadsheets/create" target="_blank" rel="noopener noreferrer">เปิด Google Sheets ใหม่</a></div><small>นำเข้าไฟล์ .xlsx ในชีตใหม่ แล้วคัดลอกลิงก์มาบันทึกด้านบน · ยังไม่สร้างและเชื่อมชีตผ่าน API อัตโนมัติ</small></div>
   <p role="status" aria-live="polite">{sheetStatus}</p>
   {report?<SheetSyncPreview key={course} report={report} courseId={course}/>:<small>3 · ทดลองจับคู่คะแนน: กดดูตัวอย่างรายงานก่อน</small>}
  </div>}
  <p role="status" aria-live="polite">{status}</p>
  {report&&<><div className="checking-counts"><span>นักเรียน<strong>{report.students.length}</strong></span><span>งานที่เปิดใช้<strong>{report.works.length}</strong></span><span>นักเรียนมีงานยังไม่ส่ง<strong>{report.students.filter(s=>s.missing>0).length}</strong></span></div>
  <div className="filters"><label>เลือกงานเพื่อสรุปและคัดลอกคะแนน<select value={summaryWork} onChange={e=>setSummaryWork(e.target.value)}>{report.works.map(w=><option key={w.id} value={w.id}>{w.title} ({w.maxScore})</option>)}</select></label></div>
  {report.works.filter(w=>w.id===summaryWork).map(w=><ScoreSummary key={course+'_'+w.id} rows={summaryRows[w.id]??[]} title={w.title} maxScore={w.maxScore} allowExport/>)}
  <p>คะแนนสะสมเฉพาะงานที่ตรวจแล้ว ไม่ใช่เกรดสุดท้าย · 0 คือคะแนนจริง · รอคะแนนและยังไม่ส่งไม่ใช่ศูนย์</p>
  <div className="score-table-scroll" role="region" aria-label="รายงานคะแนนตัวอย่าง" tabIndex={0}><table><thead><tr><th>นักเรียน</th><th>คะแนนสะสม</th><th>ยังไม่ส่ง</th><th>รอคะแนน</th>{report.works.map(w=><th key={w.id}>{w.title} ({w.maxScore})</th>)}</tr></thead><tbody>{report.students.map(s=><tr key={s.id}><td>{s.name}<br/><small>{s.id}</small></td><td>{s.graded?s.points+' / '+s.possible:'—'}</td><td>{s.missing}</td><td>{s.pending}</td>{s.cells.map(c=><td key={c.workId}>{c.state==='graded'?c.score:c.state==='pending'?'รอคะแนน':'ยังไม่ส่ง'}</td>)}</tr>)}</tbody></table></div>
  <small>รายงานอ่านหลายชุดข้อมูล ไม่ใช่ภาพถ่าย ณ เวลาเดียวกัน ควรหยุดแก้คะแนนขณะตรวจรับ</small></>}
 </section>
}
