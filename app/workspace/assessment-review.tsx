'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {CHARACTER_FIELDS,READING_FIELDS,ENGLISH_SELECTION,defaultAssessmentSelection,ASSESS_LEVELS,blankAssessment,assessmentReview,assessmentValues,type AssessmentDraft,type AssessmentSelection} from '../../lib/assessment-review';
import type {AcademicScope,academicPreview} from '../../lib/academic-bridge';
import {firebaseServices} from '../../lib/firebase';
import {loadPreset,savePreset} from '../../lib/assessment-preset-firestore';
import {presetToStored} from '../../lib/assessment-preset';
import {loadAssessment,saveAssessment} from '../../lib/assessment-firestore';
import {assessmentToStored,bulkAssessmentDrafts} from '../../lib/assessment-persistence';
import {savedAssessmentSgsPlan,type SavedAssessmentRow} from '../../lib/assessment-sgs-review';
import {scoreExportXlsx} from '../../lib/score-export-xlsx';
export default function AssessmentReview({scope,data}:{scope:AcademicScope;data:ReturnType<typeof academicPreview>}){
 const [drafts,setDrafts]=useState<Record<string,AssessmentDraft>>({}),[search,setSearch]=useState(''),[approved,setApproved]=useState(false),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [selection,setSelection]=useState<AssessmentSelection>(defaultAssessmentSelection);
 const [assessmentView,setAssessmentView]=useState<'student'|'table'>('student'),[focusedId,setFocusedId]=useState('');
 const [sgsGroup,setSgsGroup]=useState<'both'|'character'|'reading'>('both'),[sgsStudents,setSgsStudents]=useState<'all'|'selected'>('all');
 const [sgsMessage,setSgsMessage]=useState('');
 const [autoSave,setAutoSave]=useState(false),[picked,setPicked]=useState<string[]>([]),[bulkKind,setBulkKind]=useState<'character'|'reading'>('character'),[bulkLevel,setBulkLevel]=useState('3'),[overwrite,setOverwrite]=useState(false);
 const persistent=process.env.NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT==='true';
 const [preset,setPreset]=useState<{actor:string;revision:number;original:AssessmentSelection}|null>(null),[presetMessage,setPresetMessage]=useState('');
 const presetDirty=preset!==null&&JSON.stringify(presetToStored(selection))!==JSON.stringify(presetToStored(preset.original));

 const [loaded,setLoaded]=useState<{actor:string;revisions:Record<string,number>;original:Record<string,AssessmentDraft>}|null>(null);
 const dirtyIds=loaded?data.rows.map(r=>String(r.cells[0])).filter(id=>JSON.stringify(drafts[id]??blankAssessment())!==JSON.stringify(loaded.original[id])):[];

 function changeSelection(next:AssessmentSelection){setSelection(next);setApproved(false);setOpen(false);setMessage('')}
 function toggle(kind:'character'|'reading',n:number,on:boolean){changeSelection({...selection,[kind]:on?[...selection[kind],n].sort((a,b)=>a-b):selection[kind].filter(x=>x!==n)})}
 const lock=useRef(false),revision=useRef(0);useLayoutEffect(()=>()=>{revision.current++},[]);
 const sourceIdentity=JSON.stringify(data.table);
 const sourceReviewVersion=useRef(0);
 useLayoutEffect(()=>{
  setApproved(false);setOpen(false);
  return()=>{sourceReviewVersion.current++};
 },[sourceIdentity]);
 let table:ReturnType<typeof assessmentReview>|null=null,error='';
 try{table=assessmentReview(scope,data,drafts,selection)}catch(e){error=e instanceof Error?e.message:'ตรวจข้อมูลไม่ได้'}
 function edit(id:string,fn:(old:AssessmentDraft)=>AssessmentDraft){setApproved(false);setOpen(false);setMessage('');setDrafts(old=>({...old,[id]:fn(Object.hasOwn(old,id)?old[id]:blankAssessment())}))}
 const visible=data.rows.filter(r=>(String(r.cells[0])+' '+String(r.cells[1])).toLowerCase().includes(search.trim().toLowerCase()));
 const currentIndex=Math.max(0,visible.findIndex(r=>String(r.cells[0])===focusedId));
 const focused=visible[currentIndex],currentId=focused?String(focused.cells[0]):'';
 const currentDraft=currentId?(Object.hasOwn(drafts,currentId)?drafts[currentId]:blankAssessment()):blankAssessment();
 const selectedValues=[...selection.character.map(n=>currentDraft.character[n-1]),...selection.reading.map(n=>currentDraft.reading[n-1])];
 const filled=selectedValues.filter(v=>(ASSESS_LEVELS as readonly string[]).includes(v)).length;
 const editingDisabled=busy||(persistent&&!loaded);
 function stepStudent(delta:number){const row=visible[currentIndex+delta];if(row)setFocusedId(String(row.cells[0]))}
 function levelButtons(value:string,onChange:(v:string)=>void,label:string){
  return <div className="assessment-level-control"><span>{label}</span><div role="group" aria-label={label} className="assessment-level-buttons">{ASSESS_LEVELS.map(n=><button type="button" key={n} disabled={editingDisabled} aria-label={label+' ระดับ '+n} aria-pressed={value===n} onClick={()=>onChange(n)}>{n}</button>)}<button type="button" disabled={editingDisabled} aria-label={'ล้าง '+label} aria-pressed={value===''} onClick={()=>onChange('')}>—</button></div></div>
 }
 function level(value:string,onChange:(v:string)=>void,label:string){return <select aria-label={label} value={value} disabled={busy||(persistent&&!loaded)} onChange={e=>onChange(e.target.value)}><option value="">ยังไม่ประเมิน</option>{ASSESS_LEVELS.map(n=><option key={n} value={n}>{n}</option>)}</select>}

 async function loadCoursePreset(){
  if(!persistent||lock.current)return;
  if((presetDirty||!preset)&&!window.confirm('โหลดแม่แบบของรายวิชาและแทนที่หัวข้อที่เลือกอยู่? ผลประเมินเดิมจะไม่ถูกลบ'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;if(!actor){setPresetMessage('กรุณาเข้าสู่ระบบใหม่');return}
  lock.current=true;setBusy(true);const rev=revision.current;
  try{const value=await loadPreset(db,scope.course);if(rev!==revision.current||auth.currentUser?.uid!==actor)return;changeSelection(value.selection);setPreset({actor,revision:value.revision,original:value.selection});setPresetMessage(value.revision?'โหลดแม่แบบที่บันทึกแล้ว':'ยังไม่มีแม่แบบ · เลือกหัวข้อแล้วบันทึกได้')}
  catch(e){if(rev===revision.current){setPreset(null);setPresetMessage(e instanceof Error?e.message:'โหลดแม่แบบไม่ได้')}}
  finally{lock.current=false;if(rev===revision.current)setBusy(false)}
 }
 async function saveCoursePreset(){
  if(!persistent||!preset||lock.current)return;
  const {db,auth}=firebaseServices();if(auth.currentUser?.uid!==preset.actor){setPresetMessage('บัญชีเปลี่ยน กรุณาโหลดใหม่');return}
  if(!window.confirm('บันทึกหัวข้อประเมินสำหรับรายวิชาและห้องนี้? ไม่แก้ผลประเมินนักเรียน'))return;
  lock.current=true;setBusy(true);const rev=revision.current;
  try{const value=await savePreset(db,scope.course,preset.actor,preset.revision,selection);if(rev===revision.current&&auth.currentUser?.uid===preset.actor){setPreset({...preset,revision:value.revision,original:selection});setPresetMessage(value.changed?'บันทึกแม่แบบแล้ว':'แม่แบบตรงกับที่บันทึกไว้แล้ว')}}
  catch(e){if(rev===revision.current)setPresetMessage(e instanceof Error?e.message:'บันทึกแม่แบบไม่ได้')}
  finally{lock.current=false;if(rev===revision.current)setBusy(false)}
 }
 async function loadDrafts(){
  if(!persistent||lock.current)return;
  if((loaded?dirtyIds.length:Object.keys(drafts).length)&&!window.confirm('โหลดข้อมูลจากระบบและแทนที่ฉบับร่างที่ยังไม่บันทึก?'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;
  if(!actor){setMessage('กรุณาเข้าสู่ระบบใหม่');return}
  setAutoSave(false);lock.current=true;setBusy(true);setApproved(false);setOpen(false);const rev=revision.current;
  try{
   const next:Record<string,AssessmentDraft>={},revisions:Record<string,number>={};
   const ids=data.rows.map(r=>String(r.cells[0]));
   for(let i=0;i<ids.length;i+=12){
    const batch=ids.slice(i,i+12);
    const results=await Promise.all(batch.map(id=>loadAssessment(db,scope.course,id)));
    if(rev!==revision.current||auth.currentUser?.uid!==actor)return;
    batch.forEach((id,j)=>{next[id]=results[j].draft;revisions[id]=results[j].revision});
   }
   setDrafts(next);setLoaded({actor,revisions,original:next});setMessage('โหลดฉบับร่างจาก Firebase แล้ว '+ids.length+' คน');
  }catch{if(rev===revision.current){setLoaded(null);setMessage('โหลดไม่ได้ · ตรวจสอบการเชื่อมต่อและสิทธิ์ ไม่อนุญาตให้บันทึกจนกว่าจะโหลดสำเร็จ')}}
  finally{lock.current=false;if(rev===revision.current)setBusy(false)}
 }
 async function saveDrafts(){
  if(!persistent||!loaded||lock.current||!dirtyIds.length)return;
  const batchIds=dirtyIds.slice(0,50);
  try{batchIds.forEach(id=>assessmentToStored(drafts[id]??blankAssessment()))}catch(e){setAutoSave(false);setMessage(e instanceof Error?e.message:'ตรวจสอบผลประเมินก่อนบันทึก');return}
  const {auth,db}=firebaseServices();if(auth.currentUser?.uid!==loaded.actor){setAutoSave(false);setMessage('บัญชีเปลี่ยน กรุณาโหลดใหม่');return}
  lock.current=true;setBusy(true);setApproved(false);setOpen(false);const rev=revision.current;
  const revisions={...loaded.revisions},original={...loaded.original};let done=0;
  try{
   for(const id of batchIds){
    if(rev!==revision.current||auth.currentUser?.uid!==loaded.actor){if(rev===revision.current)setAutoSave(false);break;}
    const draft=drafts[id]??blankAssessment();
    const saved=await saveAssessment(db,scope.course,id,loaded.actor,revisions[id],draft);
    revisions[id]=saved.revision;original[id]=draft;done++;
   }
   if(rev===revision.current)setMessage('บันทึกฉบับร่างแล้ว '+done+'/'+batchIds.length+' คน');
  }catch(e){if(rev===revision.current){setAutoSave(false);setMessage('บันทึกได้ '+done+'/'+batchIds.length+' คน · หยุด Auto Save เมื่อพบข้อผิดพลาด: '+(e instanceof Error?e.message:'ตรวจสอบสิทธิ์หรือข้อมูล'))}}
  finally{lock.current=false;if(rev===revision.current){setLoaded({...loaded,revisions,original});setBusy(false)}}
 }
 useEffect(()=>{
  if(!persistent||!autoSave||!loaded||busy||!dirtyIds.length)return;
  const timer=window.setTimeout(()=>void saveDrafts(),1200);
  return()=>window.clearTimeout(timer);
 });
 useEffect(()=>{
  if(!(persistent?dirtyIds.length||presetDirty:Object.values(drafts).some(d=>JSON.stringify(d)!==JSON.stringify(blankAssessment()))))return;
  function warn(event:BeforeUnloadEvent){event.preventDefault();event.returnValue=''}
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[persistent,dirtyIds.length,presetDirty,drafts]);
 let bulkPlan:ReturnType<typeof bulkAssessmentDrafts>|null=null,bulkError='';
 if(picked.length&&selection[bulkKind].length){try{bulkPlan=bulkAssessmentDrafts({drafts,roster:data.rows.map(r=>String(r.cells[0])),ids:picked,kind:bulkKind,topics:selection[bulkKind],level:bulkLevel,overwrite})}catch(e){bulkError=e instanceof Error?e.message:'ตรวจสอบไม่ได้'}}
 function applyBulk(){
  if(busy||(persistent&&!loaded)||!bulkPlan?.changed)return;
  if(!window.confirm('ยืนยันแก้ไขฉบับร่าง '+bulkPlan.changed+' ช่อง'+(overwrite?' (รวมค่าประเมินเดิม)':'' )+'?'))return;
  setDrafts(bulkPlan.drafts);setApproved(false);setOpen(false);setMessage('แก้ไขฉบับร่าง '+bulkPlan.changed+' ช่อง · ข้าม '+bulkPlan.skipped+' ช่อง');
 }
 const sgsSelection:AssessmentSelection={character:sgsGroup==='reading'?[]:selection.character.filter(n=>ENGLISH_SELECTION.character.includes(n)),reading:sgsGroup==='character'?[]:selection.reading.filter(n=>ENGLISH_SELECTION.reading.includes(n))};
 const sgsRoster=data.rows.map(r=>String(r.cells[0])),sgsIds=sgsStudents==='all'?sgsRoster:picked;
 async function downloadSavedAssessment(){
  if(!persistent||!loaded||dirtyIds.length||lock.current||!sgsIds.length)return;
  if(!window.confirm('ตรวจสอบผลประเมินที่บันทึกแล้วและเตรียมไฟล์สำหรับ '+sgsIds.length+' คน? ไม่กรอกลง SGS จริง'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;
  if(!actor||actor!==loaded.actor){setSgsMessage('บัญชีเปลี่ยน กรุณาโหลดฉบับร่างใหม่');return}
  lock.current=true;setBusy(true);setSgsMessage('');const rev=revision.current;
  try{
   const saved:Record<string,SavedAssessmentRow>={};
   for(let i=0;i<sgsIds.length;i+=12){
    const ids=sgsIds.slice(i,i+12),rows=await Promise.all(ids.map(id=>loadAssessment(db,scope.course,id)));
    if(rev!==revision.current||auth.currentUser?.uid!==actor)return;
    ids.forEach((id,j)=>{const row=rows[j];if(!Object.hasOwn(loaded.revisions,id)||row.revision!==loaded.revisions[id]||JSON.stringify(assessmentToStored(row.draft))!==JSON.stringify(assessmentToStored(loaded.original[id])))throw Error('ผลประเมินเปลี่ยนหลังโหลด กรุณาโหลดใหม่');Object.defineProperty(saved,id,{value:row,enumerable:true,writable:true,configurable:true})});
   }
   const plan=savedAssessmentSgsPlan({scope,roster:sgsRoster,ids:sgsIds,selection:sgsSelection,saved,createdAt:new Date().toISOString()});
   if(!plan.cells.length){setSgsMessage('ไม่มีผลประเมินที่พร้อมเตรียมส่ง · ช่องว่าง '+plan.blank+' ช่อง');return}
   const url=URL.createObjectURL(new Blob([plan.json],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-sgs-assessment-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setSgsMessage('เตรียมไฟล์ตรวจทาน '+plan.students+' คน · '+plan.cells.length+' ช่อง · เว้นช่องที่ยังไม่ประเมิน '+plan.blank+' ช่อง');
  }catch(e){if(rev===revision.current)setSgsMessage(e instanceof Error?e.message:'เตรียมไฟล์ไม่ได้')}
  finally{lock.current=false;if(rev===revision.current)setBusy(false)}
 }
 async function download(){
  if(!table||!open||!approved||lock.current||(persistent&&!loaded))return;lock.current=true;setBusy(true);const rev=revision.current;const sourceRev=sourceReviewVersion.current;
  try{const bytes=await scoreExportXlsx(table);if(rev!==revision.current||sourceRev!==sourceReviewVersion.current)return;const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-pp5-review.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('ส่งออกฉบับตรวจทานแล้ว · เก็บไฟล์เป็นส่วนตัว')}
  catch{if(rev===revision.current)setMessage('ส่งออกไม่ได้')}finally{lock.current=false;if(rev===revision.current)setBusy(false)}
 }
 return <section className="panel assessment-studio"><h3>ผลประเมิน ปพ.5</h3><div className="assessment-mini-stats"><div><small>นักเรียน</small><strong>{data.rows.length}</strong></div><div><small>หัวข้อที่เลือก</small><strong>{selection.character.length+selection.reading.length}</strong></div><div><small>เลือกประเมิน</small><strong>{picked.length}</strong></div></div><p>ฉบับร่างรายวิชา {scope.subject} · ห้อง {scope.room} · เทอม {scope.term} · รายชื่อจากคะแนนที่ตรวจทาน ไม่ใช่แบบ ปพ.5 ทางการ</p><p>หัวข้อคุณลักษณะ 8 ด้านเป็นแม่แบบตั้งต้น ให้ครูตรวจเกณฑ์ของโรงเรียนก่อนใช้ ระดับ 0–3 ต้องกรอกโดยครูเอง ไม่คำนวณจาก Coin, Merit, คะแนนสอบ หรือการส่งงาน · ช่องว่าง = ยังไม่ประเมิน · 0 เป็นค่าที่ครูตั้งใจเลือก</p>{persistent&&<section><h4>ฉบับร่างผลประเมิน · Firebase (ทดลอง)</h4><div className="filters"><button type="button" disabled={busy} onClick={()=>void loadDrafts()}>โหลดฉบับร่างจากระบบ</button><button type="button" disabled={busy||!loaded||!dirtyIds.length} onClick={()=>void saveDrafts()}>บันทึกฉบับร่าง {Math.min(dirtyIds.length,50)} คน</button><label><input type="checkbox" checked={autoSave} disabled={busy||!loaded} onChange={e=>setAutoSave(e.target.checked)}/> Auto Save หลังหยุดแก้ไข</label></div><p>{loaded?'โหลดแล้ว · ยังไม่บันทึก '+dirtyIds.length+' คน':'โหลดฉบับร่างก่อนแก้ไขเพื่อป้องกันการทับข้อมูลเดิม'} · บันทึกครั้งละไม่เกิน 50 คน · Auto Save หยุดเมื่อพบข้อผิดพลาด · รอให้จำนวนยังไม่บันทึกเป็น 0 ก่อนออกจากหน้า · ไม่ใช่การส่ง SGS</p></section>}<fieldset disabled={busy} className="assessment-settings"><legend>แม่แบบประเมิน</legend>{persistent&&<section><div className="filters"><button type="button" onClick={()=>void loadCoursePreset()}>โหลดแม่แบบประจำวิชา</button><button type="button" disabled={!preset||(!presetDirty&&preset.revision>0)} onClick={()=>void saveCoursePreset()}>บันทึกแม่แบบประจำวิชา</button></div><p>{preset?(presetDirty?'มีการแก้ไขแม่แบบที่ยังไม่บันทึก':preset.revision?'ใช้แม่แบบที่บันทึกไว้':'ยังไม่ได้บันทึกแม่แบบครั้งแรก'):'โหลดแม่แบบก่อนบันทึก'} · แยกตามชุดการสอน · ไม่ลบผลประเมินเดิม</p><p role="status">{presetMessage}</p></section>}<div className="assessment-presets"><button type="button" aria-pressed={JSON.stringify(selection)===JSON.stringify(ENGLISH_SELECTION)} onClick={()=>changeSelection({character:[...ENGLISH_SELECTION.character],reading:[...ENGLISH_SELECTION.reading]})}>ภาษาอังกฤษ · 2, 4, 5</button><button type="button" aria-pressed={JSON.stringify(selection)===JSON.stringify(defaultAssessmentSelection())} onClick={()=>changeSelection(defaultAssessmentSelection())}>ทุกข้อ</button></div><details className="assessment-fold"><summary>ปรับหัวข้อรายข้อ</summary><strong>คุณลักษณะอันพึงประสงค์</strong><div className="filters">{CHARACTER_FIELDS.map((x,i)=><label key={x}><input type="checkbox" checked={selection.character.includes(i+1)} onChange={e=>toggle('character',i+1,e.target.checked)}/>{i+1}. {x}</label>)}</div><strong>อ่าน คิด วิเคราะห์ เขียน</strong><div className="filters">{READING_FIELDS.map(n=><label key={n}><input type="checkbox" checked={selection.reading.includes(n)} onChange={e=>toggle('reading',n,e.target.checked)}/>ข้อ {n}</label>)}</div><small>หัวข้ออ่าน คิด วิเคราะห์ เขียนใช้เลขข้อชั่วคราวจนกว่าจะยืนยันชื่อจากเกณฑ์โรงเรียน · ข้อที่ไม่เลือกจะซ่อนจากหน้ากรอก และเว้นว่างใน Excel โดยไม่ลบค่าฉบับร่าง · ผลรวมกรอกเอง</small></details></fieldset><label>ค้นหาชื่อ / รหัส<input value={search} onChange={e=>setSearch(e.target.value)}/></label><details className="assessment-fold"><summary>ประเมินหลายคน · เลือก {picked.length} คน</summary><fieldset disabled={busy||(persistent&&!loaded)}><legend>กำหนดระดับประเมิน</legend><div className="filters"><button type="button" onClick={()=>setPicked([...new Set([...picked,...visible.map(r=>String(r.cells[0]))])])}>เลือกนักเรียนที่แสดงทั้งหมด</button><button type="button" onClick={()=>setPicked([])}>ล้างการเลือก</button></div><p>เลือก {picked.length} คน (รวมคนที่ซ่อนด้วยการค้นหา)</p><label>ประเภท<select value={bulkKind} onChange={e=>setBulkKind(e.target.value as 'character'|'reading')}><option value="character">คุณลักษณะ</option><option value="reading">อ่าน คิด วิเคราะห์ เขียน</option></select></label><p>หัวข้อที่จะประเมิน: {selection[bulkKind].join(', ')||'ยังไม่เลือก'}</p><label>ระดับ<select value={bulkLevel} onChange={e=>setBulkLevel(e.target.value)}>{ASSESS_LEVELS.map(n=><option key={n} value={n}>{n}</option>)}</select></label><label><input type="checkbox" checked={overwrite} onChange={e=>setOverwrite(e.target.checked)}/> อนุญาตแก้ค่าที่ประเมินไว้แล้ว (ค่าเริ่มต้นเติมเฉพาะช่องว่าง)</label>{bulkError&&<p role="alert">{bulkError}</p>}{bulkPlan&&<p>เปลี่ยน {bulkPlan.changed} ช่อง · ข้าม {bulkPlan.skipped} ช่อง</p>}<button type="button" disabled={!bulkPlan?.changed} onClick={applyBulk}>ตรวจและประเมินกลุ่มที่เลือก</button></fieldset></details><div className="assessment-view-toolbar"><h4>ประเมินนักเรียน</h4><div role="group" aria-label="รูปแบบการประเมิน"><button type="button" aria-pressed={assessmentView==='student'} onClick={()=>setAssessmentView('student')}>รายคน</button><button type="button" aria-pressed={assessmentView==='table'} onClick={()=>setAssessmentView('table')}>ตารางทั้งห้อง</button></div></div>
 {assessmentView==='student'&&<>{focused?<article className="assessment-student-card">
  <div className="assessment-student-nav"><button type="button" aria-label="นักเรียนคนก่อน" disabled={currentIndex===0} onClick={()=>stepStudent(-1)}>‹</button><label>นักเรียน {currentIndex+1}/{visible.length}<select aria-label="เลือกนักเรียนรายคน" value={currentId} onChange={e=>setFocusedId(e.target.value)}>{visible.map(r=><option key={String(r.cells[0])} value={String(r.cells[0])}>{String(r.cells[1])} · {String(r.cells[0])}</option>)}</select></label><button type="button" aria-label="นักเรียนคนถัดไป" disabled={currentIndex>=visible.length-1} onClick={()=>stepStudent(1)}>›</button></div>
  <div className="assessment-student-progress"><span>กรอกหัวข้อแล้ว <strong>{filled}/{selectedValues.length}</strong></span><progress max={selectedValues.length||1} value={filled} aria-label="จำนวนหัวข้อที่กรอกแล้ว"/></div>
  <label className="assessment-pick-student"><input type="checkbox" checked={picked.includes(currentId)} disabled={editingDisabled} onChange={e=>setPicked(old=>e.target.checked?[...new Set([...old,currentId])]:old.filter(id=>id!==currentId))}/> เลือกไว้สำหรับประเมินหลายคน</label>
  {selection.character.length>0&&<section className="assessment-student-group"><h4>คุณลักษณะอันพึงประสงค์</h4>{selection.character.map(n=><div key={n}>{levelButtons(currentDraft.character[n-1],v=>edit(currentId,old=>({...old,character:old.character.map((a,j)=>j===n-1?v:a)})),n+'. '+CHARACTER_FIELDS[n-1])}</div>)}</section>}
  {selection.reading.length>0&&<section className="assessment-student-group"><h4>อ่าน คิด วิเคราะห์ เขียน</h4>{selection.reading.map(n=><div key={n}>{levelButtons(currentDraft.reading[n-1],v=>edit(currentId,old=>({...old,reading:old.reading.map((a,j)=>j===n-1?v:a)})),'ข้อ '+n)}</div>)}</section>}
  <details className="assessment-fold"><summary>ผลรวมและเวลาเรียน</summary>{levelButtons(currentDraft.characterOverall,v=>edit(currentId,old=>({...old,characterOverall:v})),'คุณลักษณะรวม')}{levelButtons(currentDraft.readingOverall,v=>edit(currentId,old=>({...old,readingOverall:v})),'อ่าน คิด วิเคราะห์ เขียน รวม')}<div className="assessment-hours"><label>เวลาเรียนทั้งหมด (ชม.)<input inputMode="decimal" maxLength={10} disabled={editingDisabled} value={currentDraft.planned} onChange={e=>edit(currentId,old=>({...old,planned:e.target.value}))}/></label><label>เวลาเข้าเรียน (ชม.)<input inputMode="decimal" maxLength={10} disabled={editingDisabled} value={currentDraft.attended} onChange={e=>edit(currentId,old=>({...old,attended:e.target.value}))}/></label></div></details>
  <small>ระดับ 0 คือค่าประเมินจริง · — คือยังไม่ประเมิน</small><button className="assessment-next-student" type="button" disabled={currentIndex>=visible.length-1} onClick={()=>stepStudent(1)}>นักเรียนคนถัดไป ›</button>
 </article>:<p role="status">ไม่พบนักเรียนตามคำค้นหา</p>}</>}
 <div hidden={assessmentView!=='table'} className="assessment-table-view"><small>เลื่อนตารางไปทางขวาเพื่อดูหัวข้อเพิ่มเติม</small><div className="score-table-scroll assessment-table" role="region" aria-label="ตารางประเมินนักเรียน" tabIndex={0} style={{maxHeight:480,overflow:'auto'}}><table className="sakura-score-table"><thead><tr><th>เลือก</th><th>นักเรียน</th>{CHARACTER_FIELDS.map((x,i)=>selection.character.includes(i+1)?<th key={x}>{i+1}. {x}</th>:null)}{READING_FIELDS.map(n=>selection.reading.includes(n)?<th key={'reading-'+n}>อ่าน คิด วิเคราะห์ เขียน ข้อ {n}</th>:null)}<th>คุณลักษณะรวม</th><th>อ่าน คิด วิเคราะห์ เขียน</th><th>เวลาเรียนทั้งหมด (ชม.)</th><th>เวลาเข้าเรียน (ชม.)</th></tr></thead><tbody>{visible.map(r=>{
 const id=String(r.cells[0]),d=Object.hasOwn(drafts,id)?drafts[id]:blankAssessment();let valid=true;try{assessmentValues(d,selection)}catch{valid=false}
 return <tr key={id}><td><input type="checkbox" aria-label={'เลือก '+id} checked={picked.includes(id)} disabled={busy||(persistent&&!loaded)} onChange={e=>setPicked(old=>e.target.checked?[...new Set([...old,id])]:old.filter(x=>x!==id))}/></td><th>{String(r.cells[1])} · {id}{!valid&&<small role="alert">ตรวจข้อมูล</small>}</th>{CHARACTER_FIELDS.map((x,i)=>selection.character.includes(i+1)?<td key={x}>{level(d.character[i],v=>edit(id,old=>({...old,character:old.character.map((a,j)=>i===j?v:a)})),x+' '+id)}</td>:null)}{READING_FIELDS.map(n=>selection.reading.includes(n)?<td key={'reading-'+n}>{level(d.reading[n-1],v=>edit(id,old=>({...old,reading:old.reading.map((a,j)=>j===n-1?v:a)})),'อ่านคิดเขียนข้อ '+n+' '+id)}</td>:null)}<td>{level(d.characterOverall,v=>edit(id,old=>({...old,characterOverall:v})),'คุณลักษณะรวม '+id)}</td><td>{level(d.readingOverall,v=>edit(id,old=>({...old,readingOverall:v})),'อ่าน คิด วิเคราะห์ เขียน '+id)}</td><td><input aria-label={'เวลาเรียนทั้งหมด '+id} inputMode="decimal" maxLength={10} disabled={busy||(persistent&&!loaded)} value={d.planned} onChange={e=>edit(id,old=>({...old,planned:e.target.value}))} style={{width:90}}/></td><td><input aria-label={'เวลาเข้าเรียน '+id} inputMode="decimal" maxLength={10} disabled={busy||(persistent&&!loaded)} value={d.attended} onChange={e=>edit(id,old=>({...old,attended:e.target.value}))} style={{width:90}}/></td></tr>
 })}</tbody></table></div></div><p>เวลาเรียนเป็นช่องกรอกตรวจทาน ไม่ได้เชื่อมระบบเช็กชื่อหรือสรุป มส อัตโนมัติ · ข้อมูลที่ยังไม่ประเมินจะคงว่าง · {persistent?'บันทึกฉบับร่างก่อนออกจากหน้า แล้วโหลดใหม่เมื่อกลับมา':'แผนฉบับร่างจะหายเมื่อออกจากหน้านี้หรือข้อมูลต้นทางเปลี่ยน'}</p>{persistent&&<fieldset disabled={busy||!loaded||dirtyIds.length>0}><legend>SGS Assistant · เตรียมผลประเมินที่บันทึกแล้ว</legend><p>ใช้เฉพาะข้อ 2, 4, 5 ที่เลือกในแม่แบบด้านบน · ไม่ส่งผลรวม เวลาเรียน หรือช่องว่าง · ระดับ 0 ยังคงเป็น 0</p><label>กลุ่มผลประเมิน<select value={sgsGroup} onChange={e=>{setSgsGroup(e.target.value as typeof sgsGroup);setSgsMessage('')}}><option value="both">ทั้งสองกลุ่ม</option><option value="character">คุณลักษณะ</option><option value="reading">อ่าน คิด วิเคราะห์ เขียน</option></select></label><label>นักเรียน<select value={sgsStudents} onChange={e=>{setSgsStudents(e.target.value as typeof sgsStudents);setSgsMessage('')}}><option value="all">ทั้งห้อง</option><option value="selected">เฉพาะนักเรียนที่เลือกในตาราง</option></select></label><p>คุณลักษณะ {sgsSelection.character.join(', ')||'ไม่เลือก'} · อ่านคิดเขียน {sgsSelection.reading.join(', ')||'ไม่เลือก'} · {sgsIds.length} คน</p><button type="button" disabled={!sgsIds.length||(!sgsSelection.character.length&&!sgsSelection.reading.length)} onClick={()=>void downloadSavedAssessment()}>ตรวจสอบและดาวน์โหลดไฟล์ผลประเมิน SGS</button><small>ไฟล์ส่วนตัวสำหรับตรวจทานและพัฒนา adapter ในอนาคต · Extension รุ่นทดลองยังไม่รับข้อมูลจริง · ไม่ใช่ใบยืนยันการกรอก SGS</small></fieldset>}{persistent&&<p role="status">{dirtyIds.length?'บันทึกฉบับร่างทั้งหมดก่อนเตรียมไฟล์ SGS · ':''}{sgsMessage}</p>}{error&&<p role="alert">{error}</p>}<button type="button" disabled={!table||busy||(persistent&&!loaded)} onClick={()=>{setOpen(v=>!v);setApproved(false)}}>{open?'ปิดตัวอย่าง':'ตรวจตัวอย่างไฟล์'}</button>
 {open&&table&&<><div className="score-table-scroll" style={{maxHeight:300,overflow:'auto'}}><table><thead><tr>{table[4].map((x,i)=><th key={i}>{x}</th>)}</tr></thead><tbody>{table.slice(5).map(row=><tr key={String(row[0])}>{row.map((v,i)=><td key={i}>{v===null?'—':typeof v==='number'?v.toLocaleString('th-TH',{maximumFractionDigits:8}):v}</td>)}</tr>)}</tbody></table></div><label><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/> ตรวจรายชื่อ คะแนน การประเมิน และเวลาเรียนแล้ว ยืนยันดาวน์โหลดฉบับร่าง</label><button type="button" disabled={!approved||busy} onClick={()=>void download()}>ดาวน์โหลด XLSX ฉบับเตรียม ปพ.5</button></>}<p role="status">{message}</p></section>
}
