'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {collection,doc,runTransaction,serverTimestamp,Timestamp} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {assignmentTargets,assignmentDraft,validateAssignmentSelection,matchesCreatedAssignment,MAX_ASSIGNMENT_ROOMS,type CourseRow} from '../../lib/multi-class-assignment';
import {parseBangkokDate,timestampMillis} from '../../lib/work-tracking';
import {syncStudentWork} from '../../lib/student-auto-sync-client';
type Result={id:string;room:string;state:'saved'|'deadline'|'failed'|'sync';message:string};
type Plan={id:string;draft:{title:string;maxScore:number};due:number|null;targets:CourseRow[]};
export default function MultiClassAssignment({uid,admin,anchor,rows,ready,blocked,setParentBusy,onCreated,initialTitle='',initialScore='10'}:{initialTitle?:string;initialScore?:string;uid:string;admin:boolean;anchor:CourseRow;rows:CourseRow[];ready:boolean;blocked:boolean;setParentBusy:(value:boolean)=>void;onCreated:(id:string,score:string)=>void}){
 const targets=assignmentTargets(rows,anchor,uid,admin);
 const [chosen,setChosen]=useState<string[]>([anchor.id]),[title,setTitle]=useState(initialTitle),[score,setScore]=useState(initialScore),[due,setDue]=useState(''),[busy,setBusy]=useState(false),[plan,setPlan]=useState<Plan|null>(null),[results,setResults]=useState<Result[]>([]),[message,setMessage]=useState('');
 const lock=useRef(false);
 useEffect(()=>{if(!plan&&ready)setChosen(old=>old.filter(id=>targets.some(t=>t.id===id)))},[ready,rows,anchor.id,plan]);
 const disabled=blocked||busy||!ready||plan!==null;
 async function execute(p:Plan,remaining:CourseRow[]){
  if(lock.current||blocked||!ready)return;
  lock.current=true;setBusy(true);setParentBusy(true);setMessage('กำลังสร้างงาน…');
  const {db}=firebaseServices();
  const done:Result[]=[];
  try{
   // Bounded concurrency keeps each room independently atomic and below Rules access limits.
   for(let offset=0;offset<remaining.length;offset+=3){
    const batch=await Promise.all(remaining.slice(offset,offset+3).map(async (target):Promise<Result>=>{
     const room=String(target.data.roomId),id=target.id;
     const course=doc(db,'teachingAssignments',id),work=doc(course,'work',p.id);
     let created=false;
     try{
      await runTransaction(db,async tx=>{
       const c=await tx.get(course),w=await tx.get(work),data=c.data();
       if(!data||data.active!==true||data.subjectId!==target.data.subjectId||data.termId!==target.data.termId||data.roomId!==target.data.roomId||data.teacherUid!==target.data.teacherUid||(!admin&&data.teacherUid!==uid))throw Error('ชุดการสอนเปลี่ยนแล้ว');
       if(w.exists()){if(!matchesCreatedAssignment(w.data(),p.draft,uid))throw Error('งานเดิมไม่ตรงกับคำขอ');return}
       tx.set(work,{...p.draft,active:true,createdBy:uid,createdAt:serverTimestamp()});
      });created=true;
      if(p.due!==null){
       const dueValue=p.due;
       await runTransaction(db,async tx=>{
        const w=await tx.get(work),data=w.data();
        if(!data||!matchesCreatedAssignment(data,p.draft,uid))throw Error('งานมีการเปลี่ยนแปลง');
        if(timestampMillis(data.deadline)===dueValue&&timestampMillis(data.revisionDeadline)===null)return;
        if(data.deadline!=null||data.revisionDeadline!=null)throw Error('กำหนดส่งเดิมเปลี่ยนแล้ว');
        tx.update(work,{deadline:Timestamp.fromMillis(dueValue),revisionDeadline:null,deadlineUpdatedBy:uid,deadlineUpdatedAt:serverTimestamp()});
       });
      }
      const synced=await syncStudentWork(uid,id,p.id);
      return {id,room,state:synced?'saved':'sync',message:synced?'สร้างงานแล้ว':'สร้างงานแล้ว แต่ซิงก์ระบบนักเรียนไม่สำเร็จ'};
     }catch{return {id,room,state:created?'deadline':'failed',message:created?'สร้างงานแล้ว แต่กำหนดส่งยังไม่สำเร็จ':'ยังยืนยันการสร้างงานไม่ได้'};}
    }));
    done.push(...batch);setResults(old=>[...old.filter(x=>!batch.some(y=>y.id===x.id)),...batch]);
   }
   const all=[...results.filter(x=>!done.some(y=>y.id===x.id)),...done];
   const count=all.filter(x=>x.state==='saved'||x.state==='sync').length;
   if(all.some(x=>x.id===anchor.id&&(x.state==='saved'||x.state==='sync')))onCreated(p.id,String(p.draft.maxScore));
   setMessage('สร้างงานพร้อมกำหนดส่งสำเร็จ '+count+'/'+p.targets.length+' ห้อง'+(all.some(x=>x.state!=='saved')?' · ตรวจสอบสถานะรายห้องก่อนสร้างงานใหม่':''));
  }finally{lock.current=false;setBusy(false);setParentBusy(false)}
 }
 function submit(e:FormEvent){
  e.preventDefault();if(lock.current||disabled)return;
  try{
   const draft=assignmentDraft(title,score),selected=validateAssignmentSelection(chosen,targets),deadline=parseBangkokDate(due);
   const id='multi_'+doc(collection(firebaseServices().db,'teachingAssignments',selected[0].id,'work')).id;
   const next={id,draft,due:deadline,targets:selected};
   if(!window.confirm('สร้างงาน '+draft.title+' ให้ '+selected.length+' ห้องเรียน ในรายวิชาและภาคเรียนนี้?'))return;
   setPlan(next);setResults([]);void execute(next,selected);
  }catch(e){setMessage(e instanceof Error?e.message:'สร้างงานไม่ได้')}
 }
 const remaining=plan?.targets.filter(t=>!results.some(r=>r.id===t.id&&r.state==='saved'))??[];
 return <div className="multi-class-panel"><h3>สร้างงานใหม่ (หลายห้อง)</h3>
  <p>รายวิชา {String(anchor.data.subjectId)} · ภาคเรียน {String(anchor.data.termId)} · เลือกห้องในชุดการสอนของครูคนเดียวกัน</p>
  {!ready&&<p role="status">กำลังตรวจสอบชุดการสอนจากเซิร์ฟเวอร์ หรือรายการเกินขีดจำกัด</p>}
  <form className="filters multi-class-form" onSubmit={submit}>
   <label>ชื่องาน<input required maxLength={160} value={title} disabled={disabled} onChange={e=>setTitle(e.target.value)}/></label>
   <label>คะแนนเต็ม<input required type="number" min=".01" max="1000" step="any" value={score} disabled={disabled} onChange={e=>setScore(e.target.value)}/></label>
   <label>กำหนดส่ง (เวลาไทย)<input type="datetime-local" value={due} disabled={disabled} onChange={e=>setDue(e.target.value)}/></label>
   <fieldset className="multi-class-rooms" disabled={disabled}><legend>เลือกห้องเรียน ({chosen.length}/{targets.length})</legend>
    <button type="button" disabled={disabled||targets.length>MAX_ASSIGNMENT_ROOMS} onClick={()=>setChosen(chosen.length===targets.length?[]:targets.map(t=>t.id))}>{chosen.length===targets.length?'ยกเลิกทั้งหมด':'เลือกทั้งหมด'}</button>
    {targets.length>MAX_ASSIGNMENT_ROOMS&&<p>เลือกไม่เกิน {MAX_ASSIGNMENT_ROOMS} ห้องต่อครั้ง</p>}
    {targets.map(t=><label key={t.id}><input type="checkbox" checked={chosen.includes(t.id)} disabled={!chosen.includes(t.id)&&chosen.length>=MAX_ASSIGNMENT_ROOMS} onChange={e=>setChosen(old=>e.target.checked?[...old,t.id]:old.filter(id=>id!==t.id))}/> ห้อง {String(t.data.roomId)}</label>)}
   </fieldset>
   <button type="submit" className="primary" disabled={disabled||!chosen.length}>สร้างงาน {chosen.length} ห้อง</button>
  </form>
  <p role="status">{message}</p>
  {results.length>0&&<ul>{results.map(r=><li key={r.id}>ห้อง {r.room} · {r.message}</li>)}</ul>}
  {plan&&!busy&&<div className="filters">
   {remaining.length>0&&<button type="button" disabled={blocked||!ready} onClick={()=>void execute(plan,remaining)}>ลองอีกครั้งเฉพาะ {remaining.length} ห้อง (ไม่สร้างซ้ำ)</button>}
   <button type="button" disabled={blocked} onClick={()=>{if(remaining.length&&!window.confirm('ยังมีรายการที่ไม่เสร็จสิ้น ออกจากคำขอนี้หรือไม่?'))return;setPlan(null);setResults([]);setMessage('');setTitle(initialTitle);setScore(initialScore);setDue('')}}>เริ่มสร้างงานรายการใหม่</button>
  </div>}
  <small>บันทึกแยกตามห้อง ไม่เปลี่ยนคะแนนเดิม · หากบันทึกบางห้องไม่สำเร็จ ให้ลองใหม่ในคำขอเดิมก่อนออกจากหน้านี้</small>
 </div>
}
