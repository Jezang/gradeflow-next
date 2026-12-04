'use client';
import {useRef,useState,type FormEvent} from 'react';
import {collection,doc,getCountFromServer,getDocFromServer,limit,query,runTransaction,serverTimestamp,Timestamp,where} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {assignmentTargets,MAX_ASSIGNMENT_ROOMS,isMultiAssignmentId,sameAssignmentGroup,sameCourseScope,planMultiAssignmentMetadata,type CourseRow} from '../../lib/multi-class-assignment';
import {bangkokInput,timestampMillis,validateDeadlines} from '../../lib/work-tracking';
import {syncStudentWork} from '../../lib/student-auto-sync-client';
type Item={target:CourseRow;due:number|null;revision:number|null;title:string;maxScore:number};
export default function MultiClassDeadline({uid,admin,anchor,rows,work,ready,blocked,setParentBusy,onArchiveResult,showArchivePreview}:{showArchivePreview:boolean;uid:string;admin:boolean;anchor:CourseRow;rows:CourseRow[];work:{id:string;data:Record<string,unknown>};ready:boolean;blocked:boolean;setParentBusy:(value:boolean)=>void;onArchiveResult:(message:string)=>void}){
 const [items,setItems]=useState<Item[]>([]),[chosen,setChosen]=useState<string[]>([]),[due,setDue]=useState(bangkokInput(timestampMillis(work.data.deadline))),[revision,setRevision]=useState(bangkokInput(timestampMillis(work.data.revisionDeadline))),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[message,setMessage]=useState(''),[results,setResults]=useState<{id:string;room:string;message:string}[]>([]);
 const [newTitle,setNewTitle]=useState(String(work.data.title)),[newMax,setNewMax]=useState(String(work.data.maxScore));
 const [archivePreview,setArchivePreview]=useState<{id:string;room:string;total:number|null;submitted:number|null}[]>([]),[previewBusy,setPreviewBusy]=useState(false);
 const lock=useRef(false);
 const grouped=isMultiAssignmentId(work.id);
 const targets=grouped?assignmentTargets(rows,anchor,uid,admin):showArchivePreview&&anchor.data.active===true&&(admin||anchor.data.teacherUid===uid)?[anchor]:[];
 const matchesWork=(data:Record<string,unknown>)=>grouped?sameAssignmentGroup(work.id,work.data,data):showArchivePreview&&data.active===true&&data.importPending!==true&&data.title===work.data.title&&data.maxScore===work.data.maxScore&&(data.legacyId??null)===(work.data.legacyId??null);
 const disabled=blocked||busy||previewBusy||!ready;
 const dateLabel=(n:number|null)=>n===null?'ไม่กำหนด':new Date(n).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
 async function load(){
  if(lock.current||disabled||targets.length>MAX_ASSIGNMENT_ROOMS)return;
  lock.current=true;setBusy(true);setParentBusy(true);setLoaded(false);setItems([]);setChosen([]);setResults([]);setArchivePreview([]);setMessage('กำลังตรวจสอบงานที่เชื่อมโยง…');
  try{
   const {db}=firebaseServices();const found:Item[]=[];let failures=0;
   for(let i=0;i<targets.length;i+=3){
    await Promise.all(targets.slice(i,i+3).map(async target=>{
     try{const s=await getDocFromServer(doc(db,'teachingAssignments',target.id,'work',work.id));const data=s.data();if(s.metadata.hasPendingWrites)throw Error();
      if(data&&matchesWork(data))found.push({target,due:timestampMillis(data.deadline),revision:timestampMillis(data.revisionDeadline),title:String(data.title),maxScore:Number(data.maxScore)});
     }catch{failures++}
    }));
   }
   found.sort((a,b)=>String(a.target.data.roomId).localeCompare(String(b.target.data.roomId),'th',{numeric:true}));
   setItems(found);setChosen(found.map(x=>x.target.id));setNewTitle(String(work.data.title));setNewMax(String(work.data.maxScore));setLoaded(true);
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
 async function previewArchive(){
  if(lock.current||disabled||!loaded||!chosen.length||chosen.length>10)return;
  const selected=items.filter(x=>chosen.includes(x.target.id));
  if(selected.length!==chosen.length||selected.some(x=>!targets.some(t=>t.id===x.target.id))){setMessage('ชุดการสอนเปลี่ยนแล้ว กรุณาโหลดใหม่');return}
  lock.current=true;setPreviewBusy(true);setParentBusy(true);setArchivePreview([]);setMessage('กำลังนับรายการจากเซิร์ฟเวอร์…');
  try{
   const {db}=firebaseServices();
   const results:typeof archivePreview=[];
   for(let i=0;i<selected.length;i+=3){
    results.push(...await Promise.all(selected.slice(i,i+3).map(async item=>{
     const id=item.target.id,room=String(item.target.data.roomId);
     try{
      const base=doc(db,'teachingAssignments',id),ref=doc(base,'work',work.id);
      const [course,current]=await Promise.all([getDocFromServer(base),getDocFromServer(ref)]);
      const data=current.data();
      if(!course.exists()||!sameCourseScope(course.data(),item.target,uid,admin)||!data||!matchesWork(data)||course.metadata.hasPendingWrites||current.metadata.hasPendingWrites)throw Error();
      const subs=collection(ref,'submissions');
      const [total,submitted]=await Promise.all([getCountFromServer(query(subs,limit(501))),getCountFromServer(query(subs,where('submitted','==',true),limit(501)))]);
      const a=total.data().count,b=submitted.data().count;
      if(a>500||b>a)throw Error();
      return {id,room,total:a,submitted:b};
     }catch{return {id,room,total:null,submitted:null}}
    })));
   }
   setArchivePreview(results);setMessage('ตรวจสอบแล้ว '+results.filter(x=>x.total!==null).length+'/'+selected.length+' ห้อง · เป็นข้อมูล ณ เวลาตรวจสอบ ไม่ได้เก็บถาวร');
  }catch{setMessage('ตรวจสอบผลกระทบไม่สำเร็จ')}finally{lock.current=false;setPreviewBusy(false);setParentBusy(false)}
 }
 const archiveEnabled=process.env.NEXT_PUBLIC_GROUPED_WORK_ARCHIVE_ENABLED==='true';
 const canArchive=archiveEnabled&&archivePreview.length===chosen.length&&chosen.length>0&&
  archivePreview.every(row=>chosen.includes(row.id)&&row.total!==null&&row.submitted!==null);

 async function archiveWork() {
  if(lock.current||disabled||!canArchive)return;
  if(!window.confirm('นำงานออกจากรายการของ '+chosen.length+' ห้องที่เลือก? คะแนนและประวัติการส่งจะยังเก็บไว้'))return;
  lock.current=true;
  setBusy(true);
  setParentBusy(true);
  setResults([]);
  try {
   const user=firebaseServices().auth.currentUser;
   if(!user||user.uid!==uid)throw Error('Unauthorized');
   const token=await user.getIdToken();
   const outcomes: {id:string;room:string;message:string}[]=[];
   const rooms=[...archivePreview.filter(row=>row.id!==anchor.id),...archivePreview.filter(row=>row.id===anchor.id)];
   for(const row of rooms){
    try {
     if(firebaseServices().auth.currentUser?.uid!==uid)throw Error('Unauthorized');
     const response=await fetch('/api/student/archive-work',{
      method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({courseId:row.id,workId:work.id}),
      signal:AbortSignal.timeout(60_000),
     });
     outcomes.push({id:row.id,room:row.room,message:response.ok?'นำงานออกแล้ว':'นำงานออกไม่สำเร็จ'});
    }catch{outcomes.push({id:row.id,room:row.room,message:'ยังยืนยันผลไม่ได้'})}
    setResults([...outcomes]);
   }
   const summary='นำงานออกสำเร็จ '+outcomes.filter(row=>row.message==='นำงานออกแล้ว').length+'/'+outcomes.length+' ห้อง';
   setMessage(summary);
   onArchiveResult(summary+(outcomes.some(row=>row.message!=='นำงานออกแล้ว')?' · '+outcomes.filter(row=>row.message!=='นำงานออกแล้ว').map(row=>'ห้อง '+row.room+' '+row.message).join(', '):''));
  }catch{setMessage('นำงานออกไม่ได้ กรุณาตรวจสอบบัญชีผู้ใช้')}
  finally{lock.current=false;setBusy(false);setParentBusy(false);setLoaded(false);setArchivePreview([])}
 }
 const metadataEditingEnabled=process.env.NEXT_PUBLIC_MULTI_CLASS_METADATA_ENABLED==='true';
 async function saveMetadata(){
  if(!metadataEditingEnabled||lock.current||disabled||!loaded||!chosen.length)return;
  const selected=items.filter(x=>chosen.includes(x.target.id));
  if(selected.length!==chosen.length||selected.some(x=>!targets.some(t=>t.id===x.target.id))){setMessage('ชุดการสอนเปลี่ยนแล้ว กรุณาโหลดใหม่');return}
  let draft:ReturnType<typeof planMultiAssignmentMetadata>;
  try{draft=planMultiAssignmentMetadata(newTitle,newMax,selected)}catch(e){setMessage(e instanceof Error?e.message:'ข้อมูลไม่ถูกต้อง');return}
  if(!window.confirm('แก้ชื่อและคะแนนเต็มของ '+selected.length+' ห้องเป็น '+draft.title+' / '+draft.maxScore+' คะแนน? คะแนนเดิมไม่เปลี่ยน แต่สัดส่วนคะแนนอาจเปลี่ยน'))return;
  lock.current=true;setBusy(true);setParentBusy(true);setResults([]);setMessage('กำลังบันทึกชื่องานและคะแนนเต็ม…');
  try{
   const {db}=firebaseServices();let count=0,syncFailed=0;
   for(let i=0;i<selected.length;i+=3){
    const result=await Promise.all(selected.slice(i,i+3).map(async item=>{
     const target=item.target,room=String(target.data.roomId),id=target.id;
     try{
      const course=doc(db,'teachingAssignments',id),ref=doc(course,'work',work.id);
      await runTransaction(db,async tx=>{
       const c=await tx.get(course),w=await tx.get(ref),data=w.data();
       if(!c.exists()||!sameCourseScope(c.data(),target,uid,admin)||!data||!sameAssignmentGroup(work.id,work.data,data))throw Error('metadata-scope-changed');
       if(data.title!==item.title||data.maxScore!==item.maxScore)throw Error('metadata-stale');
       if(draft.title===item.title&&draft.maxScore===item.maxScore)return;
       tx.update(ref,{...draft,metadataUpdatedBy:uid,metadataUpdatedAt:serverTimestamp()});
      });
      count++;const synced=await syncStudentWork(uid,id,work.id);if(!synced)syncFailed++;
      return {id,room,message:synced?'บันทึกชื่อและคะแนนเต็มแล้ว':'บันทึกแล้ว แต่ซิงก์ระบบนักเรียนไม่สำเร็จ'};
     }catch(error){
      const code=typeof error==='object'&&error!==null&&'code' in error?String(error.code):'';
      const reason=error instanceof Error?error.message:'';
      const message=code==='permission-denied'||code==='firestore/permission-denied'?'สิทธิ์ถูกปฏิเสธ · ตรวจสอบ Firestore Rules และสิทธิ์ครู':
       reason==='metadata-scope-changed'?'ชุดการสอนหรืองานเปลี่ยนแล้ว · กรุณาโหลดใหม่':
       reason==='metadata-stale'?'ชื่อหรือคะแนนเต็มเปลี่ยนแล้ว · กรุณาโหลดใหม่':
       code==='unavailable'||code==='firestore/unavailable'?'เชื่อมต่อฐานข้อมูลไม่ได้ · กรุณาลองใหม่':
       code==='aborted'||code==='firestore/aborted'?'มีการแก้ไขพร้อมกัน · กรุณาโหลดใหม่':
       'ไม่ได้บันทึก · กรุณาโหลดใหม่และลองอีกครั้ง';
      return {id,room,message};
     }
    }));
    setResults(old=>[...old,...result]);
   }
   setMessage('บันทึกชื่อและคะแนนเต็มสำเร็จ '+count+'/'+selected.length+' ห้อง'+(count!==selected.length?' · ดูสาเหตุรายห้องด้านล่างก่อนลองอีกครั้ง':'')+(syncFailed?' · ซิงก์ไม่สำเร็จ '+syncFailed+' ห้อง':''));
  }catch{setMessage('เกิดข้อผิดพลาด กรุณาโหลดผลล่าสุดก่อนลองใหม่')}finally{setLoaded(false);lock.current=false;setBusy(false);setParentBusy(false)}
 }
 return <div className="multi-class-panel">
  <h3>{showArchivePreview?'ลบงาน (เก็บถาวร)':'แก้ไขงาน'}</h3>
  <p>งาน {String(work.data.title)} · {grouped?'งานที่สร้างพร้อมกันในชุดการสอนเดียวกัน':'งานเดิม · เฉพาะห้องที่เลือก'} · ไม่แก้ไขคะแนนรายบุคคล</p>
  <button type="button" disabled={disabled||targets.length>MAX_ASSIGNMENT_ROOMS} onClick={()=>void load()}>{grouped?'ตรวจสอบห้องที่มีงานนี้':'โหลดรายละเอียดงานห้องนี้'}</button>
  {targets.length>MAX_ASSIGNMENT_ROOMS&&<p>รายการห้องมากเกินขีดจำกัด กรุณาแก้ไขทีละห้อง</p>}
  {loaded&&<form className="filters multi-class-form" onSubmit={event=>event.preventDefault()}><fieldset className="multi-class-rooms" disabled={disabled}><legend>เลือกห้องที่ต้องการ{showArchivePreview?'นำงานออก':'แก้ไข'} ({chosen.length}/{items.length})</legend>
   <button type="button" onClick={()=>{setArchivePreview([]);setChosen(chosen.length===items.length?[]:items.map(x=>x.target.id))}}>{chosen.length===items.length?'ยกเลิกทั้งหมด':'เลือกทั้งหมด'}</button>
   {items.map(item=><label key={item.target.id}><input type="checkbox" checked={chosen.includes(item.target.id)} onChange={e=>{setArchivePreview([]);setChosen(old=>e.target.checked?[...old,item.target.id]:old.filter(id=>id!==item.target.id))}}/> ห้อง {String(item.target.data.roomId)} · {item.title} ({item.maxScore} คะแนน) · ส่ง {dateLabel(item.due)} · แก้ {dateLabel(item.revision)}</label>)}
   </fieldset>
   {!showArchivePreview&&<><label>กำหนดส่งใหม่ (เวลาไทย)<input type="datetime-local" value={due} disabled={disabled} onChange={e=>setDue(e.target.value)}/></label>
   <label>หมดเขตแก้งานใหม่ (เวลาไทย)<input type="datetime-local" value={revision} disabled={disabled} onChange={e=>setRevision(e.target.value)}/></label>
   <small>ช่องว่างหมายถึงล้างกำหนดเดิมของห้องที่เลือก</small>
   <button type="button" className="primary" disabled={disabled||chosen.length===0} onClick={event=>void save(event)}>บันทึกกำหนดส่ง {chosen.length} ห้อง</button>
   {metadataEditingEnabled&&<><hr/><strong>แก้ไขชื่อและคะแนนเต็ม</strong>
   <label>ชื่องานใหม่<input maxLength={160} value={newTitle} disabled={disabled} onChange={e=>setNewTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void saveMetadata()}}}/></label>
   <label>คะแนนเต็มใหม่<input type="number" min=".01" max="1000" step="any" value={newMax} disabled={disabled} onChange={e=>setNewMax(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void saveMetadata()}}}/></label>
   <small>เพิ่มคะแนนเต็มได้เท่านั้น · คะแนนที่บันทึกไว้จะไม่เปลี่ยน แต่สัดส่วนคะแนนอาจเปลี่ยน</small>
   <button type="button" disabled={disabled||chosen.length===0} onClick={()=>void saveMetadata()}>บันทึกชื่อและคะแนนเต็ม {chosen.length} ห้อง</button></>}
   </>}
   {showArchivePreview&&<><strong>ตรวจสอบก่อนลบงาน</strong>
   <small>ดูจำนวนรายการและงานที่ส่งแล้วในแต่ละห้อง · ไม่แก้ข้อมูล ไม่ลบคะแนน</small>
   <button type="button" disabled={disabled||chosen.length===0||chosen.length>10} onClick={()=>void previewArchive()}>ตรวจสอบผลกระทบ {chosen.length} ห้อง</button>
   {chosen.length>10&&<small>เลือกไม่เกิน 10 ห้องต่อครั้งสำหรับตรวจสอบผลกระทบ</small>}
   {archivePreview.length>0&&<ul className="multi-class-results" aria-label="ผลตรวจสอบก่อนเก็บถาวร">{archivePreview.map(x=><li key={x.id}>ห้อง {x.room} · {x.total===null||x.submitted===null?'ตรวจสอบไม่ได้หรือข้อมูลเกินขีดจำกัด':x.submitted+' ส่งแล้ว / '+x.total+' รายการ'}</li>)}</ul>}
   {archiveEnabled?<button type="button" disabled={disabled||!canArchive} onClick={()=>void archiveWork()}>นำงานออก {chosen.length} ห้อง</button>:
    <small>ตอนนี้เปิดให้ตรวจสอบผลกระทบก่อนลบงานได้</small>}</>}
  </form>}
  <p role="status">{message}</p>{results.length>0&&<ul>{results.map(r=><li key={r.id}>ห้อง {r.room} · {r.message}</li>)}</ul>}
 </div>
}
