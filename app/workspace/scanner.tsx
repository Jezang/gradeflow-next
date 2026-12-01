'use client';
import {syncStudentWork} from '../../lib/student-auto-sync-client';
import {SakuraIcon} from './sakura-icons';
import {useState,useEffect,useMemo,useRef,type FormEvent} from 'react';
import {collection,doc,onSnapshot,query,where,limit,setDoc,runTransaction,serverTimestamp,getDocsFromServer,type DocumentData} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import Camera from './camera';
import AssignmentManagerPreview from './assignment-manager-preview';
import MultiClassAssignment from './multi-class-assignment';
import MultiClassDeadline from './multi-class-deadline';
import {isMultiAssignmentId} from '../../lib/multi-class-assignment';
import ScoreSummary from './score-summary';
import ExamImportPreview from './exam-import-preview';
import ExamScoreEntry from './exam-score-entry';
import {EXAM_LABELS,matchesExamPeriod,sameExamPrevious,type ExamPeriod,type ExamPrevious} from '../../lib/exam-entry';
import ScoreHistory from './score-history';
import WorkTracking,{useAttendance} from './work-tracking';
import {attendanceFor,timestampMillis,resolveCheckingCourse} from '../../lib/work-tracking';
import { BulkRosterPreview, WeightedGradePreview } from './gradebook-previews';
import type { GradeWork } from '../../lib/weighted-grade-preview';
import {matchesScoreFilter, parseQuickScore, type ScoreStatusFilter} from '../../lib/quick-score';
import {sortByClassroomNumber,numberSearch,type ClassroomNumber} from '../../lib/classroom-numbering';
import ClassroomNumberEditor,{fetchClassroomNumbers} from './classroom-number-editor';
import type {Role} from '../../lib/access';
type Row={id:string;data:DocumentData};
type TrackingFilter=ScoreStatusFilter|'leave'|'absent'|'outstanding';
export default function Scanner({uid,role,initialExam=false}:{uid:string;role:Role;initialExam?:boolean}){
 const admin=role!=='teacher';
 const [examPeriod,setExamPeriod]=useState<ExamPeriod|null>(initialExam?'midterm':null),[createExam,setCreateExam]=useState(false);
 const [courses,setCourses]=useState<Row[]>([]),[course,setCourse]=useState(''),[roster,setRoster]=useState<Row[]>([]),[students,setStudents]=useState<Row[]>([]),[work,setWork]=useState<Row[]>([]),[task,setTask]=useState(''),[records,setRecords]=useState<Row[]>([]),[student,setStudent]=useState(''),[score,setScore]=useState('10'),[scan,setScan]=useState(''),[mode,setMode]=useState('grade'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [recordsReady,setRecordsReady]=useState(false);
 const [coursesReady,setCoursesReady]=useState(false);
 const [layout,setLayout]=useState<"cards"|"table">("table");
 const [subjectChoice,setSubjectChoice]=useState(''),[roomChoice,setRoomChoice]=useState('');
 const [scoreSearch,setScoreSearch]=useState(''),[scoreFilter,setScoreFilter]=useState<TrackingFilter>('all');
 const [quickEdit,setQuickEdit]=useState<{id:string;raw:string;expected:Row}|null>(null);
 const [camera,setCamera]=useState(false),[sound,setSound]=useState(false),[historyId,setHistoryId]=useState('');
 const [autoSave,setAutoSave]=useState(true);
 const [managementOpen,setManagementOpen]=useState(false);
 const [workAction,setWorkAction]=useState<'create'|'edit'|'archive'|null>(null);
 const [rosterState,setRosterState]=useState<'loading'|'ready'|'error'>('loading'),[studentState,setStudentState]=useState<'loading'|'ready'|'error'>('loading'),[rosterSearch,setRosterSearch]=useState('');
 const lock=useRef(false),input=useRef<HTMLInputElement>(null);
 const selected=courses.find(x=>x.id===course&&x.data.active===true),selectedWork=work.find(x=>x.id===task&&x.data.active===true);
 const activeCourses=courses.filter(x=>x.data.active===true);
 const subjects=[...new Set(activeCourses.map(x=>String(x.data.subjectId)))].sort((a,b)=>a.localeCompare(b,'th',{numeric:true}));
 const rooms=[...new Set(activeCourses.filter(x=>x.data.subjectId===subjectChoice).map(x=>String(x.data.roomId)))].sort((a,b)=>a.localeCompare(b,'th',{numeric:true}));
 const candidates=activeCourses.filter(x=>x.data.subjectId===subjectChoice&&x.data.roomId===roomChoice);
 function switchCourse(next:string){if(next===course)return;setCreateExam(false);setWorkAction(null);setManagementOpen(false);setStudents([]);setStudentState('loading');setRecordsReady(false);setRoster([]);setRosterState('loading');setHistoryId('');setWork([]);setTask('');setRecords([]);setStudent('');setQuickEdit(null);setCamera(false);setCourse(next)}
 function chooseRoom(next:string){setRoomChoice(next);switchCourse(resolveCheckingCourse(activeCourses,subjectChoice,next))}
 function chooseTask(next:string){if(next===task)return;setRecordsReady(false);setRecords([]);setQuickEdit(null);setHistoryId('');setCamera(false);setTask(next);setScore(String(work.find(x=>x.id===next)?.data.maxScore??''))}
 const attendance=useAttendance(course,task);
 const markFor=(id:string,rec?:Row)=>attendanceFor(rec?.data.submitted===true,attendance.ready?attendance.values[id]:undefined,rec?.data.auditId?undefined:rec?.data.legacy?.status);
 const stateFor=(id:string,rec?:Row)=>!recordsReady||!attendance.ready?'waiting':rec?.data.submitted===true?rec.data.score===null?'pending':'graded':markFor(id,rec)??'missing';
 const stateLabels={waiting:'กำลังตรวจสอบ',pending:'✓ ส่งแล้ว รอคะแนน',graded:'✓ ตรวจแล้ว',missing:'✕ ยังไม่ส่ง',leave:'◉ ลา',absent:'⊘ ขาด'} as const;
 const [numberSnapshot,setNumberSnapshot]=useState<{course:string;uid:string;rows:ClassroomNumber[];state:'ready'|'error'}|null>(null);
 const numberState=numberSnapshot?.course===course&&numberSnapshot.uid===uid?numberSnapshot:null;
 const numbers=useMemo(()=>new Map((numberState?.rows??[]).map(r=>[r.id,r.no])),[numberState]);
 useEffect(()=>{if(!course||rosterState!=='ready')return;const c=new AbortController();setNumberSnapshot(null);fetchClassroomNumbers(uid,course,undefined,undefined,c.signal).then(rows=>{if(!c.signal.aborted)setNumberSnapshot({course,uid,rows,state:'ready'})}).catch(()=>{if(!c.signal.aborted)setNumberSnapshot({course,uid,rows:[],state:'error'})});return()=>c.abort()},[uid,course,rosterState,roster]);
 const scoreTerm=(id:string)=>numberSearch(scoreSearch,numbers.get(id))?'':scoreSearch;
 const recordsById=useMemo(()=>new Map(records.map(row=>[row.id,row])),[records]);
 const visibleScoreRows=sortByClassroomNumber(roster.filter(x=>x.data.active===true),numbers).filter(x=>{if(quickEdit?.id===x.id)return true;const rec=recordsById.get(x.id),mark=markFor(x.id,rec);const filter=recordsReady&&attendance.ready?scoreFilter:'all';
 if(filter==='outstanding')return rec?.data.submitted!==true&&matchesScoreFilter({id:x.id,name:String(x.data.name)},undefined,scoreTerm(x.id),'all');
 if(filter==='leave'||filter==='absent')return mark===filter&&matchesScoreFilter({id:x.id,name:String(x.data.name)},undefined,scoreTerm(x.id),'all');
 if(filter==='unsubmitted'&&mark)return false;
 return matchesScoreFilter({id:x.id,name:String(x.data.name)},rec?{submitted:rec.data.submitted===true,score:rec.data.score}:undefined,scoreTerm(x.id),filter)});
 const err=()=>setMessage('อ่านข้อมูลไม่ได้ โปรดตรวจสอบสิทธิ์และ Rules');
 useEffect(()=>{const {db}=firebaseServices();setCourses([]);setCoursesReady(false);return onSnapshot(admin?query(collection(db,'teachingAssignments'),limit(501)):query(collection(db,'teachingAssignments'),where('teacherUid','==',uid),limit(501)),{includeMetadataChanges:true},s=>{const ready=!s.metadata.fromCache&&!s.metadata.hasPendingWrites&&s.size<=500;setCoursesReady(ready);setCourses(!s.metadata.fromCache&&!s.metadata.hasPendingWrites?s.docs.slice(0,500).map(d=>({id:d.id,data:d.data()})):[])},()=>{setCoursesReady(false);setCourses([]);err()})},[uid,admin]);
 // The school-wide student list is only needed by the enrollment management panel.
 useEffect(()=>{setStudents([]);setStudentState('loading');if(!admin||!managementOpen||!course)return;const {db}=firebaseServices();return onSnapshot(query(collection(db,'students'),limit(500)),{includeMetadataChanges:true},s=>{setStudents(s.metadata.fromCache||s.metadata.hasPendingWrites?[]:s.docs.map(d=>({id:d.id,data:d.data()})));setStudentState(s.metadata.fromCache||s.metadata.hasPendingWrites?'loading':'ready')},()=>{setStudents([]);setStudentState('error');err()})},[uid,admin,managementOpen,course]);
 useEffect(()=>{setRoster([]);setRosterState('loading');setRosterSearch('');setStudent('');setWork([]);setTask('');setScan('');setCamera(false);if(!course)return;const {db}=firebaseServices();const base=doc(db,'teachingAssignments',course);const a=onSnapshot(query(collection(base,'roster'),limit(500)),{includeMetadataChanges:true},s=>{setRoster(s.metadata.fromCache||s.metadata.hasPendingWrites?[]:s.docs.map(d=>({id:d.id,data:d.data()})));setRosterState(s.metadata.fromCache||s.metadata.hasPendingWrites?'loading':'ready')},()=>{setRoster([]);setRosterState('error');err()});const b=onSnapshot(query(collection(base,'work'),limit(500)),s=>setWork(s.docs.map(d=>({id:d.id,data:d.data()}))),err);return()=>{a();b()}},[course]);
 useEffect(()=>{setRecordsReady(false);setRecords([]);setQuickEdit(null);setScoreSearch('');setScoreFilter('all');setHistoryId('');setCamera(false);setScan('');if(!course||!task)return;return onSnapshot(query(collection(firebaseServices().db,'teachingAssignments',course,'work',task,'submissions'),limit(500)),{includeMetadataChanges:true},s=>{setRecordsReady(!s.metadata.fromCache&&!s.metadata.hasPendingWrites);setRecords(s.metadata.fromCache?[]:s.docs.map(d=>({id:d.id,data:d.data()})));if(s.metadata.fromCache)setQuickEdit(null)},()=>{setRecordsReady(false);setRecords([]);setQuickEdit(null);err()})},[course,task]);
 const [summary, setSummary] = useState<{
  course: string;
  works: (GradeWork & {missing:number; pending:number})[];
  rows: { id: string; name: string; points: number; graded: number; possible: number; submitted: number }[];
 } | null>(null);
 const [summarySearch,setSummarySearch]=useState('');
 const [summaryFilter,setSummaryFilter]=useState<'all'|'missing'|'pending'>('all');
 useEffect(() => { setSummary(null); }, [course, roster, work, records]);
 useEffect(() => { setSummarySearch(''); setSummaryFilter('all'); }, [course]);
 async function loadSummary() {
  if (!selected || busy || rosterState !== 'ready' || roster.length >= 500 || work.length >= 500) return;
  setBusy(true);
  setSummary(null);
  try {
   const base = doc(firebaseServices().db, 'teachingAssignments', course);
   const [confirmedWork, confirmedRoster] = await Promise.all([
    getDocsFromServer(query(collection(base, 'work'), where('active', '==', true), limit(41))),
    getDocsFromServer(query(collection(base, 'roster'), limit(500))),
   ]);
   if (confirmedWork.size > 40 || confirmedRoster.size >= 500 ||
       confirmedWork.metadata.hasPendingWrites || confirmedRoster.metadata.hasPendingWrites) throw Error('incomplete');
   const totals = confirmedRoster.docs.filter(row => row.data().active === true).map(row => ({
    id: row.id, name: String(row.data().name), points: 0, graded: 0, possible: 0, submitted: 0,
   }));
   const byId = new Map(totals.map(row => [row.id, row]));
   const works: NonNullable<typeof summary>['works'] = [];
   for (const work of confirmedWork.docs) {
    const { maxScore, title } = work.data();
    if (typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0) throw Error('invalid work');
    const snap = await getDocsFromServer(query(collection(work.ref, 'submissions'), limit(500)));
    if (snap.size >= 500 || snap.metadata.hasPendingWrites) throw Error('incomplete');
    const scores = new Map<string, number>();
    let submittedCount = 0;
    for (const submission of snap.docs) {
     const { submitted, score } = submission.data();
     const row = byId.get(submission.id);
     if (!row || submitted !== true) continue;
     row.submitted++;
     submittedCount++;
     if (typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= maxScore) {
      scores.set(row.id, score);
      row.points += score;
      row.graded++;
      row.possible += maxScore;
     }
    }
    works.push({ id: work.id, title: String(title), maxScore, scores,
     missing: totals.length - submittedCount, pending: submittedCount - scores.size });
   }
   setSummary({ course, rows: totals, works });
   setMessage('โหลดสรุปคะแนนแล้ว');
  } catch {
   setMessage('โหลดสรุปไม่ได้ หรือข้อมูลเกินขีดจำกัด');
  } finally {
   setBusy(false);
  }
 }
 async function enroll(e:FormEvent){e.preventDefault();const s=students.find(x=>x.id===student&&x.data.active===true);if(!admin||!selected||!s||rosterState!=='ready'||studentState!=='ready')return;setBusy(true);try{await setDoc(doc(firebaseServices().db,'teachingAssignments',course,'roster',s.id),{studentId:s.id,name:s.data.name,active:true});setStudent('');setMessage('เพิ่มนักเรียนในรายวิชาแล้ว')}catch{setMessage('เพิ่มนักเรียนไม่สำเร็จ')}finally{setBusy(false)}}

 function beep(ok:boolean){if(!sound)return;try{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();o.frequency.value=ok?740:250;g.gain.value=.07;o.connect(g);g.connect(a.destination);o.start();o.stop(a.currentTime+.12);o.onended=()=>void a.close()}catch{}}
 async function change(id:string,value:number|null,submitted:boolean,expected?:Row){if(lock.current||busy||!selected||!selectedWork||!recordsReady||rosterState!=='ready')return false;lock.current=true;setBusy(true);try{const {db}=firebaseServices();const ref=doc(db,'teachingAssignments',course,'work',task,'submissions',id),audit=doc(collection(ref,'history'));const result=await runTransaction(db,async tx=>{const old=await tx.get(ref);const prior=old.data();const next={studentId:id,submitted,score:value,updatedBy:uid,updatedAt:serverTimestamp()};if(expected){if(!prior||prior.auditId!==expected.data.auditId||prior.score!==expected.data.score||prior.submitted!==expected.data.submitted)throw Error('stale')}else if(prior?.submitted===true)return false;if(old.exists()){tx.set(audit,{beforeScore:prior!.score,beforeSubmitted:prior!.submitted,afterScore:value,afterSubmitted:submitted,actor:uid,at:serverTimestamp()});tx.set(ref,{...next,auditId:audit.id,...(prior?.legacy?{legacy:prior.legacy}:{})})}else{if(expected||!submitted)throw Error();tx.set(ref,next)}return true});const synced=!result||await syncStudentWork(uid,course,task,id);setMessage(result?'บันทึกสำเร็จ: '+(roster.find(x=>x.id===id)?.data.name||id)+(synced?'':' · ซิงก์ระบบนักเรียนไม่สำเร็จ'):'รายการนี้ส่งงานแล้ว ไม่บันทึกซ้ำ');beep(result);setScan('');setHistoryId('');return result}catch{setMessage('บันทึกไม่สำเร็จ: ข้อมูลอาจเปลี่ยนแล้ว หรือสิทธิ์ไม่เพียงพอ');beep(false);return false}finally{lock.current=false;setBusy(false);if(!expected)input.current?.focus()}}
 async function record(code:string){if(lock.current||busy||!selected||!selectedWork||!recordsReady||quickEdit!==null||rosterState!=='ready'){setMessage('ยังไม่พร้อมบันทึก กรุณารอข้อมูลแล้วกดบันทึก');return}const id=code.trim();if(!roster.some(x=>x.id===id&&x.data.active===true)){setMessage('ไม่พบรหัสนักเรียนในรายวิชานี้');beep(false);return}const value=mode==='submit'?null:Number(score);if(value!==null&&(!score.trim()||!Number.isFinite(value)||value<0||value>selectedWork.data.maxScore)){setMessage('คะแนนต้องอยู่ในช่วง 0 ถึงคะแนนเต็ม');return}await change(id,value,true)}
 function edit(rec:Row){setQuickEdit({id:rec.id,raw:rec.data.score===null?'':String(rec.data.score),expected:rec})}
 async function saveQuickEdit(e:FormEvent){e.preventDefault();if(!quickEdit||!selectedWork||busy||!recordsReady||rosterState!=='ready'||!roster.some(x=>x.id===quickEdit.id&&x.data.active===true))return;const parsed=parseQuickScore(quickEdit.raw,selectedWork.data.maxScore);if(!parsed.ok){setMessage('คะแนนไม่ถูกต้อง');return}const pending=quickEdit;const current=records.find(row=>row.id===pending.id);if(!current||current.data.auditId!==pending.expected.data.auditId||current.data.score!==pending.expected.data.score||current.data.submitted!==pending.expected.data.submitted){setMessage('คะแนนเปลี่ยนแล้ว กรุณายกเลิกและเปิดแก้ไขใหม่');return}if(parsed.value===current.data.score){setQuickEdit(null);setMessage('ไม่มีการเปลี่ยนแปลงคะแนน');return}if(await change(pending.id,parsed.value,true,pending.expected))setQuickEdit(null)}
 const summaryRows=summary?sortByClassroomNumber(summary.rows,numbers).filter(row=>(numberSearch(summarySearch,numbers.get(row.id))||matchesScoreFilter(row,undefined,summarySearch,'all'))&&
  (summaryFilter==='all'||(summaryFilter==='missing'?row.submitted<summary.works.length:row.graded<row.submitted))):undefined;
 const examWorks=examPeriod?work.filter(x=>x.data.active===true&&x.data.importPending!==true&&matchesExamPeriod(x.data.title,examPeriod)):[];
 const examWork=examWorks.find(x=>x.id===task);
 function previousFor(data:DocumentData|undefined):ExamPrevious{return data?{score:data.score,submitted:data.submitted,auditId:typeof data.auditId==='string'?data.auditId:null,updatedAt:timestampMillis(data.updatedAt)}:null}
 async function saveExamEntries(entries:{id:string;score:number;previous:ExamPrevious}[]){
  if(lock.current||busy||!selected||!examWork||!examPeriod||!recordsReady||rosterState!=='ready'||roster.length>=500||records.length>=500||!entries.length||entries.length>50||new Set(entries.map(e=>e.id)).size!==entries.length)throw Error('not ready');
  const max=examWork.data.maxScore,title=examWork.data.title;
  if(entries.some(e=>!roster.some(r=>r.id===e.id&&r.data.active===true)||!Number.isFinite(e.score)||e.score<0||e.score>max))throw Error('invalid score');
  lock.current=true;setBusy(true);
  const results:{id:string;state:'saved'|'sync'|'failed'}[]=[];
  try{
   const {db}=firebaseServices(),courseRef=doc(db,'teachingAssignments',course),workRef=doc(courseRef,'work',task);
   for(let i=0;i<entries.length;i+=3){
    const next=await Promise.all(entries.slice(i,i+3).map(async entry=>{
     try{
      const ref=doc(workRef,'submissions',entry.id),audit=doc(collection(ref,'history')),rosterRef=doc(courseRef,'roster',entry.id);
      await runTransaction(db,async tx=>{
       const [c,w,r,old]=await Promise.all([tx.get(courseRef),tx.get(workRef),tx.get(rosterRef),tx.get(ref)]);
       const cd=c.data(),wd=w.data(),rd=r.data(),prior=old.data();
       if(!cd||cd.active!==true||cd.teacherUid!==selected.data.teacherUid||cd.subjectId!==selected.data.subjectId||cd.roomId!==selected.data.roomId||cd.termId!==selected.data.termId||(!admin&&cd.teacherUid!==uid)||!wd||wd.active!==true||wd.importPending===true||wd.title!==title||wd.maxScore!==max||!rd||rd.active!==true||!sameExamPrevious(entry.previous,previousFor(prior)))throw Error('stale');
       const update={studentId:entry.id,score:entry.score,submitted:true,updatedBy:uid,updatedAt:serverTimestamp()};
       if(old.exists()){
        tx.set(audit,{beforeScore:prior!.score,beforeSubmitted:prior!.submitted,afterScore:entry.score,afterSubmitted:true,actor:uid,at:serverTimestamp()});
        tx.set(ref,{...update,auditId:audit.id,...(prior!.legacy?{legacy:prior!.legacy}:{})});
       }else tx.set(ref,update);
      });
      let synced=false;try{synced=await syncStudentWork(uid,course,task,entry.id)}catch{}
      return {id:entry.id,state:synced?'saved' as const:'sync' as const};
     }catch{return {id:entry.id,state:'failed' as const}}
    }));results.push(...next);
   }
   return results;
  }finally{lock.current=false;setBusy(false)}
 }
 function chooseExamPeriod(next:ExamPeriod|null){if(busy||quickEdit!==null)return;setExamPeriod(next);setCreateExam(false);chooseTask('');setCamera(false)}
 return <div className="teaching-grid sakura-scanner"><section className="panel scanner-intro"><small>SMART SCANNER</small><h2 className="sakura-icon-heading"><SakuraIcon name="scanner"/> {examPeriod?"Smart Exam · กรอกคะแนนสอบ":"ตรวจงานและให้คะแนน"}</h2><div className="filters" role="group" aria-label="ประเภทคะแนน"><button type="button" aria-pressed={examPeriod===null} disabled={busy||quickEdit!==null} onClick={()=>chooseExamPeriod(null)}>ตรวจงาน</button>{(["midterm","final"] as const).map(period=><button key={period} type="button" className={examPeriod===period?"primary":undefined} aria-pressed={examPeriod===period} disabled={busy||quickEdit!==null} onClick={()=>chooseExamPeriod(period)}>{EXAM_LABELS[period]}</button>)}</div><p>เลือกวิชา ห้องเรียน และรายการที่ต้องการกรอกคะแนน</p><div className="checking-selectors"><label>รายวิชา<select value={subjectChoice} disabled={busy||quickEdit!==null} onChange={e=>{setSubjectChoice(e.target.value);setRoomChoice('');switchCourse('')}}><option value="">เลือกวิชา</option>{subjects.map(id=><option key={id} value={id}>{id}</option>)}</select></label><label>ห้องเรียน<select value={roomChoice} disabled={busy||quickEdit!==null||!subjectChoice} onChange={e=>chooseRoom(e.target.value)}><option value="">เลือกห้อง</option>{rooms.map(id=><option key={id} value={id}>{id}</option>)}</select></label></div>{candidates.length>1&&<label className="checking-duplicate-scope">พบวิชาและห้องซ้ำ กรุณาเลือกชุดการสอนให้ตรงก่อนตรวจคะแนน<select value={course} disabled={busy||quickEdit!==null} onChange={e=>switchCourse(e.target.value)}><option value="">เลือกชุดการสอน</option>{candidates.map(x=><option key={x.id} value={x.id}>{String(x.data.termId)} · {x.id}</option>)}</select></label>}{selected&&<><div className="checking-scope"><strong>{subjectChoice}</strong><span>· ห้อง {roomChoice}</span></div><div className="checking-selectors"><label>{examPeriod?"รายการสอบ":"งานที่ต้องการตรวจ"}<select value={(examPeriod?examWork:selectedWork)?task:''} disabled={busy||quickEdit!==null} onChange={e=>chooseTask(e.target.value)}><option value="">เลือกงาน</option>{(examPeriod?examWorks:work.filter(x=>x.data.active===true)).map(x=><option key={x.id} value={x.id}>{String(x.data.title)} · {String(x.data.maxScore)} คะแนน</option>)}</select></label></div></>}<p role="status" aria-live="polite" className="hybrid-scan-notice">{message}</p></section>{examPeriod?<>{selected&&<><section className="panel"><h2>{EXAM_LABELS[examPeriod]}</h2><p>เลือกงานสอบเดิมจากชื่อที่ตรงกับประเภทสอบ ไม่สร้างงานซ้ำโดยอัตโนมัติ หากชื่อไม่ตรงให้กลับไปแท็บตรวจงานเพื่อเลือกหรือแก้ชื่อ</p><button type="button" disabled={busy} onClick={()=>setCreateExam(v=>!v)}>{createExam?'ปิดการสร้างรายการสอบ':'สร้างรายการสอบใหม่ (ถ้ายังไม่มี)'}</button>{createExam&&<><p>ตรวจสอบรายการสอบเดิมของทุกห้องก่อนสร้าง · ค่าเริ่มต้น 20 คะแนน ปรับได้</p><MultiClassAssignment key={course+'-'+examPeriod} initialTitle={EXAM_LABELS[examPeriod]} initialScore="20" uid={uid} admin={admin} anchor={selected} rows={courses} ready={coursesReady} blocked={busy} setParentBusy={setBusy} onCreated={(id,value)=>{setRecordsReady(false);setRecords([]);setTask(id);setScore(value);setCamera(false)}}/></>}</section>{examWork&&<>{rosterState==='ready'&&roster.length<500&&records.length<500?<><ExamScoreEntry key={course+'-'+task+'-'+examWork.data.maxScore+'-'+examWork.data.title} title={String(examWork.data.title)} scope={subjectChoice+' · ห้อง '+roomChoice+' · ภาคเรียน '+String(selected.data.termId)} max={Number(examWork.data.maxScore)} blocked={busy||!recordsReady} people={sortByClassroomNumber(roster.filter(r=>r.data.active===true),numbers).map(r=>({id:r.id,name:String(r.data.name),no:numbers.get(r.id),previous:previousFor(recordsById.get(r.id)?.data)}))} onSave={saveExamEntries}/><ExamImportPreview key={course+'-'+task} room={roomChoice} numberingReady={numberState?.state==='ready'} targetMax={examWork.data.maxScore} target={{courseId:course,workId:examWork.id,subject:subjectChoice,term:String(selected.data.termId),room:roomChoice,title:String(examWork.data.title),period:examPeriod,max:examWork.data.maxScore}} roster={roster.filter(r=>r.data.active===true).map(r=>{const rec=recordsById.get(r.id);return {id:r.id,name:String(r.data.name),no:numbers.get(r.id),submitted:rec?.data.submitted===true,score:rec?.data.submitted===true?rec.data.score:null}})}/></>:<section className="panel"><p>กำลังตรวจสอบรายชื่อและคะแนนจากเซิร์ฟเวอร์ หรือข้อมูลเกินขีดจำกัด</p></section>}</>}</>}</>:<>{selected&&<><details className="panel checking-tools"><summary>ทดลองจัดการงาน · ข้อมูลจำลอง</summary><AssignmentManagerPreview/></details><section className="panel multi-class-panel"><h2>จัดการชิ้นงาน</h2><div className="filters" role="group" aria-label="จัดการชิ้นงาน"><button type="button" className={workAction==='create'?'primary':undefined} aria-pressed={workAction==='create'} disabled={busy||quickEdit!==null} onClick={()=>setWorkAction(x=>x==='create'?null:'create')}>＋ สร้างงาน</button><button type="button" className={workAction==='edit'?'primary':undefined} aria-pressed={workAction==='edit'} disabled={busy||quickEdit!==null||!selectedWork||!isMultiAssignmentId(task)} onClick={()=>setWorkAction(x=>x==='edit'?null:'edit')}>แก้ไขงาน</button><button type="button" className={workAction==='archive'?'primary':undefined} aria-pressed={workAction==='archive'} disabled={busy||quickEdit!==null||!work.some(x=>x.data.active===true&&x.data.importPending!==true)} onClick={()=>setWorkAction(x=>x==='archive'?null:'archive')}>ลบงาน</button></div>{workAction==='archive'?<label>เลือกชิ้นงานที่จะลบ<select value={selectedWork?.data.importPending!==true&&selectedWork?task:''} disabled={busy||quickEdit!==null} onChange={e=>chooseTask(e.target.value)}><option value="">เลือกงาน</option>{work.filter(x=>x.data.active===true&&x.data.importPending!==true).map(x=><option key={x.id} value={x.id}>{String(x.data.title)} · {String(x.data.maxScore)} คะแนน</option>)}</select></label>:(!selectedWork||!isMultiAssignmentId(task))&&<small>การแก้ชื่อและคะแนนเต็มรองรับงานหลายห้อง · ลบงานเดิมได้จากแท็บลบงาน</small>}<div hidden={workAction!=='create'}><MultiClassAssignment key={JSON.stringify(['multi-create',course])} uid={uid} admin={admin} anchor={selected} rows={courses} ready={coursesReady} blocked={busy||quickEdit!==null} setParentBusy={setBusy} onCreated={(id,value)=>{if(task!==id){setRecordsReady(false);setRecords([]);setTask(id);setScore(value);setCamera(false)}}}/></div>{selectedWork&&<div hidden={workAction!=='edit'&&workAction!=='archive'}>{(isMultiAssignmentId(task)||(workAction==='archive'&&selectedWork.data.importPending!==true))&&<MultiClassDeadline showArchivePreview={workAction==='archive'} key={JSON.stringify(['grouped-work',course,task])} uid={uid} admin={admin} anchor={selected} rows={courses} work={selectedWork} ready={coursesReady} blocked={busy||quickEdit!==null} setParentBusy={setBusy} onArchiveResult={setMessage}/>}</div>}</section>{selectedWork&&<section className="panel"><h2>ตรวจงาน · {selectedWork.data.title}</h2>{recordsReady&&attendance.ready&&rosterState==='ready'&&roster.length<500&&records.length<500?<ScoreSummary key={JSON.stringify(['score-summary',course,task])} compact title={String(selectedWork.data.title)} maxScore={Number(selectedWork.data.maxScore)} rows={roster.filter(x=>x.data.active===true).map(x=>{const rec=recordsById.get(x.id)?.data,legacy=rec?.auditId?null:rec?.legacy?.status;return {id:x.id,name:String(x.data.name),no:numbers.get(x.id),submitted:rec?.submitted===true,score:rec?.submitted===true&&typeof rec.score==='number'?rec.score:null,attendance:attendanceFor(rec?.submitted===true,attendance.values[x.id],legacy)}})}/>:<p>กำลังตรวจสอบข้อมูล หรือถึงขีดจำกัดการอ่าน ไม่แสดงยอดที่อาจไม่ครบ</p>}{selectedWork.data.legacyDue&&<p>กำหนดส่งเดิม: {selectedWork.data.legacyDue}</p>}<WorkTracking key={JSON.stringify(['work-tracking',course,task])} uid={uid} course={course} work={task} deadline={timestampMillis(selectedWork.data.deadline)} revision={timestampMillis(selectedWork.data.revisionDeadline)} ready={attendance.ready&&recordsReady&&rosterState==='ready'&&roster.length<500&&records.length<500} blocked={busy||quickEdit!==null} attendance={attendance.values} people={sortByClassroomNumber(roster.filter(x=>x.data.active===true),numbers).map(x=>{const rec=recordsById.get(x.id)?.data;return {id:x.id,name:String(x.data.name),no:numbers.get(x.id),submitted:rec?.submitted===true,legacy:rec?.auditId?undefined:rec?.legacy?.status}})}/><details className="panel checking-tools checking-scan-tools" onToggle={e=>{if(!e.currentTarget.open)setCamera(false)}}><summary>เครื่องมือสแกนและให้คะแนน</summary><div className="scanner-station" aria-label="เครื่องมือตรวจงาน">
 <div className={'scanner-zone '+(recordsReady&&rosterState==='ready'&&!busy&&quickEdit===null?'is-ready':'is-waiting')}>
  <div className="scanner-zone-icon" aria-hidden="true"><SakuraIcon name="scanner"/></div>
  <strong>{busy?'กำลังบันทึก':quickEdit!==null?'กำลังแก้คะแนน':recordsReady&&rosterState==='ready'?'พร้อมสแกน':'กำลังตรวจสอบข้อมูล'}</strong>
  <small>QR Code / Barcode · ใช้กล้องหรือเครื่องสแกน USB</small>
  <button type="button" className="primary" disabled={!camera&&(busy||!recordsReady||rosterState!=='ready'||quickEdit!==null)} onClick={()=>setCamera(x=>!x)}>{camera?'ปิดกล้อง':'เปิดกล้องสแกน'}</button>
  {camera&&<Camera continuous={autoSave} ready={!busy&&recordsReady&&rosterState==='ready'&&quickEdit===null} onCode={code=>{if(lock.current||busy||!recordsReady||quickEdit!==null||rosterState!=='ready')return;setScan(code);if(autoSave)void record(code);else{setCamera(false);input.current?.focus()}}}/>}
 </div>
 <form className="scanner-code-row" onSubmit={e=>{e.preventDefault();void record(scan)}}>
  <label>รหัสนักเรียน<input ref={input} autoComplete="off" value={scan} onChange={e=>setScan(e.target.value)} placeholder="สแกนหรือพิมพ์รหัส แล้วกด Enter" required disabled={quickEdit!==null}/></label>
  <button disabled={busy||!recordsReady||rosterState!=='ready'||quickEdit!==null||!scan.trim()} className="primary">{mode==='grade'?'บันทึกคะแนน':'รับงาน'}</button>
 </form>
 <div className="scanner-grade-bar">
  <div className="scanner-mode"><small>โหมดตรวจงาน</small><div role="group" aria-label="โหมดตรวจงาน"><button type="button" aria-pressed={mode==='submit'} disabled={busy||quickEdit!==null} onClick={()=>setMode('submit')}>รับงานก่อน</button><button type="button" aria-pressed={mode==='grade'} disabled={busy||quickEdit!==null} onClick={()=>setMode('grade')}>ให้คะแนนทันที</button></div></div>
  {mode==='grade'&&<div className="scanner-score-stepper"><label htmlFor="scanner-score-input">คะแนนที่ให้</label><div><button type="button" aria-label="ลดหนึ่งคะแนน" disabled={busy||quickEdit!==null} onClick={()=>setScore(String(Math.max(0,Math.min(selectedWork.data.maxScore,(Number(score)||0)-1))))}>−</button><input id="scanner-score-input" type="number" min="0" max={selectedWork.data.maxScore} step="any" value={score} disabled={busy||quickEdit!==null} onChange={e=>setScore(e.target.value)}/><button type="button" aria-label="เพิ่มหนึ่งคะแนน" disabled={busy||quickEdit!==null} onClick={()=>setScore(String(Math.min(selectedWork.data.maxScore,Math.max(0,(Number(score)||0)+1))))}>+</button><small>/ {selectedWork.data.maxScore}</small></div></div>}
  <label className="scanner-sound"><input type="checkbox" checked={autoSave} disabled={busy||quickEdit!==null} onChange={e=>{setCamera(false);setAutoSave(e.target.checked)}}/> บันทึกอัตโนมัติหลังสแกน</label>
  <label className="scanner-sound"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/> เสียงแจ้งเตือน</label>
 </div>
 <small>{camera?(autoSave?(mode==='grade'?'สแกนแล้วบันทึกคะแนนที่ตั้งไว้ทันที · รอผลบันทึกก่อนสแกนคนถัดไป':'สแกนแล้วรับงานทันที (ยังไม่ให้คะแนน) · รอผลบันทึกก่อนสแกนคนถัดไป'):'สแกนแล้วตรวจสอบรหัสและกดบันทึกเพื่อยืนยัน'):'USB หรือพิมพ์รหัสแล้วกด Enter เพื่อบันทึก · ตรวจรายวิชาและงานก่อนเริ่ม'}</small>
 <div className="scanner-feedback" data-feedback={message.startsWith('บันทึกสำเร็จ:')&&!message.includes('ไม่สำเร็จ')?'success':message.includes('ไม่สำเร็จ')||message.includes('ไม่ได้')?'error':'neutral'}>{message||'พร้อมรับงานเมื่อเลือกข้อมูลครบ'}</div>
 </div></details><p>ส่งแล้ว {records.filter(r=>r.data.submitted===true).length} รายการ · รายชื่อ {roster.filter(x=>x.data.active).length} คน</p><div className="filters score-search-filters"><label>ค้นหานักเรียนในตารางคะแนน<input value={scoreSearch} disabled={busy||quickEdit!==null} onChange={e=>setScoreSearch(e.target.value)} placeholder="เลขที่ / ชื่อ / รหัสนักเรียน"/></label><label>สถานะคะแนน<select value={scoreFilter} disabled={busy||quickEdit!==null||!recordsReady||!attendance.ready} onChange={e=>setScoreFilter(e.target.value as TrackingFilter)}><option value="all">ทั้งหมด</option><option value="outstanding">ยังไม่ส่งทั้งหมด (รวมลา / ขาด)</option><option value="unsubmitted">ยังไม่ส่ง (ไม่รวมลา / ขาด)</option><option value="leave">ลา</option><option value="absent">ขาด</option><option value="ungraded">ส่งแล้ว รอคะแนน</option><option value="graded">ตรวจแล้ว (รวม 0 คะแนน)</option></select></label></div><p role="status">แสดง {visibleScoreRows.length} จาก {roster.filter(x=>x.data.active===true).length} คน{!recordsReady?' · กำลังตรวจสอบสถานะคะแนน':''}</p><p role="status">{numberState?.state==='error'?'โหลดเลขที่ไม่ได้ · ยังตรวจงานได้ตามปกติ':numberState?.state==='ready'?'เรียงตามเลขที่ · ไม่มีเลขที่ '+roster.filter(r=>r.data.active===true&&!numbers.has(r.id)).length+' คน':'กำลังโหลดเลขที่…'}</p><div className="checking-layout"><button type="button" aria-pressed={layout==='cards'} disabled={quickEdit!==null} onClick={()=>setLayout('cards')}>การ์ดนักเรียน</button><button type="button" aria-pressed={layout==='table'} onClick={()=>setLayout('table')}>ตารางคะแนน</button></div>{(layout==='table'||quickEdit!==null)&&<p className="score-mobile-hint">เลื่อนตารางซ้าย–ขวาเพื่อดูสถานะและปุ่มจัดการ หรือเลือกการ์ดนักเรียนเพื่อดูเต็มจอ</p>}{layout==='cards'&&quickEdit===null?<div className="checking-cards">{visibleScoreRows.map(x=>{const rec=recordsById.get(x.id);const sent=rec?.data.submitted===true;return <article className={'checking-card '+(!recordsReady?'waiting':sent?'received':'missing')} data-score-state={stateFor(x.id,rec)} key={x.id}><div className="checking-card-info"><strong>เลขที่ {numbers.get(x.id)??'—'} · {x.data.name}</strong><small>{x.id}</small><span className="checking-status" data-score-state={stateFor(x.id,rec)}>{stateLabels[stateFor(x.id,rec)]}{sent&&rec!.data.score!==null?' · '+rec!.data.score+' คะแนน':''}</span></div><button type="button" className="checking-mark" aria-label={sent?'แก้คะแนน '+x.data.name:'รับงาน '+x.data.name} disabled={busy||!recordsReady||rosterState!=='ready'} onClick={()=>{if(sent&&rec){setLayout('table');edit(rec)}else void record(x.id)}}>{sent?'✓':'＋'}</button></article>})}</div>:<div className="score-table-scroll" tabIndex={0} role="region" aria-label="ตารางคะแนนงานปัจจุบัน"><table className="sakura-score-table current-score-table"><caption>ตารางคะแนนงานปัจจุบัน · เรียงตามเลขที่</caption><thead><tr><th scope="col">เลขที่</th><th scope="col">นักเรียน</th><th scope="col">คะแนน / {selectedWork.data.maxScore}</th><th scope="col">สถานะ</th><th scope="col">จัดการ</th></tr></thead><tbody>{visibleScoreRows.map(x=>{const rec=recordsById.get(x.id);const sent=rec?.data.submitted===true;return <tr key={x.id}><td>{numbers.get(x.id)??'—'}</td><td><div><strong>{x.data.name}</strong><small>{x.id}</small>{rec?.data.legacy&&<small>ประวัติเดิม: {rec.data.legacy.status==='leave'?'ลา':rec.data.legacy.status==='absent'?'ขาด':rec.data.legacy.status==='submitted'?'ส่งแล้ว':'ไม่ส่ง'} · {rec.data.legacy.note||'ไม่มีหมายเหตุ'}{rec.data.legacy.originalTs!=null?' · '+new Date(rec.data.legacy.originalTs).toLocaleString('th-TH'):''}</small>}</div></td><td>{quickEdit?.id===x.id?<form className="score-inline-edit" onSubmit={saveQuickEdit}><label>คะแนนใหม่ (เว้นว่าง = รอคะแนน)<input aria-label={'คะแนนใหม่ '+x.id} autoFocus type="text" inputMode="decimal" autoComplete="off" value={quickEdit.raw} disabled={busy} onChange={e=>setQuickEdit(old=>old?{...old,raw:e.target.value}:null)}/></label><button className="primary" disabled={busy||!recordsReady||rosterState!=='ready'}>บันทึกคะแนน</button><button type="button" disabled={busy} onClick={()=>setQuickEdit(null)}>ยกเลิก</button></form>:sent&&recordsReady&&rec!.data.score!==null?rec!.data.score:'—'}</td><td><span className="checking-status" data-score-state={stateFor(x.id,rec)}>{stateLabels[stateFor(x.id,rec)]}</span></td><td><div className="score-row-actions">{!sent&&<button disabled={busy||!recordsReady||quickEdit!==null||rosterState!=='ready'} onClick={()=>record(x.id)}>รับงาน</button>}{sent&&rec&&<><button disabled={busy||!recordsReady||rosterState!=='ready'||quickEdit!==null} onClick={()=>edit(rec)}>แก้คะแนน</button><button disabled={busy||quickEdit!==null||!recordsReady||rosterState!=='ready'} onClick={()=>{if(window.confirm('ยกเลิกการส่งงานรายการนี้?'))void change(rec.id,null,false,rec)}}>ยกเลิกส่ง</button></>}{rec&&<button aria-expanded={historyId===rec.id} onClick={()=>setHistoryId(historyId===rec.id?'':rec.id)}>ประวัติ</button>}</div></td></tr>})}</tbody></table></div>}{historyId&&recordsReady&&rosterState==='ready'&&roster.some(x=>x.id===historyId&&x.data.active===true)&&recordsById.has(historyId)&&
  <ScoreHistory key={JSON.stringify([course,task,historyId])} course={course} task={task} student={historyId} onClose={()=>setHistoryId('')}/>}
 <p>คะแนนเฉลี่ยของงาน (เฉพาะผู้ได้คะแนน): {(()=>{const graded=records.filter(x=>x.data.submitted&&typeof x.data.score==='number');return graded.length?(graded.reduce((sum,x)=>sum+x.data.score,0)/graded.length).toFixed(2):'—'})()} / {selectedWork.data.maxScore}</p></section>}{selectedWork&&recordsReady&&rosterState==='ready'&&roster.length<500&&!busy&&quickEdit===null&&roster.some(r=>r.data.active===true)&&<ExamImportPreview key={course+'-'+task} room={roomChoice} numberingReady={numberState?.state==='ready'} targetMax={selectedWork.data.maxScore} target={{courseId:course,workId:selectedWork.id,subject:subjectChoice,term:String(selected.data.termId),room:roomChoice,title:String(selectedWork.data.title),period:null,max:selectedWork.data.maxScore}} roster={roster.filter(r=>r.data.active===true).map(r=>{const rec=recordsById.get(r.id);return {id:r.id,name:String(r.data.name),no:numbers.get(r.id),submitted:rec?.data.submitted===true,score:rec?.data.submitted===true?rec.data.score:null}})}/>}<details className="panel checking-tools" open={managementOpen} onToggle={e=>setManagementOpen(e.currentTarget.open)}><summary>จัดการรายชื่อและสรุปคะแนน</summary><div className="checking-management">{admin&&managementOpen&&rosterState==='ready'&&numberState?.state==='ready'&&<ClassroomNumberEditor key={course} uid={uid} courseId={course} room={String(selected.data.roomId)} term={String(selected.data.termId)} roster={sortByClassroomNumber(roster.filter(r=>r.data.active===true),numbers).map(r=>({id:r.id,name:String(r.data.name)}))} numbers={numberState.rows} onSaved={rows=>setNumberSnapshot({course,uid,rows,state:'ready'})}/>}{admin&&<section className="panel"><h2>เพิ่มนักเรียนเข้ารายวิชา</h2><p>เลือกเฉพาะนักเรียนที่เรียนวิชาและห้องนี้จากข้อมูลกลาง ระบบไม่เพิ่มนักเรียนทุกห้องให้โดยอัตโนมัติ</p>{studentState==='loading'&&<p>กำลังตรวจสอบข้อมูลกลาง…</p>}{studentState==='error'&&<p role="alert">อ่านข้อมูลนักเรียนกลางไม่ได้ โปรดตรวจสอบสิทธิ์และการเชื่อมต่อ</p>}{studentState==='ready'&&students.length===0&&<p>ยังไม่มีข้อมูลนักเรียนกลาง ให้เพิ่มหรือ Import ในเมนูรายงานและป้ายก่อน</p>}<form className="filters" onSubmit={enroll}><label>นักเรียน<select required value={student} onChange={e=>setStudent(e.target.value)}><option value="">เลือกจากข้อมูลกลาง</option>{students.filter(x=>x.data.active&&!roster.some(r=>r.id===x.id&&r.data.active)).map(x=><option key={x.id} value={x.id}>{x.id} · {x.data.name}</option>)}</select></label><button className="primary" disabled={busy||studentState!=='ready'||rosterState!=='ready'||!student}>เพิ่มเข้ารายวิชา</button></form></section>}
 {admin && <BulkRosterPreview key={JSON.stringify(['bulk-roster',course])} roomId={String(selected.data.roomId)}
  ready={studentState === 'ready' && rosterState === 'ready' && students.length < 500 && roster.length < 500}
  students={students.map(row => ({ id: row.id, name: String(row.data.name), active: row.data.active === true }))}
  roster={roster.map(row => ({ id: row.id, active: row.data.active === true }))} />}
 <section className="panel"><h2>รายชื่อนักเรียนในรายวิชา</h2>{rosterState==='loading'?<p role="status">กำลังตรวจสอบรายชื่อจากเซิร์ฟเวอร์…</p>:rosterState==='error'?<p role="alert">อ่านรายชื่อไม่ได้ กรุณาตรวจสอบสิทธิ์และ Firebase Rules</p>:<><p>นักเรียนที่เปิดใช้งาน {roster.filter(x=>x.data.active===true).length} คน</p>{roster.length>=500&&<p>ถึงขีดจำกัดการแสดง 500 รายการ จำนวนอาจไม่ครบ</p>}{!roster.some(x=>x.data.active===true)?<p>{admin?'ยังไม่มีนักเรียนในรายวิชานี้ กรุณาเพิ่มจากข้อมูลกลางด้านบน':'ยังไม่มีนักเรียนในรายวิชานี้ กรุณาติดต่อผู้ดูแลให้เพิ่มรายชื่อ'}</p>:<><label>ค้นหารายชื่อหรือรหัส<input value={rosterSearch} onChange={e=>setRosterSearch(e.target.value)} placeholder="ชื่อ / รหัสนักเรียน"/></label>{sortByClassroomNumber(roster,numbers).filter(x=>x.data.active===true&&(numberSearch(rosterSearch,numbers.get(x.id))||(x.id+' '+x.data.name).toLowerCase().includes(rosterSearch.trim().toLowerCase()))).map(x=><div key={x.id} className="rank"><div><strong>เลขที่ {numbers.get(x.id)??'—'} · {x.data.name}</strong><small>{x.id}</small></div></div>)}{!roster.some(x=>x.data.active===true&&(numberSearch(rosterSearch,numbers.get(x.id))||(x.id+' '+x.data.name).toLowerCase().includes(rosterSearch.trim().toLowerCase())))&&<p>ไม่พบรายชื่อที่ค้นหา</p>}</>}</>}</section><section className="panel"><h2>สรุปงานและคะแนนของรายวิชา</h2><p>คะแนนสะสมเฉพาะงานที่ตรวจแล้ว ไม่ใช่เกรดสุดท้าย · โหลดใหม่เพื่ออัปเดต · สูงสุด 40 งาน</p><button disabled={busy||rosterState!=='ready'||roster.length>=500||work.length>=500} onClick={()=>void loadSummary()}>โหลดสรุปคะแนน</button>{summary?.course===course&&<>
  <p>{summary.works.length} งาน · มีงานยังไม่ส่ง {summary.rows.filter(row=>row.submitted<summary.works.length).length} คน · มีงานรอคะแนน {summary.rows.filter(row=>row.graded<row.submitted).length} คน</p>
  <p>งานยังไม่ส่งรวมรายการลาและขาดที่ยังไม่มีการส่งงาน</p>
  <details>
   <summary>ดูยอดค้างแยกตามงาน</summary>
   {summary.works.length===0?<p>ยังไม่มีงานที่เปิดใช้งาน</p>:<ul>{summary.works.map(item=>
    <li key={item.id}>{item.title} · ยังไม่ส่ง {item.missing} คน · รอคะแนน {item.pending} คน</li>)}</ul>}
  </details>
  <div className="filters">
   <label>ค้นหาในรายวิชา<input value={summarySearch} onChange={e=>setSummarySearch(e.target.value)} placeholder="ชื่อ / รหัสนักเรียน"/></label>
   <label>งานค้าง<select value={summaryFilter} onChange={e=>setSummaryFilter(e.target.value as typeof summaryFilter)}>
    <option value="all">นักเรียนทุกคน</option><option value="missing">มีงานยังไม่ส่ง</option><option value="pending">มีงานรอคะแนน</option>
   </select></label>
  </div>
  <div className="score-table-scroll" role="region" aria-label="สรุปงานแยกตามนักเรียน" tabIndex={0}>
   <table><thead><tr><th scope="col">เลขที่</th><th scope="col">นักเรียน</th><th scope="col">ยังไม่ส่ง</th><th scope="col">รอคะแนน</th><th scope="col">ตรวจแล้ว</th><th scope="col">คะแนนสะสม</th></tr></thead>
    <tbody>{summaryRows?.map(row=><tr key={row.id}><td>{numbers.get(row.id)??'—'}</td><td>{row.name} · {row.id}</td><td>{summary.works.length-row.submitted}</td><td>{row.submitted-row.graded}</td>
     <td>{row.graded}</td><td>{row.graded?row.points+' / '+row.possible:'—'}</td></tr>)}</tbody></table>
   {!summaryRows?.length&&<p role="status">ไม่พบนักเรียนตามเงื่อนไขที่เลือก</p>}
  </div>
 </>}
 {summary?.course === course && selected && <WeightedGradePreview key={JSON.stringify(['weighted-grade',course])} students={sortByClassroomNumber(summary.rows,numbers)} works={summary.works} scope={{course,term:String(selected.data.termId),subject:String(selected.data.subjectId),room:String(selected.data.roomId)}}/>}
 </section></div></details></>}</>}<small>รุ่นทดลอง: รองรับรหัสแบบแป้นพิมพ์และ USB ที่ส่ง Enter · กล้องบันทึกอัตโนมัติได้ทั้งโหมดให้คะแนนและรับงานก่อน · ปิดการบันทึกอัตโนมัติได้เมื่ออยากตรวจสอบก่อน · จำกัด 500 รายการต่อชุดข้อมูล</small></div>
}