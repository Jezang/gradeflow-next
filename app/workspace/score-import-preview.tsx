'use client';
import {useEffect,useRef,useState} from 'react';
import {MAX_CSV_BYTES,parseScoreCsv,mapScoreRows,previewScoreImport,type ParsedScoreFile,type RosterRow,type SubmissionRow} from '../../lib/v1-score-import-preview';
import {firebaseServices} from '../../lib/firebase';
import type {ImportScope,ServerImport} from '../../lib/v1-score-import-server-emulator';
import {importBrowserMode,parseImportMarker,serializeImportMarker,readRecoveredImport,type ImportMarker} from '../../lib/v1-score-import-marker';
type Revision={seconds:number;nanoseconds:number};
type SaveScope={uid:string;courseId:string;workId:string;roomId:string;subjectId:string;termId:string;setBusy:(v:boolean)=>void};
type Props={title:string;scope:string;targetMax:number;roster:RosterRow[];submissions:(SubmissionRow&{updatedAt?:Revision})[];ready:boolean;saveScope?:SaveScope};
const labels:Record<string,string>={'invalid-id':'รหัสไม่ถูกต้อง','duplicate-id':'รหัสซ้ำ','unknown-or-inactive-id':'ไม่มีรายชื่อหรือถูกถอน','blank-score':'ช่องว่าง — ข้าม','invalid-score':'คะแนนไม่ถูกต้อง','unchanged':'คะแนนเท่าเดิม','existing-record-requires-confirmation':'มีคะแนนเดิม — ต้องยืนยัน'};
export default function ScoreImportPreview({title,scope,targetMax,roster,submissions,ready,saveScope}:Props){
 const [file,setFile]=useState<ParsedScoreFile|null>(null),[idCol,setIdCol]=useState(-1),[scoreCol,setScoreCol]=useState(-1),[sourceMax,setSourceMax]=useState(String(targetMax)),[allowUpdates,setAllowUpdates]=useState(false),[error,setError]=useState('');
 const revision=useRef(0);
 const [confirmed,setConfirmed]=useState(''),[saveMessage,setSaveMessage]=useState(''),[inFlight,setInFlight]=useState(false),[pending,setPending]=useState<ServerImport|null>(null);
 const frozen=useRef<ServerImport|null>(null),sending=useRef(false);
 const mode=importBrowserMode(process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE,process.env.NEXT_PUBLIC_V1_SCORE_IMPORT_EMULATOR_ENABLED,process.env.NEXT_PUBLIC_V1_SCORE_IMPORT_PRODUCTION_ENABLED);
 const saveEnabled=!!saveScope&&mode!==null;
 const production=mode==='production';
 const [receiptExists,setReceiptExists]=useState(false);
 const [storageState,setStorageState]=useState<'checking'|'ready'|'other-scope'|'blocked'|'stale-cancellable'|'stale-reconcilable'|'stale-review'|'marker-only'>('checking');
 const [staleOperationId,setStaleOperationId]=useState<string|null>(null);
 const [orphanMarker,setOrphanMarker]=useState<ImportMarker|null>(null);
 const storageKey=saveScope?(production?'gradeflow-v1-import:':'gradeflow-v1-import-qa:')+saveScope.uid:'';
 const scopeKey=saveScope?JSON.stringify([saveScope.uid,saveScope.courseId,saveScope.workId,saveScope.roomId,saveScope.subjectId,saveScope.termId,targetMax]):'';
 const setParentBusy=saveScope?.setBusy;
 const locked=pending!==null;
 // Persist only a scope/operation marker; confirmed rows live in memory
 // and the private server journal. Recovery never automatically commits.
 const importScope:ImportScope|undefined=saveScope?{courseId:saveScope.courseId,workId:saveScope.workId,roomId:saveScope.roomId,subjectId:saveScope.subjectId,termId:saveScope.termId,maxScore:targetMax}:undefined;
 const payloadScope=(p:ImportMarker)=>JSON.stringify([saveScope?.uid,p.courseId,p.workId,p.roomId,p.subjectId,p.termId,p.maxScore]);
 const sameWork=(p:ImportMarker)=>!!importScope&&p.courseId===importScope.courseId&&p.workId===importScope.workId&&p.roomId===importScope.roomId&&p.subjectId===importScope.subjectId&&p.termId===importScope.termId;
 function isolatedUser(){
  const services=firebaseServices(),user=services.auth.currentUser;
  const origin=production?'https://gradeflow-next.vercel.app':'http://127.0.0.1:3100';
  const project=production?'gradeflow-next':'demo-gradeflow';
  if(!saveEnabled||!saveScope||window.location.origin!==origin||services.db.app.options.projectId!==project||!user||user.uid!==saveScope.uid)throw Error('not isolated');
  return user;
 }
 async function request(body:unknown){
  const user=isolatedUser(),token=await user.getIdToken();
  if(isolatedUser().uid!==user.uid)throw Error('actor changed');
  return fetch('/api/score-import',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(45000)});
 }
 function localMarker(raw:string|null){return parseImportMarker(raw,saveScope?.uid??'');}
 function remember(p:ImportMarker){
  const serialized=serializeImportMarker(saveScope?.uid??'',p);
  sessionStorage.setItem(storageKey,serialized);
  if(sessionStorage.getItem(storageKey)!==serialized)throw Error('pending not stored');
 }
 useEffect(()=>{
  if(!saveEnabled||!storageKey||!saveScope||!importScope)return;
  let stopped=false;
  setStorageState('checking');setStaleOperationId(null);setOrphanMarker(null);
  (async()=>{
   try{
    isolatedUser();
    const local=localMarker(sessionStorage.getItem(storageKey));
    const localStale=!!local&&payloadScope(local)!==scopeKey;
    // Only a different maximum on the same work can enter safe recovery.
    // Never show the old payload under a changed scope.
    if(localStale&&local&&!sameWork(local)){if(!stopped)setStorageState('other-scope');return;}
    const response=await request({action:'pending',scope:importScope});
    if(!response.ok)throw Error('pending lookup failed');
    let remote=await response.json();
    if(stopped)return;
    if(localStale&&local&&remote?.state==='none'){
     // A lost recovery response may leave the local entry behind. Ask for
     // exact server proof; an absent journal alone cannot choose an action.
     const checked=await request({action:'check-stale',scope:importScope,operationId:local.operationId});
     if(!checked.ok)throw Error('stale outcome check failed');
     remote=await checked.json();if(stopped)return;
    }
    if(remote?.state==='stale-cancellable'||remote?.state==='stale-reconcilable'){
     if(typeof remote.operationId!=='string'||!/^[a-f0-9-]{36}$/.test(remote.operationId)||(local&&(!localStale||local.operationId!==remote.operationId)))throw Error('stale mismatch');
     setStaleOperationId(remote.operationId);setStorageState(remote.state);return;
    }
    if(remote?.state==='stale-review'){
     setStorageState('stale-review');return;
    }
    if(localStale)throw Error('different pending operation');
    if(remote?.state==='other-scope'){
     if(local)throw Error('different pending operation');
     setStorageState('other-scope');return;
    }
    let p:ServerImport|null=null;
    if(remote?.state==='pending'){
     const remotePayload=readRecoveredImport(remote.payload);
     if(!remotePayload||payloadScope(remotePayload)!==scopeKey||typeof remote.receiptExists!=='boolean'||
         (local&&local.operationId!==remotePayload.operationId))throw Error('pending mismatch');
     // The server's already-staged payload is authoritative; never overwrite it.
     p=remotePayload;remember(p);setReceiptExists(remote.receiptExists);
    }else if(remote?.state!=='none')throw Error('pending lookup failed');
    else if(local){setOrphanMarker(local);setStorageState('marker-only');return;}
    if(p){
     frozen.current=p;setPending(p);setParentBusy?.(true);
     setSaveMessage('พบรายการเดิมที่ยังรอตรวจผล · ตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม');
    }
    setStorageState('ready');
   }catch{if(!stopped){setStorageState('blocked');setSaveMessage('ตรวจสอบรายการนำเข้าค้างไม่ได้ · ห้ามเริ่มรายการใหม่');}}
  })();
  return()=>{stopped=true};
 // Scope key includes actor, work and score maximum; remount on a scope change.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[saveEnabled,storageKey,scopeKey,setParentBusy]);

 async function read(f:File|undefined){
  if(frozen.current)return;
  const request=++revision.current;setConfirmed('');setSaveMessage('');setFile(null);setIdCol(-1);setScoreCol(-1);setError('');setAllowUpdates(false);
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
 const changes=preview?.rows.filter(r=>r.status==='create'||r.status==='update')??[];
 const revisionsValid=changes.every(r=>r.expected===null||!!submissions.find(s=>s.id===r.id)?.updatedAt);
 const signature=JSON.stringify({scope,title,targetMax,idCol,scoreCol,sourceMax,allowUpdates,changes,prior:changes.map(r=>submissions.find(s=>s.id===r.id)?.updatedAt??null)});
 const canSave=saveEnabled&&storageState==='ready'&&ready&&!locked&&!!preview&&!preview.errors&&changes.length>0&&changes.length<=50&&revisionsValid;
 function unlockLocal(payload:ImportMarker){
  const stored=localMarker(sessionStorage.getItem(storageKey));
  if(stored?.operationId!==payload.operationId||payloadScope(stored)!==payloadScope(payload))throw Error('pending changed');
  sessionStorage.removeItem(storageKey);
  frozen.current=null;setPending(null);setReceiptExists(false);saveScope?.setBusy(false);
 }
 async function send(retry=false){
  if(!saveEnabled||!saveScope||!importScope||sending.current)return;
  let payload=frozen.current;
  if(!retry){
   if(!canSave||confirmed!==signature)return;
   payload={courseId:saveScope.courseId,workId:saveScope.workId,roomId:saveScope.roomId,subjectId:saveScope.subjectId,termId:saveScope.termId,maxScore:targetMax,operationId:crypto.randomUUID(),allowUpdates,rows:changes.map(r=>({id:r.id,score:r.score!,expected:r.expected===null?null:{submitted:r.expected!.submitted,score:r.expected!.score,auditId:r.expected!.auditId??null,updatedAt:submissions.find(s=>s.id===r.id)!.updatedAt!}}))};
   try{
    isolatedUser();if(sessionStorage.getItem(storageKey)!==null)throw Error('pending');
    remember(payload);
   }catch{setStorageState('blocked');setSaveMessage('ไม่ส่งข้อมูล: เก็บรายการรอตรวจผลไม่ได้');return;}
   frozen.current=payload;setPending(payload);
  }
  if(!payload||storageState!=='ready')return;
  sending.current=true;setInFlight(true);saveScope.setBusy(true);setSaveMessage('กำลังตรวจผลการบันทึก');
  let unlock=false;
  try{
   // Stage before every first commit or explicit replay; re-staging the
   // exact payload is idempotent and never writes a grade.
   const prepared=await request({action:'prepare',payload});
   if(!prepared.ok){
    if(!retry&&[400,401,403,409,415].includes(prepared.status)){
     unlock=true;setStorageState('blocked');setConfirmed('');setSaveMessage('ยังไม่ส่งคะแนน · กรุณาโหลดหน้าใหม่เพื่อตรวจรายการค้าง');return;
    }
    throw Error('unknown prepare outcome');
   }
   if((await prepared.json()).state!=='prepared')throw Error('unknown prepare outcome');
   const response=await request(payload);
   if(!response.ok){
    if([400,401,403,409,415].includes(response.status)){setSaveMessage('ยังส่งรายการเดิมไม่สำเร็จ · ตรวจผลอีกครั้ง หรือยกเลิกเฉพาะรายการที่ยังไม่บันทึก');return;}
    throw Error('unknown outcome');
   }
   const result=await response.json();
   if(result.committed!==payload.rows.length||typeof result.replayed!=='boolean'||!['acknowledged','retry-needed'].includes(result.portalSync))throw Error('unknown outcome');
   setReceiptExists(true);
   if(result.portalSync==='retry-needed'){setSaveMessage('บันทึกคะแนนแล้ว '+result.committed+' รายการ · ซิงก์ไม่ครบ กดตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม');return;}
   const finished=await request({action:'finish',scope:importScope,operationId:payload.operationId});
   if(!finished.ok||(await finished.json()).state!=='cleared')throw Error('finish uncertain');
   setSaveMessage('บันทึกคะแนนแล้ว '+result.committed+' รายการ · ระบบซิงก์ตอบรับแล้ว (ยังไม่ยืนยันการมองเห็นของนักเรียน)');
   unlock=true;setFile(null);setConfirmed('');setAllowUpdates(false);
  }catch{setSaveMessage('ยังยืนยันผลไม่ได้ · กดตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม ห้ามเริ่มนำเข้าใหม่');}
  finally{
   sending.current=false;setInFlight(false);
   if(unlock){try{unlockLocal(payload);}catch{setSaveMessage('ยังล้างรายการรอตรวจผลไม่ได้ · ห้ามเริ่มนำเข้าใหม่');}}
  }
 }
 async function cancelPending(){
  const payload=frozen.current;
  if(!payload||!importScope||sending.current||receiptExists)return;
  sending.current=true;setInFlight(true);
  try{
   const response=await request({action:'cancel',scope:importScope,operationId:payload.operationId});
   if(!response.ok||(await response.json()).state!=='cleared')throw Error('cancel not confirmed');
   unlockLocal(payload);setFile(null);setConfirmed('');setAllowUpdates(false);
   setSaveMessage('ยกเลิกรายการที่ยังไม่ได้บันทึกแล้ว');
  }catch{setSaveMessage('ยังยกเลิกไม่ได้ · อาจมีการบันทึกแล้ว กรุณาตรวจผลรายการเดิม');}
  finally{sending.current=false;setInFlight(false);}
 }

 // A lost prepare/finish response can leave a marker but no server journal.
 // Never reconstruct rows from storage or resend. Explicit server-checked
 // cancel/finish only; a conflicting or changed operation stays blocked.
 async function resolveMarker(action:'cancel'|'finish'){
  if(!saveEnabled||!importScope||!orphanMarker||storageState!=='marker-only'||sending.current)return;
  sending.current=true;setInFlight(true);
  try{
   const response=await request({action,scope:importScope,operationId:orphanMarker.operationId});
   if(!response.ok||(await response.json()).state!=='cleared')throw Error('marker outcome unknown');
   isolatedUser();unlockLocal(orphanMarker);setOrphanMarker(null);setStorageState('ready');
   setFile(null);setConfirmed('');setAllowUpdates(false);
   setSaveMessage(action==='cancel'?'ยืนยันยกเลิกรายการที่ยังไม่บันทึกแล้ว':'ยืนยันปิดรายการเดิมแล้ว · กรุณาตรวจคะแนนที่บันทึกและ Student Portal');
  }catch{setSaveMessage('ยังปิดรายการเดิมไม่ได้ · กรุณาตรวจผลอีกครั้งหรือให้ผู้ดูแลตรวจสอบ');}
  finally{sending.current=false;setInFlight(false);}
 }
 async function resolveStale(reconcile=false){
  if(!saveEnabled||!saveScope||!importScope||storageState!==(reconcile?'stale-reconcilable':'stale-cancellable')||!staleOperationId||sending.current)return;
  const id=staleOperationId;
  sending.current=true;setInFlight(true);
  try{
   const response=await request({action:reconcile?'reconcile-stale':'cancel-stale',scope:importScope,operationId:id});
   if(!response.ok||(await response.json()).state!==(reconcile?'reconciled':'cleared'))throw Error('stale recovery not confirmed');
   isolatedUser();
   const stored=localMarker(sessionStorage.getItem(storageKey));
   if(stored&&(stored.operationId!==id||!sameWork(stored)||payloadScope(stored)===scopeKey))throw Error('pending changed');
   if(stored)sessionStorage.removeItem(storageKey);
   frozen.current=null;setPending(null);setReceiptExists(false);setStaleOperationId(null);
   setFile(null);setConfirmed('');setAllowUpdates(false);setParentBusy?.(false);
   setStorageState('ready');setSaveMessage(reconcile?'ตรวจสอบ Receipt และซิงก์รายการเดิมแล้ว · ไม่บันทึกคะแนนซ้ำ (ยังไม่ยืนยันการมองเห็นของนักเรียน)':'ยกเลิกรายการคะแนนเต็มเดิมแล้ว · กรุณานำเข้าและตรวจตัวอย่างใหม่');
  }catch{setSaveMessage(reconcile?'ยังยืนยันการซิงก์รายการเดิมไม่ได้ · ตรวจผลอีกครั้ง หรือให้ผู้ดูแลตรวจสอบ':'ยังยืนยันการยกเลิกไม่ได้ · ตรวจสอบรายการเดิมอีกครั้ง หรือให้ผู้ดูแลตรวจสอบ');}
  finally{sending.current=false;setInFlight(false);}
 }

 return <details className="panel checking-tools"><summary>{production&&saveEnabled?'นำเข้าคะแนน CSV / XLSX (V1.1)':'นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)'}</summary>
 <p>{saveEnabled?(production?'ตรวจตัวอย่างและยืนยันก่อนบันทึก · สูงสุด 50 รายการ':'SYNTHETIC ONLY — บันทึกได้ใน Emulator เท่านั้น'):'RELEASE HOLD — ยังไม่บันทึกคะแนนและไม่ซิงก์ Student Portal'}</p><p>{scope} · {title} · {targetMax} คะแนน</p>
 {!ready&&<p role="status">รอข้อมูลรายชื่อและคะแนนที่ยืนยันจากเซิร์ฟเวอร์</p>}
 <label>เลือกไฟล์ CSV / ZipGrade (UTF-8) หรือ XLSX<input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={!ready||locked||storageState==='marker-only'||storageState==='stale-cancellable'||storageState==='stale-reconcilable'||storageState==='stale-review'} onChange={e=>{void read(e.target.files?.[0]);e.target.value=''}}/></label>
 {error&&<p role="alert">{error}</p>}
 {file&&<><div className="filters"><label>คอลัมน์รหัส<select disabled={locked} value={idCol} onChange={e=>setIdCol(Number(e.target.value))}><option value={-1}>เลือก</option>{file.header.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label><label>คอลัมน์คะแนน<select disabled={locked} value={scoreCol} onChange={e=>setScoreCol(Number(e.target.value))}><option value={-1}>เลือก</option>{file.header.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label><label>คะแนนเต็มในไฟล์<input type="number" disabled={locked} min="0.01" step="any" value={sourceMax} onChange={e=>setSourceMax(e.target.value)}/></label></div>
 <label><input type="checkbox" disabled={locked} checked={allowUpdates} onChange={e=>setAllowUpdates(e.target.checked)}/> แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)</label>
 {previewError&&<p role="alert">{previewError}</p>}
 {preview&&<><p role="status">รายการที่เสนอ {preview.proposedChanges} · ข้อผิดพลาด {preview.errors} · ยังไม่เขียนฐานข้อมูล</p><div className="score-table-scroll" role="region" aria-label="ตัวอย่างนำเข้าคะแนน" tabIndex={0}><table className="sakura-score-table"><thead><tr><th>รายการ</th><th>รหัส</th><th>คะแนนเดิม</th><th>คะแนนใหม่</th><th>สถานะ</th></tr></thead><tbody>{preview.rows.map((r,i)=><tr key={i}><td>{r.row}</td><td>{r.id}</td><td>{submissions.find(s=>s.id===r.id)?.score??'—'}</td><td>{r.score??'—'}</td><td>{r.reason?labels[r.reason]??r.reason:r.status==='update'?'แก้ไข (ตัวอย่าง)':'เพิ่ม (ตัวอย่าง)'}</td></tr>)}</tbody></table></div></>}
 <button type="button" disabled={locked} onClick={()=>{revision.current++;setFile(null);setAllowUpdates(false);setError('');setConfirmed('');setSaveMessage('')}}>ล้างตัวอย่าง</button></>}
 {saveEnabled&&<>{storageState==='marker-only'&&<><p role="alert">พบรหัสรายการเดิม แต่ไม่มี Journal ที่กู้คืนได้ · ห้ามเริ่มรายการใหม่</p><button type="button" disabled={inFlight} onClick={()=>void resolveMarker('cancel')}>ยืนยันยกเลิกรายการที่ยังไม่บันทึก</button><button type="button" disabled={inFlight} onClick={()=>void resolveMarker('finish')}>ตรวจรายการที่ปิดแล้ว</button></>}{storageState==='other-scope'&&<p role="alert">มีรายการนำเข้าค้างในงานอื่นของบัญชีนี้ · กลับไปเลือกงานเดิมก่อนนำเข้าใหม่</p>}{storageState==='checking'&&<p role="status">กำลังตรวจรายการนำเข้าค้าง</p>}{storageState==='stale-cancellable'&&<><p role="alert">พบรายการค้างจากคะแนนเต็มเดิม · ต้องยืนยันการยกเลิกก่อนนำเข้าใหม่ (ไม่เปลี่ยนคะแนนนักเรียน)</p><button type="button" disabled={inFlight} onClick={()=>void resolveStale()}>ตรวจสอบและยกเลิกรายการคะแนนเต็มเดิม</button></>}{storageState==='stale-reconcilable'&&<><p role="alert">พบ Receipt ของรายการคะแนนเต็มเดิม · ตรวจสอบและซิงก์ผลจากคะแนนที่บันทึกแล้วเท่านั้น</p><button type="button" disabled={inFlight} onClick={()=>void resolveStale(true)}>ตรวจสอบ Receipt และซิงก์รายการเดิม</button></>}{storageState==='stale-review'&&<p role="alert">รายการคะแนนเต็มเดิมต้องให้ผู้ดูแลตรวจสอบ · ไม่แสดงคะแนนเดิมและไม่นำเข้าซ้ำ</p>}{canSave&&<><label><input type="checkbox" checked={confirmed===signature} onChange={e=>setConfirmed(e.target.checked?signature:'')}/> {production?'ยืนยันรายการและคะแนนในตัวอย่างนี้':'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}</label><button type="button" disabled={confirmed!==signature} onClick={()=>void send()}>{production?'ยืนยันนำเข้าคะแนน':'ยืนยันนำเข้าคะแนน (Emulator)'}</button></>}
 {preview&&changes.length>50&&<p>เกิน 50 รายการ — ไม่แบ่งบันทึกอัตโนมัติ</p>}
 {preview&&!revisionsValid&&<p>ข้อมูลคะแนนเดิมไม่มีเวลารุ่นที่ตรวจสอบได้</p>}
 {pending&&<><p role="status">รายการค้างบนบัญชีนี้ {pending.rows.length} รายการ · {receiptExists?'พบ Receipt แล้ว แต่ยังต้องตรวจผลการซิงก์':'ยังไม่ยืนยันผลการบันทึก · ส่งซ้ำด้วยรายการเดิมเท่านั้น'}</p>
   <div className="score-table-scroll" role="region" aria-label="รายการคะแนนที่รอตรวจผล"><table className="sakura-score-table"><thead><tr><th>รหัส</th><th>คะแนนที่ยืนยัน</th></tr></thead><tbody>{pending.rows.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.score}</td></tr>)}</tbody></table></div>
   <button type="button" disabled={inFlight} onClick={()=>void send(true)}>ตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม</button>
   {!receiptExists&&<button type="button" disabled={inFlight} onClick={()=>void cancelPending()}>ยกเลิกเฉพาะรายการที่ยังไม่บันทึก</button>}</>}
 {saveMessage&&<p role="status">{saveMessage}</p>}</>}
 <small>XLSX: ใช้ชีตแรกและรหัสนักเรียนแบบข้อความ · {saveEnabled?(production?'Atomic Save — Production':'Atomic Save — Emulator only'):'Atomic Save ยังไม่เปิดใช้'}</small></details>
}
