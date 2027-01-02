'use client';
import {useState,useRef} from 'react';
import {collection,query,limit,orderBy,startAfter,documentId,getDocsFromServer,doc,runTransaction,serverTimestamp,Timestamp,type DocumentData,type Query,type QueryDocumentSnapshot} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {firebaseWebConfig} from '../../lib/firebase-target';
import {ROOTS,MAX_ROWS,MAX_COLLECTION_ROWS,PAGE_SIZE,MAX_BYTES,inspectBackup,backupRows,backupScope,compareBackup,planMasterRecovery,type BackupRow,type BackupScope} from '../../lib/backup';
import {evaluateBackupCapacityStatus,evaluateProductionPreflight,sanitizePreflightReport,type CapacityStatus,type PreflightCourse,type PreflightRosterEntry,type PreflightReport} from '../../lib/preflight';

function capacityLabel(status:CapacityStatus):string{
 if(status==='OVER_LIMIT')return 'เกินขีดจำกัด (ควรใช้แบบเฉพาะภาคเรียน)';
 if(status==='APPROACHING_LIMIT')return 'ใกล้เต็ม (≥ 80%)';
 if(status==='OK')return 'ผ่าน';
 return 'ไม่ทราบ';
}

function serialize(v:unknown):unknown{
 if(v instanceof Timestamp)return {$type:'timestamp',seconds:v.seconds,nanoseconds:v.nanoseconds};
 if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return v;
 if(Array.isArray(v))return v.map(serialize);
 if(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,serialize(x)]));
 throw Error('พบชนิดข้อมูลที่ไม่รองรับ');
}

type PagedDoc={id:string;path:string;data:DocumentData};

async function readCollectionPaged(path:string,maxAllowed=MAX_COLLECTION_ROWS):Promise<PagedDoc[]>{
 const {db}=firebaseServices();
 const out:PagedDoc[]=[];
 let cursor:QueryDocumentSnapshot<DocumentData>|null=null;
 while(true){
  const q:Query<DocumentData>=cursor
   ?query(collection(db,path),orderBy(documentId()),startAfter(cursor),limit(PAGE_SIZE))
   :query(collection(db,path),orderBy(documentId()),limit(PAGE_SIZE));
  const snap=await getDocsFromServer(q);
  if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)throw Error('ไม่สามารถยืนยันข้อมูลล่าสุดจากเซิร์ฟเวอร์ ('+path+')');
  for(const d of snap.docs){
   out.push({id:d.id,path:d.ref.path,data:d.data() as DocumentData});
   if(out.length>maxAllowed)throw Error('ชุดข้อมูล '+path+' เกินขอบเขต '+maxAllowed.toLocaleString()+' รายการ');
  }
  if(snap.docs.length<PAGE_SIZE)break;
  cursor=snap.docs[snap.docs.length-1];
 }
 return out;
}

export default function Backup(){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[result,setResult]=useState<ReturnType<typeof inspectBackup>|null>(null);const lock=useRef(false);
 const [source,setSource]=useState<BackupRow[]|null>(null),[sourceScope,setSourceScope]=useState<BackupScope>({mode:'full'}),[diff,setDiff]=useState<ReturnType<typeof compareBackup>|null>(null);
 const [exportMode,setExportMode]=useState<'full'|'term'>('full'),[selectedTerm,setSelectedTerm]=useState(''),[terms,setTerms]=useState<{id:string;name:string;active:boolean}[]>([]);
 const [preflight,setPreflight]=useState<{report:PreflightReport;checkedAt:string;project:string}|null>(null);
 const [lastBackupMetrics,setLastBackupMetrics]=useState<{scopeLabel:string;backupDocuments:number;backupSizeBytes:number;capacityStatus:CapacityStatus}|null>(null);

 async function loadTerms(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage('กำลังโหลดรายชื่อภาคเรียน…');
  try{
   const docs=await readCollectionPaged('terms');
   const list=docs.map(d=>({id:d.id,name:String(d.data.name||d.id),active:d.data.active===true}));
   setTerms(list);
   if(!selectedTerm&&list.length)setSelectedTerm((list.find(t=>t.active)??list[0]).id);
   setMessage('โหลดรายชื่อภาคเรียน '+list.length+' รายการแล้ว');
  }catch(e){setMessage(e instanceof Error?e.message:'โหลดรายชื่อภาคเรียนไม่ได้')}finally{lock.current=false;setBusy(false)}
 }

 async function readLive(scope:BackupScope):Promise<{rows:BackupRow[];maxCollectionCount:number;largestCollectionPath:string}>{
  const rows:BackupRow[]=[];
  let maxCollectionCount=0,largestCollectionPath='';
  async function read(path:string,filter?:(d:PagedDoc)=>boolean){
   const docs=await readCollectionPaged(path,MAX_COLLECTION_ROWS);
   if(docs.length>maxCollectionCount){maxCollectionCount=docs.length;largestCollectionPath=path;}
   const kept=filter?docs.filter(filter):docs;
   if(rows.length+kept.length>MAX_ROWS)throw Error('ข้อมูลเกินขอบเขตการสำรอง ('+MAX_ROWS.toLocaleString()+' เอกสาร) — กรุณาเลือกสำรองแบบเฉพาะภาคเรียน');
   for(const d of kept)rows.push({path:d.path,data:serialize(d.data) as Record<string,unknown>});
   return kept;
  }
  let courses:PagedDoc[]=[];
  for(const root of ROOTS){
   if(root==='teachingAssignments'){
    courses=await read(root,scope.mode==='term'?d=>String(d.data.termId||'')===scope.termId:undefined);
   }else{
    await read(root);
   }
  }
  for(const c of courses){
   const base='teachingAssignments/'+c.id;
   await read(base+'/roster');
   for(const w of await read(base+'/work')){
    const path=base+'/work/'+w.id;
    for(const s of await read(path+'/submissions'))await read(path+'/submissions/'+s.id+'/history');
   }
   const legacy='legacyArchives/'+c.id+'/assignments';
   for(const a of await read(legacy))await read(legacy+'/'+a.id+'/students');
  }
  return {rows,maxCollectionCount,largestCollectionPath};
 }

 async function runPreflight(){
  if(lock.current||!window.confirm('ตรวจความพร้อมข้อมูลก่อนปล่อย Firestore Rules (G5.1 Preflight)? อ่านข้อมูลจากเซิร์ฟเวอร์แบบ Read-only เท่านั้น ไม่มีการเขียนแก้ไขข้อมูล'))return;
  lock.current=true;setBusy(true);setPreflight(null);setMessage('กำลังตรวจ Active Roster เทียบกับข้อมูลนักเรียนกลาง (Read-only)…');
  try{
   const [studentsDocs,roomsDocs,subjectsDocs,termsDocs,profilesDocs,courseDocs]=await Promise.all([
    readCollectionPaged('students'),
    readCollectionPaged('rooms'),
    readCollectionPaged('subjects'),
    readCollectionPaged('terms'),
    readCollectionPaged('profiles'),
    readCollectionPaged('teachingAssignments'),
   ]);
   const courses:PreflightCourse[]=courseDocs.map(d=>({
    id:d.id,
    active:d.data.active===true,
    teacherUid:String(d.data.teacherUid||''),
    roomId:String(d.data.roomId||''),
    subjectId:String(d.data.subjectId||''),
    termId:String(d.data.termId||''),
   }));
   const rosters:PreflightRosterEntry[]=[];
   const rootCounts:[string,number][]=[
    ['students',studentsDocs.length],
    ['rooms',roomsDocs.length],
    ['subjects',subjectsDocs.length],
    ['terms',termsDocs.length],
    ['profiles',profilesDocs.length],
    ['teachingAssignments',courseDocs.length],
   ];
   let maxCollectionCount=0,largestCollectionPath='';
   for(const [colPath,count] of rootCounts){
    if(count>maxCollectionCount){maxCollectionCount=count;largestCollectionPath=colPath;}
   }
   let coreDocuments=rootCounts.reduce((sum,[,n])=>sum+n,0);
   for(const c of courses){
    const base='teachingAssignments/'+c.id;
    const rosterDocs=await readCollectionPaged(base+'/roster');
    coreDocuments+=rosterDocs.length;
    if(rosterDocs.length>maxCollectionCount){maxCollectionCount=rosterDocs.length;largestCollectionPath=base+'/roster';}
    for(const r of rosterDocs){
     rosters.push({courseId:c.id,studentId:r.id,fieldStudentId:r.data.studentId,active:r.data.active===true});
    }
    const workDocs=await readCollectionPaged(base+'/work');
    coreDocuments+=workDocs.length;
    if(workDocs.length>maxCollectionCount){maxCollectionCount=workDocs.length;largestCollectionPath=base+'/work';}
    for(const w of workDocs){
     const subDocs=await readCollectionPaged(base+'/work/'+w.id+'/submissions');
     coreDocuments+=subDocs.length;
     if(subDocs.length>maxCollectionCount){maxCollectionCount=subDocs.length;largestCollectionPath=base+'/work/'+w.id+'/submissions';}
    }
   }
   const report=evaluateProductionPreflight({
    students:studentsDocs.map(d=>({id:d.id,active:d.data.active===true})),
    rooms:roomsDocs.map(d=>({id:d.id,active:d.data.active===true})),
    subjects:subjectsDocs.map(d=>({id:d.id,active:d.data.active===true})),
    terms:termsDocs.map(d=>({id:d.id,active:d.data.active===true})),
    profiles:profilesDocs.map(d=>({id:d.id,active:d.data.active===true,role:String(d.data.role||'')})),
    courses,
    rosters,
    coreDocuments,
    maxCollectionCount,
    largestCollectionPath,
   });
   const checkedAt=new Date().toISOString();
   const project=firebaseWebConfig().projectId;
   setPreflight({report,checkedAt,project});
   setMessage(report.verdict==='GO_FOR_RULES'
    ?'G5.1 Preflight: GO — ไม่พบข้อมูลขัดแย้งกับ Rules RFI-04 (ตัวเลข Core Documents ยังไม่รวม teacherRequests/history/legacyArchives)'
    :'G5.1 Preflight: BLOCKED — พบ '+report.blockers.length+' รายการที่ต้องแก้ไขก่อนปล่อย Rules RFI-04');
  }catch(e){setMessage(e instanceof Error?e.message:'ตรวจ Preflight ไม่สำเร็จ')}finally{lock.current=false;setBusy(false)}
 }

 function downloadPreflight(){
  if(!preflight)return;
  const payload=sanitizePreflightReport(preflight.report,{project:preflight.project,checkedAt:preflight.checkedAt});
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='gradeflow-g5-preflight-'+preflight.checkedAt.slice(0,10)+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }

 async function compare(){
  const scopeLabel=sourceScope.mode==='term'?'เฉพาะภาคเรียน '+sourceScope.termId:'ทั้งหมด';
  if(lock.current||!source||!window.confirm('เปรียบเทียบกับฐานข้อมูลจริง ('+scopeLabel+')? ใช้โควตาการอ่าน และไม่แก้ไขข้อมูล'))return;
  lock.current=true;setBusy(true);setDiff(null);try{const live=await readLive(sourceScope);setDiff(compareBackup(source,live.rows));setMessage('เปรียบเทียบแล้ว ('+scopeLabel+') ไม่มีการเขียนข้อมูล')}catch(e){setMessage(e instanceof Error?e.message:'เปรียบเทียบไม่ได้')}finally{lock.current=false;setBusy(false)}
 }
 const recovery=source&&diff?planMasterRecovery(source,diff.missing):null;
 async function restoreMasters(){
  if(lock.current||!recovery?.eligible.length||recovery.eligible.length>500)return;
  if(window.prompt('สร้างเฉพาะข้อมูลพื้นฐานที่ขาด '+recovery.eligible.length+' รายการ ไม่กู้คะแนน ไม่เขียนทับ วันที่สร้างจะเป็นวันปัจจุบัน พิมพ์ RESTORE เพื่อยืนยัน')!=='RESTORE')return;
  lock.current=true;setBusy(true);let created=0,skipped=0;
  try{const {db}=firebaseServices();for(const row of recovery.eligible){const ref=doc(db,row.path);const made=await runTransaction(db,async tx=>{if((await tx.get(ref)).exists())return false;tx.set(ref,{code:row.code,name:row.name,active:true,createdAt:serverTimestamp()});return true});if(made)created++;else skipped++}setMessage('สร้างข้อมูลพื้นฐาน '+created+' รายการ ข้ามรายการที่มีอยู่ '+skipped+' รายการ กรุณาเปรียบเทียบอีกครั้ง')}
  catch{setMessage('หยุดการกู้คืน: สร้างแล้ว '+created+' ข้าม '+skipped+' รายการ ตรวจสอบสิทธิ์และเปรียบเทียบใหม่')}
  finally{setDiff(null);lock.current=false;setBusy(false)}
 }
 async function exportData(){
  if(exportMode==='term'&&!selectedTerm){setMessage('กรุณาโหลดและเลือกภาคเรียนก่อนสำรองแบบเฉพาะภาคเรียน');return;}
  const scope:BackupScope=exportMode==='term'?{mode:'term',termId:selectedTerm}:{mode:'full'};
  const scopeLabel=scope.mode==='term'?'เฉพาะภาคเรียน '+scope.termId:'ทั้งหมด';
  if(lock.current||!window.confirm('สำรองข้อมูล ('+scopeLabel+') ไฟล์นี้มีข้อมูลนักเรียนและบัญชีครู โปรดเก็บในที่ปลอดภัย และหยุดแก้ไขข้อมูลระหว่างสำรอง'))return;
  lock.current=true;setBusy(true);setResult(null);setSource(null);setDiff(null);setMessage('กำลังอ่านข้อมูลจากเซิร์ฟเวอร์แบบแบ่งหน้า…');
  try{
   const start=new Date().toISOString(),live=await readLive(scope);
   const payload={format:'gradeflow-firestore-v1',project:'gradeflow-next',sourceProject:firebaseWebConfig().projectId,scope,startedAt:start,finishedAt:new Date().toISOString(),rows:live.rows};
   const report=inspectBackup(payload);setResult(report);if(report.issues.length)throw Error('ข้อมูลอ้างอิงไม่ครบ ไม่สร้างไฟล์สำรอง');
   const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
   const maxMb=Math.round(MAX_BYTES/(1024*1024));
   const capacityStatus=evaluateBackupCapacityStatus({documentCount:live.rows.length,maxCollectionCount:live.maxCollectionCount,sizeBytes:blob.size,maxBytes:MAX_BYTES});
   setLastBackupMetrics({scopeLabel,backupDocuments:live.rows.length,backupSizeBytes:blob.size,capacityStatus});
   if(blob.size>MAX_BYTES)throw Error('ไฟล์เกิน '+maxMb+' MB — กรุณาเลือกสำรองแบบเฉพาะภาคเรียน');
   const suffix=scope.mode==='term'?'-term-'+scope.termId:'';
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='gradeflow-backup'+suffix+'-'+start.slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMessage('สำรองข้อมูลสำเร็จ ('+scopeLabel+') '+live.rows.length.toLocaleString()+' / '+MAX_ROWS.toLocaleString()+' เอกสาร ('+(blob.size/(1024*1024)).toFixed(2)+' / '+maxMb+' MB) โปรดเก็บไฟล์เป็นความลับ');
  }catch(e){setMessage(e instanceof Error?e.message:'สำรองข้อมูลไม่สำเร็จ')}finally{lock.current=false;setBusy(false)}
 }
 async function inspect(file:File){
  if(lock.current)return;
  lock.current=true;setBusy(true);setResult(null);setSource(null);setDiff(null);
  try{
   const maxMb=Math.round(MAX_BYTES/(1024*1024));
   if(file.size>MAX_BYTES)throw Error('ไฟล์เกิน '+maxMb+' MB');
   const raw=JSON.parse(await file.text());
   const report=inspectBackup(raw);setResult(report);setSourceScope(backupScope(raw));
   if(!report.issues.length)setSource(backupRows(raw));
   setMessage('ตรวจไฟล์บนอุปกรณ์แล้ว ยังไม่ได้เขียนข้อมูลกลับ');
  }catch(e){setMessage(e instanceof Error?e.message:'อ่านไฟล์ไม่ได้')}finally{lock.current=false;setBusy(false)}
 }

 return <div className="teaching-grid">
  <section className="panel">
   <h2>🛡️ G5.1 Production Data Preflight (Read-Only)</h2>
   <p>ตรวจความสมบูรณ์ของข้อมูลก่อนปล่อย Firestore Rules (<code>RFI-04</code>): ยืนยันว่า Active Roster ในทุกวิชาที่เปิดใช้งานมีเอกสารกลาง <code>students/&#123;sid&#125;</code> ที่ <code>active == true</code> ครบถ้วน และตรวจความจุเทียบเพดานสำรองข้อมูล (อ่านอย่างเดียว ไม่แก้ไขข้อมูล)</p>
   <div className="filters">
    <button className="primary" disabled={busy} onClick={runPreflight}>รัน G5.1 Preflight (Read-Only)</button>
    {preflight&&<button type="button" disabled={busy} onClick={downloadPreflight}>ดาวน์โหลดสรุปยอด Preflight (JSON เฉพาะยอดรวม ไร้ข้อมูลรายบุคคล)</button>}
   </div>
   {preflight&&<>
    <p><strong>ผลประเมิน:</strong> {preflight.report.verdict==='GO_FOR_RULES'?'GO — พร้อมปล่อย Rules RFI-04':'BLOCKED — ต้องแก้ไขข้อมูลก่อนปล่อย Rules RFI-04'} · โปรเจกต์ <code>{preflight.project}</code></p>
    <p>นักเรียนกลาง {preflight.report.counts.students} (เปิด {preflight.report.counts.activeStudents} / เก็บถาวร {preflight.report.counts.inactiveStudents}) · รายวิชาที่เปิด {preflight.report.counts.activeCourses}/{preflight.report.counts.courses} · Active Roster {preflight.report.counts.activeRosterEntriesInActiveCourses} รายการ</p>
    <p><strong>Core Documents (ประมาณการจาก Preflight):</strong> {preflight.report.counts.coreDocuments??0} / {MAX_ROWS.toLocaleString()} เอกสาร ({preflight.report.counts.backupLimitPct??0}% · เทียบเพดานเดิม 5,000 = {preflight.report.counts.legacyBackupLimitPct??0}%) · <strong>Capacity Status:</strong> {capacityLabel(preflight.report.counts.capacityStatus)} <small>(ไม่รวม teacherRequests, history และ legacyArchives — ยอด Backup จริงและขนาด JSON จะวัดเมื่อกดดาวน์โหลดสำรองด้านล่าง)</small></p>
    {preflight.report.blockers.length>0&&<div><strong>รายการที่ต้องแก้ไขก่อนปล่อย Rules — แสดงเฉพาะบนหน้าจอ Admin ({preflight.report.blockers.length})</strong>{preflight.report.blockers.slice(0,100).map((b,i)=><p key={i}>[{b.code}] {b.courseId}{b.studentId?' · '+b.studentId:''} — {b.detail}</p>)}</div>}
    {preflight.report.warnings.length>0&&<div><strong>คำเตือน ({preflight.report.warnings.length})</strong>{preflight.report.warnings.slice(0,50).map((w,i)=><p key={i}>[{w.code}] {w.detail}</p>)}</div>}
   </>}
  </section>
  <section className="panel">
   <h2>🌸 Backup Center</h2>
   <p>สำรองเอกสารที่ระบบรู้จักแบบแบ่งหน้า (สูงสุด {MAX_ROWS.toLocaleString()} เอกสาร / {Math.round(MAX_BYTES/(1024*1024))} MB · ไม่เกิน {MAX_COLLECTION_ROWS.toLocaleString()} ต่อชุด) รวมรายชื่อ รายวิชา คะแนน ประวัติแก้ไข และสำเนาประวัติเดิม ไม่รวมรหัสผ่าน Firebase Auth หรือการตั้งค่า LINE ไม่ใช่ snapshot ณ เวลาเดียวกัน</p>
   <div className="filters">
    <label>ขอบเขตการสำรอง<select value={exportMode} disabled={busy} onChange={e=>{const mode=e.target.value==='term'?'term':'full';setExportMode(mode);if(mode==='term'&&!terms.length)void loadTerms();}}><option value="full">ทั้งหมด (Full Backup)</option><option value="term">เฉพาะภาคเรียน (Term Scoped)</option></select></label>
    {exportMode==='term'&&<>
     <label>ภาคเรียน<select value={selectedTerm} disabled={busy||!terms.length} onChange={e=>setSelectedTerm(e.target.value)}><option value="">เลือกภาคเรียน</option>{terms.map(t=><option key={t.id} value={t.id}>{t.name} ({t.id}){t.active?'':' · เก็บถาวร'}</option>)}</select></label>
     <button type="button" disabled={busy} onClick={loadTerms}>โหลดภาคเรียน</button>
    </>}
    <button className="primary" disabled={busy||(exportMode==='term'&&!selectedTerm)} onClick={exportData}>ดาวน์โหลด JSON Backup</button>
   </div>
   {lastBackupMetrics&&<p><strong>Backup Documents ({lastBackupMetrics.scopeLabel}):</strong> {lastBackupMetrics.backupDocuments.toLocaleString()} / {MAX_ROWS.toLocaleString()} เอกสาร · <strong>Backup Size:</strong> {(lastBackupMetrics.backupSizeBytes/(1024*1024)).toFixed(2)} / {Math.round(MAX_BYTES/(1024*1024))} MB · <strong>Capacity Status:</strong> {capacityLabel(lastBackupMetrics.capacityStatus)}</p>}
   <p role="status" aria-live="polite">{message}</p>
  </section>
  <section className="panel">
   <h2>Restore Preview</h2>
   <p>ตรวจโครงสร้าง ข้อมูลอ้างอิง และคะแนนในไฟล์ (รองรับสูงสุด {Math.round(MAX_BYTES/(1024*1024))} MB) โดยไม่เขียนกลับ Firebase</p>
   <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void inspect(f);e.target.value=''}}/>
   {result&&<>
    <p>ขอบเขต: {result.scope.mode==='term'?'เฉพาะภาคเรียน '+result.scope.termId:'ทั้งหมด'} · จำนวนเอกสาร {result.total.toLocaleString()} · ข้อผิดพลาด {result.issues.length}</p>
    {Object.entries(result.counts).map(([k,n])=><div className="rank" key={k}><span>{k}</span><strong>{n}</strong></div>)}
    {result.issues.slice(0,100).map((s,i)=><p key={i}>{s}</p>)}
   </>}
   {source&&<><button disabled={busy} onClick={compare}>เปรียบเทียบกับฐานข้อมูลปัจจุบัน ({sourceScope.mode==='term'?'ภาคเรียน '+sourceScope.termId:'ทั้งหมด'})</button><button disabled={busy} onClick={()=>{setSource(null);setSourceScope({mode:'full'});setDiff(null);setResult(null);setMessage('ล้างไฟล์แล้ว')}}>ล้างไฟล์</button></>}
   {diff&&<>
    <h3>ผลเปรียบเทียบ (ไม่เขียนข้อมูล)</h3>
    <p>ตรงกัน {diff.equal} · ขาด {diff.missing.length} · เปลี่ยน {diff.changed.length} · มีเพิ่มในระบบ {diff.extra.length}</p>
    {[['ขาด',diff.missing],['เปลี่ยน',diff.changed],['เพิ่ม',diff.extra]].map(([name,paths])=><div key={String(name)}><strong>{name}</strong>{(paths as string[]).slice(0,30).map(p=><p key={p}>{p}</p>)}</div>)}
    <p>ไม่ใช่ snapshot ณ เวลาเดียวกัน ห้ามใช้ผลนี้เพื่อลบหรือเขียนทับข้อมูล</p>
    {recovery&&<><h3>กู้คืนข้อมูลพื้นฐานที่ขาด</h3><p>สร้างได้ {recovery.eligible.length} รายการ · ไม่รองรับ {recovery.excluded.length} รายการ</p><p>เฉพาะนักเรียน ห้องเรียน วิชา ภาคเรียนที่เปิดใช้งาน ไม่กู้คะแนน บัญชี หรือวันที่สร้างเดิม จำกัด 500 รายการต่อครั้ง</p>{recovery.eligible.slice(0,30).map(r=><p key={r.path}>{r.path} · {r.name}</p>)}<button disabled={busy||!recovery.eligible.length||recovery.eligible.length>500} onClick={restoreMasters}>กู้คืนข้อมูลพื้นฐานที่ขาด</button></>}
   </>}
  </section>
 </div>;
}
