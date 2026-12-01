'use client';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import {collection,doc,onSnapshot,query,where,limit,runTransaction,serverTimestamp,type DocumentData} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {classSessionKey,attendanceSummary,validAttendance,ATTENDANCE_LABELS,attendanceMeritPreview,type ClassAttendance} from '../../lib/class-attendance';
import {timestampMillis,bangkokInput} from '../../lib/work-tracking';
import type {Role} from '../../lib/access';
import Camera from './camera';
type Row={id:string;data:DocumentData};
const enabled=process.env.NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT==='true'&&process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE==='preview';
export default function ClassAttendancePanel({uid,role}:{uid:string;role:Role}){
 if(!enabled)return <section className="panel"><h2>Sakura Attendance · เช็กชื่อรายคาบ</h2><p>โมดูลนำร่องยังไม่เปิดใช้กับฐานข้อมูลนี้ ต้องทดสอบ Firebase Staging และ Rules ก่อน</p></section>;
 return <AttendancePilot key={uid+role} uid={uid} role={role}/>;
}
function AttendancePilot({uid,role}:{uid:string;role:Role}){
 const [courses,setCourses]=useState<Row[]>([]),[course,setCourse]=useState(''),[date,setDate]=useState(()=>bangkokInput(Date.now()).slice(0,10)),[period,setPeriod]=useState('1'),[session,setSession]=useState<{course:string;key:string}|null>(null),[ready,setReady]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{const db=firebaseServices().db;return onSnapshot(role==='teacher'?query(collection(db,'teachingAssignments'),where('teacherUid','==',uid),limit(501)):query(collection(db,'teachingAssignments'),limit(501)),{includeMetadataChanges:true},s=>{const ok=!s.metadata.fromCache&&!s.metadata.hasPendingWrites&&s.size<=500;setReady(ok);setCourses(ok?s.docs.filter(d=>d.data().active===true).map(d=>({id:d.id,data:d.data()})):[]);if(!ok)setSession(null)},()=>{setReady(false);setCourses([]);setSession(null);setMessage('อ่านชุดการสอนไม่ได้')})},[uid,role]);
 const selected=courses.find(c=>c.id===course),key=classSessionKey(date,period);
 function start(e:FormEvent){e.preventDefault();if(ready&&selected&&key)setSession({course,key})}
 return <div className="teaching-grid"><section className="panel"><h2>🌸 Sakura Attendance</h2><p>ทดสอบฐานข้อมูล Staging เท่านั้น · เช็กชื่อไม่สร้างงานหรือคะแนนวิชา</p><form className="filters" onSubmit={start}><label>ชุดการสอน<select required value={course} disabled={!!session||!ready} onChange={e=>setCourse(e.target.value)}><option value="">เลือกห้องและวิชา</option>{courses.map(c=><option key={c.id} value={c.id}>{String(c.data.subjectId)} · ห้อง {String(c.data.roomId)} · เทอม {String(c.data.termId)}</option>)}</select></label><label>วันที่<input type="date" required value={date} disabled={!!session} onChange={e=>setDate(e.target.value)}/></label><label>คาบ<select disabled={!!session} value={period} onChange={e=>setPeriod(e.target.value)}>{Array.from({length:12},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label><button type="submit" disabled={!ready||!selected||!key||!!session}>เปิดคาบ</button></form><p role="status">{message}</p></section>{session&&selected?.id===session.course&&<Session key={session.course+'-'+session.key} uid={uid} role={role} course={selected} session={session.key} onClose={()=>setSession(null)}/>}</div>
}
function Session({uid,role,course,session,onClose}:{uid:string;role:Role;course:Row;session:string;onClose:()=>void}){
 const [people,setPeople]=useState<Row[]>([]),[marks,setMarks]=useState<Row[]>([]),[rosterReady,setRosterReady]=useState(false),[marksReady,setMarksReady]=useState(false),[camera,setCamera]=useState(false),[busy,setBusy]=useState(false),[code,setCode]=useState(''),[scanStatus,setScanStatus]=useState<'present'|'late'>('present'),[message,setMessage]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState<'all'|'unmarked'|ClassAttendance>('all'),[presentMerit,setPresentMerit]=useState('5'),[lateMerit,setLateMerit]=useState('2');
 const lock=useRef(false);
 const ready=rosterReady&&marksReady;
 useEffect(()=>{const db=firebaseServices().db,base=doc(db,'teachingAssignments',course.id);const fail=()=>{setRosterReady(false);setMarksReady(false);setCamera(false);setMessage('อ่านข้อมูลไม่ได้หรือสิทธิ์เปลี่ยน')};const a=onSnapshot(query(collection(base,'roster'),limit(501)),{includeMetadataChanges:true},s=>{const ok=!s.metadata.fromCache&&!s.metadata.hasPendingWrites&&s.size<=500;setRosterReady(ok);setPeople(ok?s.docs.filter(d=>d.data().active===true).map(d=>({id:d.id,data:d.data()})):[])},fail);const b=onSnapshot(query(collection(base,'attendanceSessions',session,'marks'),limit(501)),{includeMetadataChanges:true},s=>{const ok=!s.metadata.fromCache&&!s.metadata.hasPendingWrites&&s.size<=500;setMarksReady(ok);setMarks(ok?s.docs.map(d=>({id:d.id,data:d.data()})):[])},fail);return()=>{a();b()}},[course.id,session]);
 const byId=new Map(marks.filter(m=>validAttendance(m.data.status)).map(m=>[m.id,m]));
 const summary=attendanceSummary(people.map(p=>p.id),new Map([...byId].map(([id,row])=>[id,row.data.status as ClassAttendance])));
 async function mark(raw:string,status:ClassAttendance,manual=false){
  const id=raw.trim();if(lock.current||!ready||!validAttendance(status))return;
  if(!people.some(p=>p.id===id)){setMessage('ไม่พบรหัสในห้องเรียนนี้');return}
  const previous=byId.get(id)?.data;
  if(previous&&!manual){setMessage('เช็กชื่อแล้ว · ไม่บันทึกซ้ำ');return}
  if(previous?.status===status){setMessage('สถานะตรงกันแล้ว');return}
  if(manual&&!window.confirm('ยืนยันบันทึกสถานะ '+ATTENDANCE_LABELS[status]+' ของ '+id+' ในคาบนี้?'))return;
  lock.current=true;setBusy(true);
  try{const db=firebaseServices().db,base=doc(db,'teachingAssignments',course.id),ref=doc(base,'attendanceSessions',session,'marks',id),audit=doc(collection(ref,'history'));
   const outcome=await runTransaction(db,async tx=>{
    const [c,r,old]=await Promise.all([tx.get(base),tx.get(doc(base,'roster',id)),tx.get(ref)]),cd=c.data(),prior=old.data();
    if(!cd||cd.active!==true||cd.teacherUid!==course.data.teacherUid||cd.roomId!==course.data.roomId||cd.subjectId!==course.data.subjectId||cd.termId!==course.data.termId||role==='teacher'&&cd.teacherUid!==uid||r.data()?.active!==true)throw Error('scope');
    if(prior&&!manual)return false;
    if(Boolean(prior)!==Boolean(previous)||prior&&(prior.status!==previous?.status||prior.auditId!==previous?.auditId||timestampMillis(prior.updatedAt)!==timestampMillis(previous?.updatedAt)))throw Error('stale');
    const data={studentId:id,status,updatedBy:uid,updatedAt:serverTimestamp()};
    if(prior){tx.set(audit,{before:prior.status,after:status,actor:uid,at:serverTimestamp()});tx.set(ref,{...data,auditId:audit.id})}else tx.set(ref,data);
    return true;
   });
   setMessage(outcome?'เช็กชื่อสำเร็จ · '+ATTENDANCE_LABELS[status]:'เช็กชื่อแล้ว · ไม่บันทึกซ้ำ');setCode('');
  }catch{setMessage('บันทึกไม่ได้ · ข้อมูลอาจเปลี่ยน หรือ Rules ยังไม่พร้อม')}finally{lock.current=false;setBusy(false)}
 }
 const visible=people.filter(p=>(p.id+' '+p.data.name).toLowerCase().includes(search.toLowerCase())&&(filter==='all'||(filter==='unmarked'?!byId.has(p.id):byId.get(p.id)?.data.status===filter)));
 const meritValid=presentMerit.trim()!==''&&lateMerit.trim()!==''&&attendanceMeritPreview('present',Number(presentMerit),Number(lateMerit))!==null;
 return <><section className="panel"><h2>ห้อง {String(course.data.roomId)} · {session.replace('_',' · คาบ ')}</h2><p>มา {summary.present} · สาย {summary.late} · ลา {summary.leave} · ขาด {summary.absent} · ยังไม่เช็ก {summary.unmarked}</p><p>ยังไม่เช็ก ไม่ถือเป็นขาดจนกว่าครูจะยืนยัน</p><button type="button" disabled={busy} onClick={()=>{setCamera(false);onClose()}}>ปิดหน้าคาบ</button><div className="filters"><label>สถานะเมื่อสแกน<select value={scanStatus} disabled={busy} onChange={e=>setScanStatus(e.target.value==='late'?'late':'present')}><option value="present">มา</option><option value="late">สาย</option></select></label><button type="button" disabled={!ready||busy} onClick={()=>setCamera(v=>!v)}>{camera?'ปิดกล้อง':'เปิดกล้องเช็กชื่อ'}</button></div>{camera&&<Camera continuous ready={ready&&!busy} onCode={id=>void mark(id,scanStatus)}/>}<form className="filters" onSubmit={e=>{e.preventDefault();void mark(code,scanStatus)}}><label>รหัสนักเรียน / USB<input value={code} onChange={e=>setCode(e.target.value)} disabled={!ready||busy}/></label><button disabled={!ready||busy||!code.trim()}>เช็กชื่อ</button></form><p role="status">{message}</p></section><section className="panel"><h2>รายชื่อและสถานะ</h2><div className="filters"><label>ค้นหานักเรียน<input value={search} onChange={e=>setSearch(e.target.value)}/></label><label>กรองสถานะ<select value={filter} onChange={e=>{const value=e.target.value;if(value==='all'||value==='unmarked'||validAttendance(value))setFilter(value)}}><option value="all">ทั้งหมด</option><option value="unmarked">ยังไม่เช็ก</option>{Object.entries(ATTENDANCE_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div><p>แสดง {visible.length}/{people.length} คน · การกรองไม่เปลี่ยนสถานะหรือบันทึกคะแนน</p><div className="score-table-scroll"><table className="sakura-score-table"><thead><tr><th>นักเรียน</th><th>สถานะ</th><th>แก้ไข</th></tr></thead><tbody>{visible.map(p=><tr key={p.id}><td>{String(p.data.name)}<small>{p.id}</small></td><td>{byId.has(p.id)?ATTENDANCE_LABELS[byId.get(p.id)!.data.status as ClassAttendance]:'ยังไม่เช็ก'}</td><td><select aria-label={'สถานะ '+p.id} value={byId.get(p.id)?.data.status??''} disabled={!ready||busy} onChange={e=>{if(validAttendance(e.target.value))void mark(p.id,e.target.value,true)}}><option value="" disabled>ยังไม่เช็ก</option>{Object.entries(ATTENDANCE_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></td></tr>)}</tbody></table></div></section><section className="panel"><h2>Merit · จำลองเกณฑ์แรงจูงใจ</h2><p>ไม่บันทึกแต้ม ไม่เพิ่มคะแนนจิตพิสัยหรือเกรด · ครูต้องกำหนดเกณฑ์และทางเลือกสำหรับผู้ลาหรือมีเหตุจำเป็นก่อนเปิดใช้</p><div className="filters"><label>แต้มเมื่อมา<input type="number" min="0" max="100" step="1" value={presentMerit} onChange={e=>setPresentMerit(e.target.value)}/></label><label>แต้มเมื่อสาย<input type="number" min="0" max="100" step="1" value={lateMerit} onChange={e=>setLateMerit(e.target.value)}/></label></div>{meritValid?<p>ตัวอย่างแต้มรวมในคาบนี้: {summary.present*Number(presentMerit)+summary.late*Number(lateMerit)}</p>:<p role="alert">แต้มต้องเป็นจำนวนเต็ม 0–100 และแต้มสายไม่เกินแต้มมา</p>}</section></>
}
