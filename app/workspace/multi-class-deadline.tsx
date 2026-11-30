'use client';
import {useRef,useState,type FormEvent} from 'react';
import {doc,getDocFromServer,runTransaction,serverTimestamp,Timestamp} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {assignmentTargets,MAX_ASSIGNMENT_ROOMS,sameAssignmentGroup,sameCourseScope,type CourseRow} from '../../lib/multi-class-assignment';
import {bangkokInput,timestampMillis,validateDeadlines} from '../../lib/work-tracking';
import {syncStudentWork} from '../../lib/student-auto-sync-client';
type Item={target:CourseRow;due:number|null;revision:number|null};
export default function MultiClassDeadline({uid,admin,anchor,rows,work,ready,blocked,setParentBusy}:{uid:string;admin:boolean;anchor:CourseRow;rows:CourseRow[];work:{id:string;data:Record<string,unknown>};ready:boolean;blocked:boolean;setParentBusy:(value:boolean)=>void}){
 const [items,setItems]=useState<Item[]>([]),[chosen,setChosen]=useState<string[]>([]),[due,setDue]=useState(bangkokInput(timestampMillis(work.data.deadline))),[revision,setRevision]=useState(bangkokInput(timestampMillis(work.data.revisionDeadline))),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[message,setMessage]=useState(''),[results,setResults]=useState<{id:string;room:string;message:string}[]>([]);
 const lock=useRef(false);
 const targets=assignmentTargets(rows,anchor,uid,admin);
 const disabled=blocked||busy||!ready;
 const dateLabel=(n:number|null)=>n===null?'ไม่กำหนด':new Date(n).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
 async function load(){
  if(lock.current||disabled||targets.length>MAX_ASSIGNMENT_ROOMS)return;
  lock.current=true;setBusy(true);setParentBusy(true);setLoaded(false);setItems([]);setChosen([]);setResults([]);setMessage('กำลังตรวจสอบงานที่เชื่อมโยง…');
  try{
   const {db}=firebaseServices();const found:Item[]=[];let failures=0;
   for(let i=0;i<targets.length;i+=3){
    await Promise.all(targets.slice(i,i+3).map(async target=>{
     try{const s=await getDocFromServer(doc(db,'teachingAssignments',target.id,'work',work.id));const data=s.data();if(s.metadata.hasPendingWrites)throw Error();
      if(data&&sameAssignmentGroup(work.id,work.data,data))found.push({target,due:timestampMillis(data.deadline),revision:timestampMillis(data.revisionDeadline)});
     }catch{failures++}
    }));
   }
   found.sort((a,b)=>String(a.target.data.roomId).localeCompare(String(b.target.data.roomId),'th',{numeric:true}));
   setItems(found);setChosen(found.map(x=>x.target.id));setLoaded(true);
   setMessage('พบงานที่เชื่อมโยง '+found.length+' ห้อง'+(failures?' · ตรวจสอบไม่ได้ '+failures+' ห้อง จะไม่แก้ไขห้องเหล่านั้น':''));
  }catch{setMessage('โหลดรายการไม่สำเร็จ')}finally{lock.current=false;setBusy(false);setParentBusy(false)}
 }
 async function save(e:FormEvent){
  e.preventDefault();if(lock.current||disabled||!loaded||!chosen.length)return;
  let next:ReturnType<typeof validateDeadlines>;try{next=validateDeadlines(due,revision)}catch(e){setMessage(e instanceof Error?e.message:'วันเวลาไม่ถูกต้อง');return}
  const selected=items.filter(x=>chosen.includes(x.target.id));
  if(selected.length!==chosen.length||selected.some(x=>!targets.some(t=>t.id===x.target.id))){setMessage('ชุดการสอนเปลี่ยนแล้ว กรุณาโหลดใหม่');return}
  if(!window.confirm('เปลี่ยนกำหนดส่งและวันแก้งานให้ '+selected.length+' ห้อง? ช่องว่างจะล้างกำหนดเดิม คะแนนไม่เปลี่ยนแปลง'))return;
  lock.current=true;setBusy(true);setParentBusy(true);setResults([]);setMessage('กำลังบันทึกกำหนดส่ง…');
  try{
   const {db}=firebaseServices();let count=0,failed=0,syncFailed=0;
   for(let i=0;i<selected.length;i+=3){
    const result=await Promise.all(selected.slice(i,i+3).map(async item=>{
     const target=item.target,room=String(target.data.roomId),id=target.id;
     try{
      const course=doc(db,'teachingAssignments',id),ref=doc(course,'work',work.id);
      await runTransaction(db,async tx=>{
       const c=await tx.get(course),w=await tx.get(ref),data=w.data();
       if(!c.exists()||!sameCourseScope(c.data(),target,uid,admin)||!data||!sameAssignmentGroup(work.id,work.data,data))throw Error();
       if(timestampMillis(data.deadline)!==item.due||timestampMillis(data.revisionDeadline)!==item.revision)throw Error();
       if(item.due===next.a&&item.revision===next.b)return;
       tx.update(ref,{deadline:next.a===null?null:Timestamp.fromMillis(next.a),revisionDeadline:next.b===null?null:Timestamp.fromMillis(next.b),deadlineUpdatedBy:uid,deadlineUpdatedAt:serverTimestamp()});
      });
      count++;const synced=await syncStudentWork(uid,id,work.id);if(!synced)syncFailed++;
      return {id,room,message:synced?'บันทึกกำหนดส่งแล้ว':'บันทึกแล้ว แต่ซิงก์ระบบนักเรียนไม่สำเร็จ'};
     }catch{failed++;return {id,room,message:'ไม่ได้บันทึก · ข้อมูลอาจเปลี่ยนหรือสิทธิ์ไม่เพียงพอ'};}
    }));
    setResults(old=>[...old,...result]);
   }
   setMessage('บันทึกสำเร็จ '+count+'/'+selected.length+' ห้อง'+(failed?' · โหลดรายการใหม่ก่อนลองอีกครั้ง':'')+(syncFailed?' · ซิงก์ไม่สำเร็จ '+syncFailed+' ห้อง':''));
  }catch{setMessage('เกิดข้อผิดพลาด กรุณาโหลดผลล่าสุดก่อนลองใหม่')}finally{setLoaded(false);lock.current=false;setBusy(false);setParentBusy(false)}
 }
 return <details className="panel checking-tools"><summary>แก้กำหนดส่งงานหลายห้อง</summary>
  <p>งาน {String(work.data.title)} · เฉพาะงานที่สร้างพร้อมกันในชุดการสอนเดียวกัน · ไม่แก้ไขคะแนน</p>
  <button type="button" disabled={disabled||targets.length>MAX_ASSIGNMENT_ROOMS} onClick={()=>void load()}>ตรวจสอบห้องที่มีงานนี้</button>
  {targets.length>MAX_ASSIGNMENT_ROOMS&&<p>รายการห้องมากเกินขีดจำกัด กรุณาแก้ไขทีละห้อง</p>}
  {loaded&&<form className="filters" onSubmit={save}><fieldset disabled={disabled}><legend>เลือกห้องที่ต้องการแก้ไข ({chosen.length}/{items.length})</legend>
   <button type="button" onClick={()=>setChosen(chosen.length===items.length?[]:items.map(x=>x.target.id))}>{chosen.length===items.length?'ยกเลิกทั้งหมด':'เลือกทั้งหมด'}</button>
   {items.map(item=><label key={item.target.id}><input type="checkbox" checked={chosen.includes(item.target.id)} onChange={e=>setChosen(old=>e.target.checked?[...old,item.target.id]:old.filter(id=>id!==item.target.id))}/> ห้อง {String(item.target.data.roomId)} · ส่ง {dateLabel(item.due)} · แก้ {dateLabel(item.revision)}</label>)}
   </fieldset>
   <label>กำหนดส่งใหม่ (เวลาไทย)<input type="datetime-local" value={due} disabled={disabled} onChange={e=>setDue(e.target.value)}/></label>
   <label>หมดเขตแก้งานใหม่ (เวลาไทย)<input type="datetime-local" value={revision} disabled={disabled} onChange={e=>setRevision(e.target.value)}/></label>
   <small>ช่องว่างหมายถึงล้างกำหนดเดิมของห้องที่เลือก</small>
   <button className="primary" disabled={disabled||chosen.length===0}>บันทึกกำหนดส่ง {chosen.length} ห้อง</button>
  </form>}
  <p role="status">{message}</p>{results.length>0&&<ul>{results.map(r=><li key={r.id}>ห้อง {r.room} · {r.message}</li>)}</ul>}
 </details>
}
