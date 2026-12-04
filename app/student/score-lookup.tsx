'use client';

import {useEffect, useState, useRef, type FormEvent} from 'react';
import {onIdTokenChanged,GoogleAuthProvider,signInWithPopup,browserPopupRedirectResolver,signOut,type User} from 'firebase/auth';
import {firebaseServices,studentAuth} from '../../lib/firebase';
import Link from 'next/link';
import ViewingWindowNotice from './viewing-window-notice';
import '../student-preview/student-preview.css';
import './student.css';
import {SakuraGrowth} from '../components/sakura-growth';
import {TeacherContact} from '../components/sakura-contact';
import {SakuraAnimalAvatar,SakuraRankMedal,animalAt} from '../workspace/sakura-animals';
import {sakuraHistory} from '../../lib/student-sakura-progress';
import {summarizeSubjects,workDeadlineState,deadlineLabel,type PortalWork} from '../../lib/student-portal-overview';

const productionStaff = process.env.NEXT_PUBLIC_STAFF_GRADE_LOOKUP_ENABLED === 'true';
const demoEnabled = process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE === 'preview' && process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';
const staffEnabled = productionStaff || demoEnabled;
type Term = {id: string; label: string};
type Work = PortalWork;
type Standings = {room: number | null; overall: number | null};
type HallBoard = {rank:number|null;podium:{rank:number;percent:number;own:boolean}[];reason?:'empty'|'scope'|'limit'|'room'};
type Hall = {room:HallBoard;overall:HallBoard};
type Result = {summary: {points: number; possible: number; champions: number}; works: Work[]; standings: Standings | null; hall?:Hall};

async function lookupGrades(code: string, termId?: string, ranks = false, staff?: User, initial = false, ranksOnly = false) {
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  if (staff) {
    const auth = firebaseServices().auth;
    if (auth.currentUser?.uid !== staff.uid) throw Error('invalid');
    headers.Authorization = 'Bearer ' + await staff.getIdToken();
  }
  const response = await fetch(staff ? '/api/student/staff-grades' : '/api/student/grades', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({studentNumber:code, termId, ranks, ...(staff&&initial?{initial:true}:{}), ...(staff&&ranksOnly?{ranksOnly:true}:{})}),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 403 || response.status === 400) throw Error('invalid');
  if (response.status === 429) throw Error('limited');
  if (!response.ok) throw Error('unavailable');
  const data = await response.json();
  if (staff && firebaseServices().auth.currentUser?.uid !== staff.uid) throw Error('invalid');
  return data;
}

function errorMessage(error: unknown, staff = false) {
  if (error instanceof Error && error.message === 'invalid') return staff ? 'ไม่มีสิทธิ์หรือไม่พบเลขประจำตัวนักเรียน' : 'ไม่พบเลขประจำตัวนักเรียนตัวอย่าง';
  if (error instanceof Error && error.message === 'limited') return 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
  if(error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError'))return 'โหลดข้อมูลนานเกินไป กรุณาลองอีกครั้ง';
  return 'โหลดข้อมูลไม่ได้ กรุณาลองอีกครั้ง';
}

export default function ScoreLookupPage({audience}:{audience:'student'|'staff'|'demo'}) {
  const staffMode=audience==='staff';
  const [staff,setStaff] = useState<User|null>(null);
  const [checking,setChecking] = useState(staffMode&&staffEnabled);
  useEffect(() => {
    if (!staffMode || !staffEnabled) return;
    try {
      return onIdTokenChanged(firebaseServices().auth,user=>{setStaff(user);setChecking(false)},()=>{setStaff(null);setChecking(false)});
    } catch {setStaff(null);setChecking(false);}
  },[staffMode]);
  if (audience==='student'&&process.env.NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED==='true')return <SchoolGoogleLookup/>;
  if (!staffMode) return audience==='demo'&&demoEnabled ? <ScoreLookup/> :
    <main className="student-preview student-portal hybrid-student student-landing" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · โรงเรียนสามพรานวิทยา</p></header>{process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED==='true'&&<ViewingWindowNotice/>}<section><h2>ตรวจคะแนนและการส่งงาน</h2><p>การดูคะแนนรายบุคคลยังไม่เปิดให้บริการ กรุณาติดต่อคุณครู</p><Link className="student-landing-link" href="/student-preview">ตัวอย่างหน้าคะแนน</Link></section><TeacherContact/><Link className="student-landing-back" href="/">กลับหน้าหลัก</Link></main>;
  if (!staffEnabled) return <main className="student-preview"><section><h1>ตรวจสอบคะแนนนักเรียน — เจ้าหน้าที่</h1><p>ยังไม่เปิดบริการสำหรับเจ้าหน้าที่</p><Link href="/workspace">กลับพื้นที่ทำงาน</Link></section></main>;
  return checking ? <main className="student-preview"><LoadingPreview label="กำลังตรวจสอบบัญชีผู้ดูแล…"/></main> : staff
    ? <ScoreLookup key={staff.uid} staff={staff}/>
    : <main className="student-preview"><section><h1>ตรวจสอบคะแนนนักเรียน — เจ้าหน้าที่</h1><Link href="/login/teacher">เข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่เดิม</Link><p>หลังเข้าสู่ระบบ ให้กลับมาที่หน้านี้</p><Link href="/student">หน้าสำหรับนักเรียน</Link></section><TeacherContact/></main>;
}

function SchoolGoogleLookup(){
 const [user,setUser]=useState<User|null>(null),[checking,setChecking]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{try{return onIdTokenChanged(studentAuth(),u=>{setUser(u);setChecking(false)},()=>{setUser(null);setChecking(false);setMessage('ตรวจสอบบัญชีไม่ได้ กรุณาลองอีกครั้ง')})}catch{setChecking(false);setMessage('ระบบเข้าสู่ระบบยังไม่พร้อม')}},[]);
 async function login(){if(busy)return;setBusy(true);setMessage('');try{
  const provider=new GoogleAuthProvider();provider.setCustomParameters({hd:'spw.ac.th',prompt:'select_account'});
  const auth=studentAuth();const credential=await signInWithPopup(auth,provider,browserPopupRedirectResolver);
  if(!credential.user.emailVerified||!/^\d{5}@spw\.ac\.th$/i.test(credential.user.email??'')){await signOut(auth);setMessage('กรุณาเลือกบัญชีนักเรียน บัญชีเลขประจำตัวนักเรียน 5 หลัก @spw.ac.th')}
 }catch(e){const code=(e as {code?:string}).code;setMessage(code==='auth/operation-not-allowed'?'ระบบ Google Sign-In ยังไม่เปิดใน Firebase กรุณาแจ้งคุณครู':code==='auth/unauthorized-domain'?'เว็บไซต์นี้ยังไม่ได้รับอนุญาตใน Firebase กรุณาแจ้งคุณครู':code==='auth/popup-blocked'?'อนุญาตหน้าต่างเข้าสู่ระบบ Google หรือเปิดเว็บในเบราว์เซอร์โดยตรง':'เข้าสู่ระบบ Google ไม่สำเร็จ กรุณาลองอีกครั้ง')}finally{setBusy(false)}}
 async function logout(){setMessage('');try{await signOut(studentAuth())}catch{setMessage('ออกจากระบบไม่ได้ กรุณาปิดหน้านี้')}}
 const eligible=user?.emailVerified===true&&/^\d{5}@spw\.ac\.th$/i.test(user.email??'');
 return <main className="student-preview student-portal hybrid-student" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · โรงเรียนสามพรานวิทยา</p></header><ViewingWindowNotice/>
 {checking?<LoadingPreview label="กำลังตรวจสอบบัญชี…"/>:eligible&&user?<><section><h2>บัญชีนักเรียน</h2><p>{user.email}</p><button type="button" onClick={()=>void logout()}>ออกจากระบบ</button></section><SchoolGoogleResults key={user.uid} user={user}/></>:<section><h2>เข้าสู่ระบบนักเรียน</h2><p>ใช้บัญชี Gmail ของโรงเรียน บัญชีเลขประจำตัวนักเรียน 5 หลัก @spw.ac.th ไม่ต้องสร้างบัญชีใหม่</p><button type="button" disabled={busy} onClick={()=>void login()}>{busy?'กำลังเข้าสู่ระบบ…':'เข้าสู่ระบบด้วย Google'}</button>{user&&<button type="button" onClick={()=>void logout()}>ออกจากบัญชีที่ไม่ใช่บัญชีนักเรียน</button>}</section>}
 {message&&<p role="alert">{message}</p>}<TeacherContact/><Link href="/">กลับหน้าหลัก</Link></main>
}
async function schoolGoogleRequest(user:User,body:object,signal:AbortSignal){
 const auth=studentAuth();
 if(auth.currentUser?.uid!==user.uid)throw Error('identity');
 const bearer=await user.getIdToken();if(signal.aborted||auth.currentUser?.uid!==user.uid)throw Error('identity');
 const response=await fetch('/api/student/school-google',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal});
 if(response.status===403)throw Error('denied');if(!response.ok)throw Error('unavailable');
 const result=await response.json();if(signal.aborted||auth.currentUser?.uid!==user.uid||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=Date.now())throw Error('denied');
 return result;
}
function SchoolGoogleResults({user}:{user:User}){
 const [terms,setTerms]=useState<Term[]>([]),[term,setTerm]=useState(''),[result,setResult]=useState<Result|null>(null),[expires,setExpires]=useState(0),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0),[filter,setFilter]=useState<'all'|'graded'|'pending'|'missing'>('all');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 const clear=(text:string)=>{active.current?.abort();setTerms([]);setTerm('');setResult(null);setExpires(0);setMessage(text)};
 useEffect(()=>{
  const controller=new AbortController();active.current=controller;setMessage('กำลังโหลดคะแนน…');
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
  schoolGoogleRequest(user,{},signal).then(data=>{if(controller.signal.aborted)return;setTerms(data.terms);setTerm(data.selectedTerm);setResult(data.initialResult);setExpires(data.expiresAt);setMessage(data.terms.length?'':'ยังไม่มีภาคเรียน')}).catch(e=>{if(!controller.signal.aborted)clear(e instanceof Error&&e.message==='denied'?'ไม่พบสิทธิ์ดูคะแนน กรุณาตรวจสอบบัญชีโรงเรียนและเลขประจำตัวกับคุณครู':'โหลดคะแนนไม่ได้ กรุณาลองอีกครั้ง')});
  return()=>controller.abort()
 },[user.uid,refresh]);
 useEffect(()=>{
  if(!expires)return;
  let timer:number;const controller=new AbortController();let busy=false;
  const check=async()=>{if(busy||controller.signal.aborted)return;busy=true;try{const data=await schoolGoogleRequest(user,{termId:term,statusOnly:true},AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));if(!controller.signal.aborted)setExpires(data.expiresAt)}catch{if(!controller.signal.aborted)clear('หมดช่วงเวลาดูคะแนนหรือไม่สามารถตรวจสอบสิทธิ์ได้')}finally{busy=false}};
  const tick=()=>{const remaining=expires-Date.now();if(remaining<=0)clear('หมดช่วงเวลาดูคะแนนแล้ว');else timer=window.setTimeout(tick,Math.min(remaining,60000))};
  const hide=()=>{if(document.visibilityState==='hidden')clear('ปิดคะแนนเพื่อความเป็นส่วนตัว กดโหลดคะแนนอีกครั้ง')};const pagehide=()=>clear('ปิดหน้าคะแนนแล้ว');
  tick();const poll=window.setInterval(check,15000);document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',pagehide);
  return()=>{controller.abort();window.clearTimeout(timer);window.clearInterval(poll);document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',pagehide)}
 },[user.uid,term,expires]);
 async function change(next:string){active.current?.abort();const controller=new AbortController();active.current=controller;setTerm(next);setFilter('all');setResult(null);setMessage('กำลังโหลดคะแนน…');try{const data=await schoolGoogleRequest(user,{termId:next},AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]));if(!controller.signal.aborted){setResult(data);setExpires(data.expiresAt);setMessage('')}}catch{if(!controller.signal.aborted)clear('โหลดคะแนนไม่ได้ กรุณาลองอีกครั้ง')}}
 return <>{terms.length>0&&expires>Date.now()&&<section><label>ภาคเรียน<select value={term} onChange={e=>void change(e.target.value)}>{terms.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label></section>}{result&&expires>Date.now()&&<><section><h2>คะแนนสะสม</h2><strong>{result.summary.points} / {result.summary.possible}</strong></section><SubjectOverview works={result.works}/><section><h2>งานและคะแนนสอบที่เผยแพร่</h2><label>สถานะงาน<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">ทั้งหมด</option><option value="graded">ตรวจแล้ว</option><option value="pending">รอตรวจ</option><option value="missing">ยังไม่ส่ง</option></select></label>{(filter==='all'||filter==='missing')&&<WorkGroup label="ยังไม่ส่ง" works={result.works.filter(w=>!w.submitted)}/>}{(filter==='all'||filter==='pending')&&<WorkGroup label="ส่งแล้วรอตรวจ" works={result.works.filter(w=>w.submitted&&w.score===null)}/>}{(filter==='all'||filter==='graded')&&<WorkGroup label="ตรวจแล้ว" works={result.works.filter(w=>w.submitted&&w.score!==null)}/>}</section></>}{message&&<section><p role="status">{message}</p>{!message.startsWith('กำลัง')&&<button type="button" onClick={()=>setRefresh(x=>x+1)}>โหลดคะแนนอีกครั้ง</button>}</section>}</>
}

function ScoreLookup({staff}: {staff?:User}) {
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [theme,setTheme]=useState('sakura');
  const [workFilter,setWorkFilter]=useState<'all'|'graded'|'pending'|'missing'>('all');
  useEffect(()=>{try{const saved=localStorage.getItem('gradeflow-student-hybrid-theme');if(saved&&['sakura','mint','night'].includes(saved))setTheme(saved)}catch{}},[]);
  function changeTheme(next:string){setTheme(next);try{localStorage.setItem('gradeflow-student-hybrid-theme',next)}catch{}}

  function close() {
    setCode('');
    setWorkFilter('all');
    setTerms([]);
    setTerm('');
    setResult(null);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await lookupGrades(input,undefined,false,staff,!!staff,false);
      const published: Term[] = response.terms;
      const firstTerm = staff ? response.selectedTerm : published[0]?.id ?? '';
      const initial: Result | null = staff ? response.initialResult : firstTerm ? await lookupGrades(input, firstTerm,false,staff,false,false) : null;
      setWorkFilter('all');
      setTerms(published);
      setTerm(firstTerm);
      setResult(initial);
      setCode(input);
      setInput('');
    } catch (failure) {
      setError(errorMessage(failure,!!staff));
    } finally {
      setBusy(false);
    }
  }

  async function load(nextTerm: string, ranks = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const rankUpdate = !!staff && ranks && nextTerm===term && !!result;
      const data = await lookupGrades(code,nextTerm,ranks,staff,false,rankUpdate);
      if(rankUpdate) setResult(current=>current?{...current,standings:data.standings,hall:data.hall}:current);
      else setResult(data);
      if(nextTerm!==term)setWorkFilter('all');
      setTerm(nextTerm);
    } catch (failure) {
      if (failure instanceof Error && failure.message === 'invalid') close();
      setError(errorMessage(failure,!!staff));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="student-preview student-portal hybrid-student" data-theme={theme}>
      <header><h1>{staff?'ตรวจสอบคะแนนนักเรียน':'คะแนนของฉัน'}</h1><p>{staff?(productionStaff?'ข้อมูลระบบตรวจงาน — ผู้ดูแลเท่านั้น':'ทดลองอ่านข้อมูลจาก Firebase Staging — ผู้ดูแลเท่านั้น'):'หน้าทดลอง — ข้อมูลสมมติเท่านั้น'}</p><label className="hybrid-theme">ธีม<select aria-label="เลือกธีม" value={theme} onChange={e=>changeTheme(e.target.value)}><option value="sakura">Sakura Light</option><option value="mint">Matcha Calm</option><option value="night">Sakura Night</option></select></label></header>
      {!staff&&process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED==='true'&&<ViewingWindowNotice/>}
      {!(staff ? staffEnabled : demoEnabled) ? (
        <section><h2>ยังไม่เปิดให้บริการ</h2><Link href="/student-preview">ตัวอย่างหน้าคะแนน</Link></section>
      ) : !code ? (
        <section>
          <form className="student-portal-form" onSubmit={submit}>
            <label>เลขประจำตัวนักเรียน
              <input type="text" name="studentNumber" inputMode="numeric" pattern="[0-9]{1,32}"
                autoComplete="off" required maxLength={32} disabled={busy} value={input}
                onChange={event => setInput(event.target.value)} />
            </label>
            {!staff && <details className="hybrid-demo-options"><summary>เลขทดลอง (ข้อมูลสมมติ)</summary><div className="hybrid-demo-grid">{[{id:'00001',label:'ส่ง 75% / มีคะแนน 0'},{id:'00003',label:'ส่งครบ 100%'},{id:'00004',label:'ยังไม่มีงาน'}].map(item=><button type="button" key={item.id} disabled={busy} onClick={()=>setInput(item.id)}><strong>{item.id}</strong><small>{item.label}</small></button>)}</div></details>}
            <button type="submit" disabled={busy}>{busy ? 'กำลังโหลด…' : 'ดูคะแนน'}</button>
          </form>
          {busy&&<LoadingPreview label="กำลังโหลดคะแนนและรายวิชา…"/>}
        </section>
      ) : (
        <>
          <section>
            {terms.length ? <label>ภาคเรียน
              <select value={term} disabled={busy} onChange={event => void load(event.target.value)}>
                {terms.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label> : <p>ยังไม่มีข้อมูลภาคเรียน</p>}
            <button className="score-close" type="button" disabled={busy} onClick={close}>ปิดหน้าคะแนน</button>
          </section>
          {result && <>
            <SakuraGrowth submitted={result.works.filter(w=>w.submitted).length} total={result.works.length}>
              <SubmissionHistory works={result.works}/>
            </SakuraGrowth>
            <section aria-label="สรุปคะแนน" id="scores" className="hybrid-metric">
              <h2>คะแนนสะสม</h2>
              <div className="student-metrics"><div><small>คะแนนสะสม</small><strong>{result.summary.points} / {result.summary.possible}</strong></div><div><small>Sakura Champion</small><strong>🌸 {result.summary.champions}</strong><small>เหรียญ</small></div></div>
            </section>
            <SubjectOverview works={result.works}/>
            <section aria-label="อันดับของฉัน" className="hybrid-metric student-hall">
              <h2>🏆 Sakura Champions</h2>
              <p>Hall of Fame · อันดับตามสัดส่วนการส่งงาน ไม่ใช้คะแนนสอบ</p>
              {staff && <small>ใช้รายวิชา รายชื่อนักเรียน และงานที่เปิดใช้งานในภาคเรียนเดียวกับระบบครู ไม่แสดงชื่อเพื่อน</small>}
              {result.hall ? <>
                <HallPodium title="อันดับในห้อง" board={result.hall.room}/>
                <HallPodium title="อันดับรวม" board={result.hall.overall}/>
                <button type="button" disabled={busy} onClick={()=>void load(term,true)}>{busy?'กำลังคำนวณ…':'รีเฟรชอันดับ'}</button>
              </> : result.standings ? <>
                <HallPodium title="อันดับในห้อง" board={{rank:result.standings.room,podium:[]}}/>
                <HallPodium title="อันดับรวม" board={{rank:result.standings.overall,podium:[]}}/>
                <button type="button" disabled={busy} onClick={()=>void load(term,true)}>{busy?'กำลังคำนวณ…':'รีเฟรชอันดับ'}</button>
              </> : <button type="button" disabled={busy} onClick={() => void load(term, true)}>{busy ? 'กำลังคำนวณ…' : 'ดู Sakura Champions'}</button>}
            </section>
            <section id="work-list" aria-labelledby="work-list-title"><div className="hybrid-work-heading"><h2 id="work-list-title">งานของฉัน</h2><button type="button" className="hybrid-all" aria-pressed={workFilter==='all'} onClick={()=>setWorkFilter('all')}>ทั้งหมด</button></div>
              <div className="hybrid-work-summary" role="group" aria-label="กรองสถานะงาน">{([{label:"ตรวจแล้ว",count:result.works.filter(w=>w.submitted&&w.score!==null).length,tone:"graded"},{label:"รอตรวจ",count:result.works.filter(w=>w.submitted&&w.score===null).length,tone:"pending"},{label:"ยังไม่ส่ง",count:result.works.filter(w=>!w.submitted).length,tone:"missing"}] as const).map(item=><button type="button" key={item.tone} data-state={item.tone} aria-pressed={workFilter===item.tone} onClick={()=>setWorkFilter(item.tone)}><strong>{item.count}</strong><span>{item.label}</span></button>)}</div>
              {(workFilter==='all'||workFilter==='missing')&&<WorkGroup label="ยังไม่ส่ง" works={result.works.filter(w=>!w.submitted)}/>}
              {(workFilter==='all'||workFilter==='pending')&&<WorkGroup label="ส่งแล้วรอตรวจ" works={result.works.filter(w=>w.submitted&&w.score===null)}/>}
              {(workFilter==='all'||workFilter==='graded')&&<WorkGroup label="ตรวจแล้ว" works={result.works.filter(w=>w.submitted&&w.score!==null)}/>}
            </section>
          </>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <TeacherContact/>
      {result&&<nav className="student-nav hybrid-student-nav" aria-label="ทางลัดหน้าคะแนน"><a href="#progress">ความคืบหน้า</a><a href="#scores">คะแนน</a><a href="#work-list">งาน</a></nav>}
    </main>
  );
}

function WorkGroup({label, works}: {label: string; works: Work[]}) {
  return <div className="hybrid-work-group" role="group" aria-label={label}>
    <h3>{label} ({works.length})</h3>
    {works.length ? <ul className="student-score-work">{works.map(work => (
      <li key={work.id}>
        <div><strong>{work.title}</strong><br /><small>{work.subject}</small>{deadlineLabel(work.deadline)&&<small className="student-due">กำหนดส่ง {deadlineLabel(work.deadline)}</small>}{deadlineLabel(work.revisionDeadline)&&<small className="student-due">ส่งแก้ไขได้ถึง {deadlineLabel(work.revisionDeadline)}</small>}{workDeadlineState(work,Date.now())&&<small className="student-due-alert">{workDeadlineState(work,Date.now())==='soon'?'ใกล้ครบกำหนด':workDeadlineState(work,Date.now())==='revision'?'อยู่ในช่วงส่งแก้ไข':'เลยกำหนดส่ง'}</small>}</div>
        {work.score !== null ? <span>{work.score} / {work.maxScore}</span> :
          work.attendance && <span>{work.attendance === 'leave' ? 'ลา' : 'ขาด'}</span>}
      </li>
    ))}</ul> : <p>ไม่มีรายการ</p>}
  </div>;
}

function HallPodium({title,board}:{title:string;board:HallBoard}) {
  const message=board.reason==='scope'?'รายวิชาเกินขอบเขตการคำนวณ (20 รายวิชา)':board.reason==='limit'?'ข้อมูลเกินขอบเขตการอ่านที่กำหนด':board.reason==='room'?'ยังระบุห้องเรียนปัจจุบันไม่ได้':'ยังไม่มีงานที่ใช้จัดอันดับ';
  return <div className="student-hall-board">
    <h3>{title} <strong>{board.rank??'—'}</strong></h3>
    {board.rank===null?<p>{message}</p>:board.podium.length>0&&<div className="student-hall-podium" aria-label={title+' สามตำแหน่งแรก'}>
      {board.podium.map((entry,index)=><div key={index} className={'student-hall-step step-'+index+(entry.own?' is-own':'')}>
        <div className="student-hall-animal"><SakuraAnimalAvatar animal={animalAt(index)}/></div>
        <div className="student-hall-medal"><SakuraRankMedal rank={entry.rank}/></div>
        <strong>{entry.own?'นักเรียนที่ตรวจสอบ':'อันดับ '+entry.rank}</strong>
        <small>{entry.percent.toFixed(1)}%</small>
      </div>)}
    </div>}
  </div>;
}

function LoadingPreview({label}:{label:string}) {
 return <div className="student-loading-preview" role="status"><p>{label}</p><div aria-hidden="true"><i/><i/><i/></div></div>;
}
function SubjectOverview({works}:{works:Work[]}){
 const subjects=summarizeSubjects(works);
 const now=Date.now();
 const due=works.filter(w=>workDeadlineState(w,now)==='soon').length;
 const overdue=works.filter(w=>workDeadlineState(w,now)==='overdue').length;
 const revision=works.filter(w=>workDeadlineState(w,now)==='revision').length;
 return <section className="hybrid-metric student-subject-overview" aria-label="คะแนนแยกรายวิชา">
   <h2>คะแนนแยกรายวิชา</h2>
   {!subjects.length?<p>ยังไม่มีรายวิชาที่มีงาน</p>:subjects.map(s=><div className="student-subject-row" key={s.id}><div><strong>{s.label}</strong><small>ส่งแล้ว {s.submitted}/{s.total} งาน · ตรวจแล้ว {s.graded}</small><progress max={s.total} value={s.submitted} aria-label={'ความคืบหน้า '+s.label}/></div><strong>{s.points} / {s.possible}</strong></div>)}
   {(due>0||overdue>0||revision>0)&&<p className="student-due-alert">ใกล้ครบกำหนด {due} · เลยกำหนด {overdue} · ช่วงส่งแก้ไข {revision} งาน</p>}
 </section>;
}

function SubmissionHistory({works}:{works:Work[]}) {
  const {weekly,streak,recentGraded} = sakuraHistory(works,Date.now());
  return <div>
    <h3>บันทึกการส่งงาน</h3>
    {weekly === null ? <p>ข้อมูลวันที่บันทึกการส่งงานยังไม่ครบ</p> : <>
      <p>บันทึกว่าส่งแล้วสัปดาห์นี้ {weekly} งาน</p>
      <p>บันทึกการส่งงานต่อเนื่อง {streak} วัน</p>
    </>}
    {recentGraded.length > 0 && <>
      <h4>เพิ่งบันทึกคะแนน</h4>
      <ul>{recentGraded.map(work => <li key={work.id}>
        {work.title} · {work.subject} · {work.score} / {work.maxScore} · {deadlineLabel(work.recordedAt)}
      </li>)}</ul>
    </>}
  </div>;
}
