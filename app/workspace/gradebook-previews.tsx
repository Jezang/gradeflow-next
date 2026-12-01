'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {firebaseServices} from '../../lib/firebase';
import {loadWorkCategory,saveWorkCategory} from '../../lib/assignment-memory-firestore';
import {restoreWorkCategories,changedWorkCategories,validateWorkCategory,type WorkCategory} from '../../lib/assignment-memory';
import {loadGradingProfile,saveGradingProfile} from '../../lib/grading-profile-firestore';
import {gradingProfileToStored} from '../../lib/grading-profile';
import {loadBonus,saveBonus} from '../../lib/bonus-firestore';
import {blankBonus,prepareBonusSaveBatch} from '../../lib/bonus-persistence';
import type {BonusDraft} from '../../lib/bulk-bonus';
import AcademicBridge from './academic-bridge';
import type {AcademicScope} from '../../lib/academic-bridge';
import BulkBonus from './bulk-bonus';
import { previewBulkRoster, type RosterPreviewRow } from '../../lib/bulk-roster-preview';
import { summarizeWeightedGrades, type GradeWork } from '../../lib/weighted-grade-preview';
import ExamRoundingControls from './exam-rounding-controls';
import {TOTAL_ROUNDING_DEFAULT,isStandardCourse,previewTermTotal,gradeFromTotal,parseOptionalBonus} from '../../lib/term-total-preview';
import type {RoundingPolicy} from '../../lib/score-rounding';
import {parseCriteria,GRADE_LABELS,standardCourseCategories,allWorksCategorized} from '../../lib/smart-criteria';

const rosterStatus: Record<RosterPreviewRow['status'], string> = {
 new: 'ยังไม่อยู่ในรายวิชา · ต้องตรวจห้อง',
 reactivate: 'รายชื่อเดิมที่ปิดใช้งาน · ต้องตรวจห้อง',
 enrolled: 'อยู่ในรายวิชาแล้ว',
 unavailable: 'ไม่พบข้อมูลกลางที่เปิดใช้งาน',
 invalid: 'รูปแบบรหัสไม่ถูกต้อง',
};

function RosterRoomConfirmation({ roomId, count }: { roomId: string; count: number }) {
 const [checked, setChecked] = useState(false);
 return <div>
  <label>
   <input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
   ตรวจจากรายชื่อห้อง {roomId} แล้วว่านักเรียนทั้ง {count} คนที่ต้องตรวจห้องอยู่ในห้องนี้
  </label>
  <p role="status">{checked ? 'ยืนยันห้องสำหรับตัวอย่างนี้แล้ว' : 'ยังไม่ได้ยืนยันห้อง'} · ขั้นตอนนี้ใช้ตรวจตัวอย่างเท่านั้น</p>
 </div>;
}

export function BulkRosterPreview({ roomId, ready, students, roster }: {
 roomId: string;
 ready: boolean;
 students: { id: string; name: string; active: boolean }[];
 roster: { id: string; active: boolean }[];
}) {
 const [raw, setRaw] = useState('');
 const [confirmed, setConfirmed] = useState('');
 const preview = ready && confirmed.trim() ? previewBulkRoster(confirmed, students, roster) : null;
 const candidates = preview?.filter(row => row.status === 'new' || row.status === 'reactivate') ?? [];
 return <section className="panel roster-preview-panel">
  <h2>ตรวจรายชื่อก่อนเพิ่มหลายคน</h2>
  <p>ห้อง {roomId} · ระบบตรวจรหัสกับทะเบียนกลางและรายชื่อรายวิชา โปรดตรวจว่านักเรียนอยู่ในห้องนี้ก่อนเพิ่มหรือเปิดใช้งานอีกครั้ง</p>
  <form onSubmit={event => { event.preventDefault(); if (ready) setConfirmed(raw); }}>
   <label>รหัสนักเรียน คั่นด้วยบรรทัดใหม่หรือจุลภาค
    <textarea rows={4} maxLength={32000} value={raw} disabled={!ready}
     onChange={event => { setRaw(event.target.value); setConfirmed(''); }} />
   </label>
   <button disabled={!ready || !raw.trim()}>ตรวจรายชื่อสำหรับห้อง {roomId}</button>
  </form>
  {!ready && <p role="status">ต้องมีข้อมูลกลางและรายชื่อรายวิชาจากเซิร์ฟเวอร์ครบก่อนตรวจ</p>}
  {ready && confirmed.trim() && !preview && <p role="alert">ตรวจได้สูงสุด 500 รหัส</p>}
  {preview && <>
   <p role="status">ต้องตรวจห้องก่อนเพิ่มหรือเปิดใช้งาน {candidates.length} จาก {preview.length} รหัส</p>
   <div className="score-table-scroll" tabIndex={0} role="region" aria-label="ตัวอย่างรายชื่อ"><table className="sakura-score-table">
    <thead><tr><th scope="col">รหัส</th><th scope="col">ชื่อ</th><th scope="col">สถานะ</th></tr></thead>
    <tbody>{preview.map(row => <tr key={row.id}><td>{row.id}</td><td>{row.name ?? '—'}</td>
     <td>{rosterStatus[row.status]}</td></tr>)}</tbody>
   </table></div>
   {candidates.length > 0 && <RosterRoomConfirmation
    key={JSON.stringify([roomId, preview])} roomId={roomId} count={candidates.length} />}
  </>}
 </section>;
}

const initialCategories = standardCourseCategories();
const thresholds = [80, 75, 70, 65, 60, 55, 50];

export function WeightedGradePreview({ students, works, scope }: {
 scope?: AcademicScope;
 students: { id: string; name: string }[];
 works: GradeWork[];
}) {
 const [categories, setCategories] = useState(initialCategories);
 const [assignments, setAssignments] = useState<Record<string, number>>({});
 const [draft, setDraft] = useState(thresholds.join(', '));
 const [bonusEnabled,setBonusEnabled]=useState(false),[bonuses,setBonuses]=useState<Record<string,{mid:string;final:string}>>({}),[totalPolicy,setTotalPolicy]=useState<RoundingPolicy>({...TOTAL_ROUNDING_DEFAULT});
 const standard=isStandardCourse(categories);
 const persistentBonus=!!scope&&process.env.NEXT_PUBLIC_TERM_BONUS_PILOT==='true';
 const [bonusAutoSave,setBonusAutoSave]=useState(false);
 const bonusRosterSignature=JSON.stringify(students.map(s=>s.id).sort());
 const [bonusLoaded,setBonusLoaded]=useState<{actor:string;course:string;signature:string;revisions:Record<string,number>;original:Record<string,BonusDraft>}|null>(null),[bonusBusy,setBonusBusy]=useState(false),[bonusMessage,setBonusMessage]=useState('');
 const bonusLock=useRef(false),bonusGeneration=useRef(0);
 useLayoutEffect(()=>()=>{bonusGeneration.current++},[scope?.course,bonusRosterSignature]);
 useEffect(()=>{setBonusAutoSave(false)},[scope?.course,bonusRosterSignature]);
 const loadedBonus=bonusLoaded&&bonusLoaded.course===scope?.course&&bonusLoaded.signature===bonusRosterSignature?bonusLoaded:null;
 const activeBonus=standard&&bonusEnabled&&(!persistentBonus||!!loadedBonus);
 const dirtyBonus=loadedBonus?students.map(s=>s.id).filter(id=>JSON.stringify(bonuses[id]??blankBonus())!==JSON.stringify(loadedBonus.original[id]??blankBonus())):[];
 useEffect(()=>{
  if(!persistentBonus||!dirtyBonus.length)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[persistentBonus,dirtyBonus.length]);
 async function loadBonuses(){
  if(!scope||!persistentBonus||bonusLock.current)return;
  if((loadedBonus?dirtyBonus.length:Object.keys(bonuses).length)&&!window.confirm('โหลดคะแนนเสริมจากระบบและแทนที่ฉบับร่างที่ยังไม่บันทึก?'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;if(!actor){setBonusMessage('กรุณาเข้าสู่ระบบใหม่');return}
  const course=scope.course,generation=bonusGeneration.current,ids=students.map(s=>s.id);
  setBonusAutoSave(false);bonusLock.current=true;setBonusBusy(true);setBonusMessage('');
  try{
   if(!ids.length||ids.length>500||new Set(ids).size!==ids.length)throw Error('รายชื่อไม่ถูกต้อง');
   const next:Record<string,BonusDraft>={},revisions:Record<string,number>={};
   for(let i=0;i<ids.length;i+=12){const group=ids.slice(i,i+12),results=await Promise.all(group.map(id=>loadBonus(db,course,id)));if(generation!==bonusGeneration.current||auth.currentUser?.uid!==actor)return;group.forEach((id,j)=>{Object.defineProperty(next,id,{value:results[j].draft,enumerable:true,writable:true,configurable:true});Object.defineProperty(revisions,id,{value:results[j].revision,enumerable:true,writable:true,configurable:true})})}
   setBonuses(next);setBonusLoaded({actor,course,signature:bonusRosterSignature,revisions,original:next});setBonusMessage('โหลดคะแนนเสริมแล้ว '+ids.length+' คน · เลือกเปิดใช้งานเพื่อคำนวณ');
  }catch(e){if(generation===bonusGeneration.current){setBonusLoaded(null);setBonusMessage(e instanceof Error?e.message:'โหลดคะแนนเสริมไม่ได้')}}
  finally{bonusLock.current=false;setBonusBusy(false)}
 }
 async function saveBonuses(){
  if(!scope||!persistentBonus||!loadedBonus||bonusLock.current||!dirtyBonus.length)return;
  let batch:ReturnType<typeof prepareBonusSaveBatch>;
  try{batch=prepareBonusSaveBatch(dirtyBonus.slice(0,50),bonuses,loadedBonus.revisions)}catch(e){setBonusAutoSave(false);setBonusMessage(e instanceof Error?e.message:'คะแนนเสริมไม่ถูกต้อง');return}
  const {db,auth}=firebaseServices();if(auth.currentUser?.uid!==loadedBonus.actor){setBonusAutoSave(false);setBonusMessage('บัญชีเปลี่ยน กรุณาโหลดใหม่');return}
  bonusLock.current=true;setBonusBusy(true);setBonusMessage('');const generation=bonusGeneration.current;
  const revisions={...loadedBonus.revisions},original={...loadedBonus.original};let saved=0;
  try{for(const item of batch){if(generation!==bonusGeneration.current||auth.currentUser?.uid!==loadedBonus.actor){if(generation===bonusGeneration.current)setBonusAutoSave(false);break;}const {id,draft:value,revision}=item;const result=await saveBonus(db,scope.course,id,loadedBonus.actor,revision,value);Object.defineProperty(revisions,id,{value:result.revision,enumerable:true,writable:true,configurable:true});Object.defineProperty(original,id,{value,enumerable:true,writable:true,configurable:true});saved++}
  if(generation===bonusGeneration.current)setBonusMessage('บันทึกคะแนนเสริมฉบับร่าง '+saved+'/'+batch.length+' คน')}
  catch(e){if(generation===bonusGeneration.current){setBonusAutoSave(false);setBonusMessage('บันทึกได้ '+saved+'/'+batch.length+' คน · หยุด Auto Save เมื่อพบข้อผิดพลาด: '+(e instanceof Error?e.message:'ตรวจสอบสิทธิ์'))}}
  finally{bonusLock.current=false;if(generation===bonusGeneration.current)setBonusLoaded({...loadedBonus,revisions,original});setBonusBusy(false)}
 }

 const persistentProfile=!!scope&&process.env.NEXT_PUBLIC_GRADING_PROFILE_PILOT==='true';
 const [profileState,setProfileState]=useState<{course:string;actor:string;revision:number}|null>(null),[profileBusy,setProfileBusy]=useState(false),[profileMessage,setProfileMessage]=useState('');
 const profileLock=useRef(false);
 async function loadProfile(){
  if(!scope||!persistentProfile||profileLock.current||bonusBusy)return;
  if(!window.confirm('โหลดเกณฑ์ฉบับร่าง 30/20/30/20 และแทนที่การตั้งค่าปัจจุบัน? ไม่แก้คะแนนต้นทาง'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;if(!actor){setProfileMessage('กรุณาเข้าสู่ระบบใหม่');return}
  const generation=bonusGeneration.current;profileLock.current=true;setProfileBusy(true);
  try{const result=await loadGradingProfile(db,scope.course);if(generation!==bonusGeneration.current||auth.currentUser?.uid!==actor)return;
   if(!standard){setCategories(standardCourseCategories());setAssignments({})}
   setDraft(result.profile.criteria);setTotalPolicy(result.profile.policy);setBonusEnabled(result.profile.bonusEnabled);
   setProfileState({course:scope.course,actor,revision:result.revision});setProfileMessage(result.revision?'โหลดเกณฑ์ฉบับร่างแล้ว · ตรวจหมวดงานก่อนใช้':'ยังไม่มีเกณฑ์ที่บันทึก · ใช้ค่าเริ่มต้นและปรับได้');
  }catch(e){if(generation===bonusGeneration.current){setProfileState(null);setProfileMessage(e instanceof Error?e.message:'โหลดเกณฑ์ไม่ได้')}}
  finally{profileLock.current=false;if(generation===bonusGeneration.current)setProfileBusy(false)}
 }
 async function saveProfile(){
  if(!scope||!persistentProfile||!standard||profileState?.course!==scope.course||profileLock.current||bonusBusy)return;
  const profile={criteria:draft,policy:totalPolicy,bonusEnabled};
  try{gradingProfileToStored(profile)}catch(e){setProfileMessage(e instanceof Error?e.message:'เกณฑ์ไม่ถูกต้อง');return}
  if(!window.confirm('บันทึกเกณฑ์ฉบับร่างของรายวิชานี้? ไม่ประกาศเกรดหรือแก้คะแนนจริง'))return;
  const {db,auth}=firebaseServices();if(auth.currentUser?.uid!==profileState.actor){setProfileMessage('บัญชีเปลี่ยน กรุณาโหลดใหม่');return}
  const generation=bonusGeneration.current;profileLock.current=true;setProfileBusy(true);
  try{const result=await saveGradingProfile(db,scope.course,profileState.actor,profileState.revision,profile);if(generation===bonusGeneration.current&&auth.currentUser?.uid===profileState.actor){setProfileState({...profileState,revision:result.revision});setProfileMessage(result.changed?'บันทึกเกณฑ์ฉบับร่างแล้ว':'ไม่มีการเปลี่ยนแปลง')}}
  catch(e){if(generation===bonusGeneration.current)setProfileMessage(e instanceof Error?e.message:'บันทึกเกณฑ์ไม่ได้')}
  finally{profileLock.current=false;if(generation===bonusGeneration.current)setProfileBusy(false)}
 }
 const persistentMemory=persistentProfile;
 const workIds=works.map(w=>w.id);
 const workSignature=JSON.stringify([...workIds].sort());
 const [memory,setMemory]=useState<{course:string;signature:string;actor:string;revisions:Record<string,number>;saved:Record<string,WorkCategory>}|null>(null),[memoryBusy,setMemoryBusy]=useState(false),[memoryMessage,setMemoryMessage]=useState('');
 const memoryLock=useRef(false),memoryGeneration=useRef(0);
 useLayoutEffect(()=>()=>{memoryGeneration.current++},[scope?.course,workSignature]);
 const readyMemory=memory&&memory.course===scope?.course&&memory.signature===workSignature?memory:null;
 let dirtyMemory:string[]=[];
 if(standard&&readyMemory){try{dirtyMemory=changedWorkCategories(workIds,assignments,readyMemory.saved)}catch{}}
 async function loadMemory(){
  if(!scope||!persistentMemory||!standard||memoryLock.current||profileBusy||bonusBusy)return;
  if(!window.confirm('โหลดหมวดงานที่บันทึกไว้และแทนที่การจัดหมวดฉบับร่าง? งานใหม่จะยังไม่ถูกจัดหมวด'))return;
  const {db,auth}=firebaseServices(),actor=auth.currentUser?.uid;if(!actor){setMemoryMessage('กรุณาเข้าสู่ระบบใหม่');return}
  memoryLock.current=true;setMemoryBusy(true);const generation=memoryGeneration.current;
  try{
   restoreWorkCategories(workIds,{});
   const saved:Record<string,WorkCategory>={},revisions:Record<string,number>={};
   for(let i=0;i<workIds.length;i+=12){
    const ids=workIds.slice(i,i+12),results=await Promise.all(ids.map(id=>loadWorkCategory(db,scope.course,id)));
    if(generation!==memoryGeneration.current||auth.currentUser?.uid!==actor)return;
    ids.forEach((id,j)=>{Object.defineProperty(saved,id,{value:results[j].category,enumerable:true,writable:true,configurable:true});Object.defineProperty(revisions,id,{value:results[j].revision,enumerable:true,writable:true,configurable:true})});
   }
   const restored=restoreWorkCategories(workIds,saved);setAssignments(restored);setMemory({course:scope.course,signature:workSignature,actor,revisions,saved});setMemoryMessage('โหลดหมวด '+Object.keys(restored).length+'/'+workIds.length+' งาน · ตรวจงานที่ยังไม่จัดหมวด');
  }catch(e){if(generation===memoryGeneration.current){setMemory(null);setMemoryMessage(e instanceof Error?e.message:'โหลดหมวดงานไม่ได้')}}
  finally{memoryLock.current=false;if(generation===memoryGeneration.current)setMemoryBusy(false)}
 }
 async function saveMemory(){
  if(!scope||!persistentMemory||!standard||!readyMemory||!dirtyMemory.length||memoryLock.current||profileBusy||bonusBusy)return;
  if(!window.confirm('บันทึกหมวดที่เปลี่ยน '+dirtyMemory.length+' งาน? ไม่แก้คะแนนหรือตัวงาน'))return;
  const {db,auth}=firebaseServices();if(auth.currentUser?.uid!==readyMemory.actor){setMemoryMessage('บัญชีเปลี่ยน กรุณาโหลดใหม่');return}
  memoryLock.current=true;setMemoryBusy(true);const generation=memoryGeneration.current;
  const revisions={...readyMemory.revisions},saved={...readyMemory.saved};let done=0;
  try{
   for(const id of dirtyMemory){
    if(generation!==memoryGeneration.current||auth.currentUser?.uid!==readyMemory.actor)break;
    const category=validateWorkCategory(Object.hasOwn(assignments,id)?assignments[id]:null);
    const result=await saveWorkCategory(db,scope.course,id,readyMemory.actor,revisions[id],category);
    Object.defineProperty(revisions,id,{value:result.revision,enumerable:true,writable:true,configurable:true});Object.defineProperty(saved,id,{value:category,enumerable:true,writable:true,configurable:true});done++;
   }
   if(generation===memoryGeneration.current)setMemoryMessage('บันทึกหมวดงาน '+done+'/'+dirtyMemory.length+' งาน');
  }catch(e){if(generation===memoryGeneration.current)setMemoryMessage('บันทึกได้ '+done+'/'+dirtyMemory.length+' งาน · หยุดเมื่อพบข้อผิดพลาด: '+(e instanceof Error?e.message:'ตรวจสอบสิทธิ์'))}
  finally{memoryLock.current=false;if(generation===memoryGeneration.current){setMemory({...readyMemory,revisions,saved});setMemoryBusy(false)}}
 }
 useEffect(()=>{
  if(!persistentBonus||!bonusAutoSave||!loadedBonus||!standard||!bonusEnabled||bonusBusy||profileBusy||memoryBusy||!dirtyBonus.length)return;
  const timer=window.setTimeout(()=>void saveBonuses(),1200);
  return()=>window.clearTimeout(timer);
 });
 const display=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('th-TH',{maximumFractionDigits:6});
 function setBonus(id:string,part:'mid'|'final',value:string){setBonuses(old=>({...old,[id]:{...(Object.hasOwn(old,id)?old[id]:{mid:'',final:''}),[part]:value}}))}
 const [workSearch,setWorkSearch]=useState(''),[unassignedOnly,setUnassignedOnly]=useState(false);
 const unassignedCount=works.filter(w=>!Object.hasOwn(assignments,w.id)).length;
 const visibleWorks=works.filter(w=>(!unassignedOnly||!Object.hasOwn(assignments,w.id))&&(w.title+' '+w.id).toLowerCase().includes(workSearch.trim().toLowerCase()));
 const criteria = parseCriteria(draft);
 const validCriteria = criteria!==null;
 const categorized=allWorksCategorized(works.map(w=>w.id),assignments,categories.length);
 const waitingBonus=standard&&bonusEnabled&&persistentBonus&&!loadedBonus;
 const rows = categorized&&!waitingBonus?summarizeWeightedGrades(students, works, categories.map((category, index) => ({
  weight: category.weight.trim() ? Number(category.weight) : NaN,
  workIds: works.filter(work => assignments[work.id] === index).map(work => work.id),
 }))):null;
 return <div className="academic-gradebook">
  <h3>Smart Criteria · ตัวอย่างเกรดถ่วงน้ำหนัก</h3>
  <p>ปรับหมวด น้ำหนัก และเกณฑ์สำหรับรายวิชานี้ · ฉบับร่าง ยังไม่บันทึกหรือเผยแพร่ให้นักเรียน และไม่เปลี่ยนคะแนนจริง</p>
  <div className="academic-summary-grid"><div><small>โครงสร้างคะแนน</small><strong>{standard?'30 / 20 / 30 / 20':'กำหนดเอง'}</strong></div><div><small>จัดหมวดแล้ว</small><strong>{works.length-unassignedCount}/{works.length}</strong></div><div><small>รอจัดหมวด</small><strong>{unassignedCount}</strong></div><div><small>คะแนนเสริมค้างบันทึก</small><strong>{persistentBonus?(loadedBonus?dirtyBonus.length:'ยังไม่โหลด'):'ฉบับร่าง'}</strong></div></div><p>เลือกหมวดของงานก่อนคำนวณ · ไม่ย้ายงานหรือเปลี่ยนคะแนนเดิม</p>
  {persistentProfile&&<section className="panel"><h4>Smart Grading Profile · ฉบับร่าง 30–20–30–20</h4><div className="filters"><button type="button" disabled={profileBusy||bonusBusy||memoryBusy} onClick={()=>void loadProfile()}>โหลดเกณฑ์ประจำวิชา</button><button type="button" disabled={profileBusy||bonusBusy||memoryBusy||!standard||profileState?.course!==scope?.course||!profileState} onClick={()=>void saveProfile()}>บันทึกเกณฑ์ประจำวิชา</button></div><p>เก็บเกณฑ์ตัดเกรด การปัด และตัวเลือกคะแนนเสริม · การจัดหมวดงานบันทึกแยกใน Smart Assignment Memory · ไม่ประกาศเกรด</p><p role="status">{profileMessage}</p></section>}
  <fieldset disabled={profileBusy||memoryBusy} style={{border:0,padding:0,minWidth:0}}>
  <details className="academic-fold"><summary>โครงสร้างหมวดคะแนน · {categories.length} หมวด</summary><button type="button" onClick={()=>{if(window.confirm('คืนค่าแม่แบบ 30/20/30/20 และล้างการจัดหมวดฉบับร่าง?')){setCategories(standardCourseCategories());setAssignments({})}}}>ใช้แม่แบบ 30/20/30/20</button>
   {categories.map((category, index) => <div className="filters" key={index}>
    <label>ชื่อหมวด {index + 1}<input maxLength={60} value={category.name}
     onChange={event => setCategories(previous => previous.map((item, i) =>
      i === index ? { ...item, name: event.target.value } : item))} /></label>
    <label>น้ำหนักหมวด {index + 1} (%)<input type="number" min="0" max="100" step="any" value={category.weight}
     onChange={event => setCategories(previous => previous.map((item, i) =>
      i === index ? { ...item, weight: event.target.value } : item))} /></label>
   </div>)}
   <button type="button" disabled={categories.length >= 10}
    onClick={() => setCategories(previous => [...previous, { name: '', weight: '0' }])}>เพิ่มหมวด</button></details>
  {!works.length ? <p>ยังไม่มีงานที่เปิดใช้งาน</p> : <>
   {persistentMemory&&<section className="panel"><h4>Smart Assignment Memory</h4><div className="filters"><button type="button" disabled={!standard||bonusBusy} onClick={()=>void loadMemory()}>โหลดหมวดงานเดิม</button><button type="button" disabled={!standard||!readyMemory||!dirtyMemory.length||bonusBusy} onClick={()=>void saveMemory()}>บันทึกหมวดงาน {dirtyMemory.length} งาน</button></div><p>{readyMemory?'เปลี่ยนหมวดที่ยังไม่บันทึก '+dirtyMemory.length+' งาน':'โหลดหมวดงานก่อนบันทึก · ถ้ารายการงานเปลี่ยนให้โหลดใหม่'} · งานที่ยังไม่จัดหมวด {works.filter(w=>!Object.hasOwn(assignments,w.id)).length} งาน</p><p role="status">{memoryMessage}</p></section>}
   <details className="academic-fold" open={unassignedCount>0||undefined}><summary>จัดหมวดงาน · {unassignedCount} งานยังไม่จัดหมวด</summary><div className="academic-work-filter"><label>ค้นหางาน<input value={workSearch} onChange={e=>setWorkSearch(e.target.value)} placeholder="ชื่อหรือรหัสงาน"/></label><label className="academic-inline-check"><input type="checkbox" checked={unassignedOnly} onChange={e=>setUnassignedOnly(e.target.checked)}/>เฉพาะงานที่ยังไม่จัดหมวด</label></div><div className="academic-work-grid">{visibleWorks.map(work => <label key={work.id}>หมวดของ {work.title} ({work.maxScore} คะแนน)
    <select value={assignments[work.id] ?? ''} onChange={event=>{
     const value=event.target.value;
     setAssignments(previous=>{const next={...previous};if(value==='')delete next[work.id];else Object.defineProperty(next,work.id,{value:Number(value),enumerable:true,writable:true,configurable:true});return next})
    }}>
     <option value="">ยังไม่จัดหมวด</option>{categories.map((category, index) => <option key={index} value={index}>
      {category.name.trim() || 'หมวด ' + (index + 1)}
     </option>)}
    </select>
   </label>)}</div>{!visibleWorks.length&&<p>ไม่พบงานตามเงื่อนไข</p>}</details>
   <details className="academic-fold"><summary>เกณฑ์ตัดเกรด · {validCriteria?'ตรวจรูปแบบผ่าน':'ตรวจข้อมูล'}</summary><label>เกณฑ์ 4, 3.5, 3, 2.5, 2, 1.5, 1 (%)<input value={draft}
    onChange={event => setDraft(event.target.value)} /></label>
   {!validCriteria && <p role="alert">กรอกเกณฑ์ 7 ค่า จากมากไปน้อย ระหว่าง 0–100%</p>}{criteria&&<details><summary>ตรวจตัวอย่างเกณฑ์ที่นักเรียนจะเห็น</summary><table><thead><tr><th>เกรด</th><th>ร้อยละขั้นต่ำ</th></tr></thead><tbody>{GRADE_LABELS.map((label,i)=><tr key={label}><td>{label}</td><td>{criteria[i]}%</td></tr>)}<tr><td>0</td><td>ต่ำกว่า {criteria[6]}%</td></tr></tbody></table><small>ตัวอย่างเท่านั้น ยังไม่ประกาศใช้</small></details>}</details>
   <details className="academic-fold"><summary>คะแนนรวม · ตัวเลือกคะแนนเสริมและการปัดคะแนน</summary><p>คะแนนเสริมแยกจากคะแนนสอบจริง · ก่อนรวมสอบกลางภาคไม่เกิน 50 และช่วงปลายภาคไม่เกิน 50 · ไม่เปลี่ยนคะแนนต้นทาง</p><label><input type="checkbox" checked={standard&&bonusEnabled} disabled={!standard||bonusBusy} onChange={e=>{setBonusEnabled(e.target.checked);if(!e.target.checked)setBonusAutoSave(false)}}/> เปิดช่องคะแนนเสริมกลางภาค / ปลายภาค (ไม่บังคับ)</label>{!standard&&<p>ใช้คะแนนเสริมได้เฉพาะแม่แบบ 30/20/30/20 ที่มีหมวดตรงกัน · ฉบับร่างคะแนนเสริมจะไม่ถูกนำมารวมเมื่อเปลี่ยนแม่แบบ</p>}{persistentBonus&&<section><h4>คะแนนเสริมฉบับร่าง · Firebase (ทดลอง)</h4><div className="filters"><button type="button" disabled={bonusBusy} onClick={()=>void loadBonuses()}>โหลดคะแนนเสริมเดิม</button><button type="button" disabled={bonusBusy||!loadedBonus||!dirtyBonus.length} onClick={()=>void saveBonuses()}>บันทึกคะแนนเสริม {Math.min(50,dirtyBonus.length)} คน</button><label><input type="checkbox" checked={bonusAutoSave} disabled={bonusBusy||!loadedBonus||!standard||!bonusEnabled} onChange={e=>setBonusAutoSave(e.target.checked)}/> Auto Save คะแนนเสริม</label></div><p>{loadedBonus?'ยังไม่บันทึก '+dirtyBonus.length+' คน':'โหลดคะแนนจากระบบก่อนแก้ไข'} · Auto Save หลังหยุดแก้ไข 1.2 วินาที · รอให้รายการยังไม่บันทึกเป็น 0 ก่อนออกจากหน้า · ไม่ใช่การส่ง SGS</p><p role="status">{bonusMessage}</p></section>}<p>ช่องว่าง = ไม่เพิ่มคะแนน · คะแนนเสริมที่เกินเพดานจะใช้เฉพาะส่วนที่เหลือ · ไม่มีการใช้คะแนนเสริมแทนผลสอบหรืองานที่ยังไม่มีคะแนน</p>{activeBonus&&rows&&<fieldset disabled={bonusBusy}><BulkBonus students={students} drafts={bonuses} onApply={setBonuses}/></fieldset>}<h4>ปัดคะแนนรวมก่อนตัดเกรด</h4><ExamRoundingControls policy={totalPolicy} onChange={setTotalPolicy}/><button type="button" disabled={bonusBusy||(persistentBonus&&!loadedBonus)} onClick={()=>{if(window.confirm('ล้างคะแนนเสริมฉบับร่างทั้งหมด?'))setBonuses({})}}>ล้างคะแนนเสริมฉบับร่าง</button><small>{persistentBonus?'บันทึกเฉพาะคะแนนเสริมฉบับร่างด้วยปุ่มหรือ Auto Save · เกณฑ์และการปัดคะแนนบันทึกแยกใน Smart Grading Profile เมื่อเปิดใช้':'ตัวอย่างเท่านั้น ไม่บันทึกลงฐานข้อมูล'}</small></details>
   {!rows ? <p role="status">{waitingBonus?'เปิดใช้คะแนนเสริมไว้ · โหลดคะแนนเสริมเดิมก่อนคำนวณหรือปิดตัวเลือกคะแนนเสริม':!categorized?'กรุณาจัดหมวดงานทั้งหมดก่อนคำนวณ':'น้ำหนักรวมต้องเท่ากับ 100% และทุกหมวดที่มีน้ำหนักต้องมีงานอย่างน้อยหนึ่งรายการ'}</p>
    : <div className="score-table-scroll" tabIndex={0} role="region" aria-label="ตัวอย่างเกรดถ่วงน้ำหนัก"><table className="sakura-score-table">
     <caption>คะแนนถ่วงน้ำหนักจะแสดงเมื่อให้คะแนนครบในทุกหมวดที่มีน้ำหนัก</caption>
     <thead><tr><th scope="col">นักเรียน</th>{categories.map((category, i) =>
      <th key={i} scope="col">{category.name.trim() || 'หมวด ' + (i + 1)}</th>)}
      {standard&&<><th scope="col">กลางภาค / 50</th>{activeBonus&&<th scope="col">เสริมกลางภาค</th>}<th scope="col">ปลายภาค / 50</th>{activeBonus&&<th scope="col">เสริมปลายภาค</th>}</>}
      <th scope="col">รวมเดิม</th><th scope="col">รวมหลังเสริม</th><th scope="col">รวมหลังปัด</th><th scope="col">เกรดจำลอง</th></tr></thead>
     <tbody>{rows.map(row => {
      const bonus=Object.hasOwn(bonuses,row.id)?bonuses[row.id]:{mid:'',final:''};
      const total=previewTermTotal({scores:row.scores,percent:row.percent,standard,bonusEnabled:activeBonus,mid:bonus.mid,final:bonus.final,policy:totalPolicy});
      const grade=total.valid?gradeFromTotal(total.rounded,criteria):null;
      const bonusInput=(part:'mid'|'final',label:string)=><td><input aria-label={label+' '+row.id} value={bonus[part]} disabled={bonusBusy} inputMode="decimal" maxLength={8} placeholder="—" aria-invalid={parseOptionalBonus(bonus[part])===null} onChange={e=>setBonus(row.id,part,e.target.value)} style={{width:76}}/><small>{parseOptionalBonus(bonus[part])===null?'คะแนนเสริมไม่ถูกต้อง':total[part]?.applied==null?'รอคะแนนครบ':'ใช้จริง +'+display(total[part]?.applied)}</small></td>;
      return <tr key={row.id}><th scope="row">{row.name} · {row.id}</th>
       {row.scores.map((score, i) => <td key={i}>{score.expected === 0 ? '—' : score.graded === 0 ? 'รอคะแนน'
        : `${score.earned.toLocaleString('th-TH')} / ${score.possible.toLocaleString('th-TH')} · ตรวจ ${score.graded}/${score.expected}`}</td>)}
       {standard&&<><td>{display(total.mid?.total)}</td>{activeBonus&&bonusInput('mid','คะแนนเสริมกลางภาค')}<td>{display(total.final?.total)}</td>{activeBonus&&bonusInput('final','คะแนนเสริมปลายภาค')}</>}
       <td>{display(row.percent)}</td><td>{total.valid?display(total.beforeRound):'ตรวจข้อมูล'}</td><td>{total.valid?display(total.rounded):'—'}</td><td>{grade??'—'}</td>
      </tr>;
     })}</tbody>
    </table></div>}
   {standard&&rows&&scope&&<AcademicBridge scope={scope} rows={rows} bonusEnabled={activeBonus} bonuses={bonuses} policy={totalPolicy} criteria={draft}/>}
  </>}
  </fieldset>
 </div>;
}
