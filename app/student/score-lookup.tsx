'use client';

import {useEffect, useState, useRef, type FormEvent} from 'react';
import {onIdTokenChanged,GoogleAuthProvider,signInWithPopup,browserPopupRedirectResolver,signOut,type User} from 'firebase/auth';
import {firebaseServices,studentAuth} from '../../lib/firebase';
import {doc,onSnapshot} from 'firebase/firestore';
import Link from 'next/link';
import ViewingWindowNotice from './viewing-window-notice';
import PersonalLinkPanel from './personal-link-panel';
import '../student-preview/student-preview.css';
import './student.css';
import StudentCriteria from './student-criteria';
import '../components/evolution.css';
import {EvolutionThemePicker,EvolutionMascot,useEvolutionTheme,EvolutionRoadmap} from '../components/evolution-ui';
import AvatarStudio from '../components/avatar-studio';
import StudentWorldDemo from '../components/student-world-demo';
import {SakuraGrowth} from '../components/sakura-growth';
import {TeacherContact} from '../components/sakura-contact';
import {SakuraAnimalAvatar,SakuraRankMedal,animalAt} from '../workspace/sakura-animals';
import {sakuraHistory} from '../../lib/student-sakura-progress';
import {summarizeSubjects,workDeadlineState,deadlineLabel,type PortalWork} from '../../lib/student-portal-overview';

const productionStaff = process.env.NEXT_PUBLIC_STAFF_GRADE_LOOKUP_ENABLED === 'true';
const demoEnabled = process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE === 'preview' && process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true';
const staffEnabled = productionStaff || demoEnabled;
const personalLinksEnabled=process.env.NEXT_PUBLIC_STUDENT_PERSONAL_LINK_ENABLED==='true';
type Term = {id: string; label: string};
type Work = PortalWork;
type Standings = {room: number | null; overall: number | null};
type HallBoard = {rank:number|null;podium:{rank:number;percent:number;own:boolean}[];reason?:'empty'|'scope'|'limit'|'room'};
type Hall = {room:HallBoard;overall:HallBoard};
type Result = {summary: {points: number; possible: number; champions: number}; works: Work[]; standings: Standings | null; hall?:Hall};

async function lookupGrades(code: string, termId?: string, ranks = false, staff?: User, initial = false, ranksOnly = false, privateScore = false) {
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  if (staff) {
    const auth = firebaseServices().auth;
    if (auth.currentUser?.uid !== staff.uid) throw Error('invalid');
    headers.Authorization = 'Bearer ' + await staff.getIdToken();
  }
  const response = await fetch(staff ? '/api/student/staff-grades' : privateScore ? '/api/student/grade-code' : '/api/student/grades', {
    method: 'POST',
    headers,
    cache: 'no-store',
    body: JSON.stringify({...(privateScore ? {code} : {studentNumber: code}), termId, ranks, ...(staff&&initial?{initial:true}:{}), ...(staff&&ranksOnly?{ranksOnly:true}:{})}),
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

export default function ScoreLookupPage({audience}:{audience:'student'|'staff'|'demo'|'verified'|'link'|'admin-preview'}) {
  const staffMode=audience==='staff'||audience==='admin-preview';
  const [staff,setStaff] = useState<User|null>(null);
  const [checking,setChecking] = useState(staffMode&&staffEnabled);
  useEffect(() => {
    if (!staffMode || !staffEnabled) return;
    try {
      return onIdTokenChanged(firebaseServices().auth,user=>{setStaff(user);setChecking(false)},()=>{setStaff(null);setChecking(false)});
    } catch {setStaff(null);setChecking(false);}
  },[staffMode]);
  if(audience==='student'&&process.env.NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED==='true')return <SchoolGoogleLookup/>;
  if (!staffMode) return personalLinksEnabled && audience==='link' ? <PersonalLinkLookup/> : demoEnabled && audience==='verified' ? <VerifiedScoreLookup/> : demoEnabled ? <ScoreLookup/> :
    <main className="student-preview student-portal hybrid-student student-landing" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · โรงเรียนสามพรานวิทยา</p></header>{process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED==='true'&&<ViewingWindowNotice/>}<section><h2>ตรวจคะแนนและการส่งงาน</h2><p>{personalLinksEnabled?'เปิดลิงก์คะแนนส่วนตัวที่คุณครูส่งให้ ไม่ต้องล็อกอินหรือกรอกรหัสผ่าน':'การดูคะแนนรายบุคคลยังไม่เปิดให้บริการ กรุณาติดต่อคุณครู'}</p><Link className="student-landing-link" href="/student-preview">ตัวอย่างหน้าคะแนน</Link></section><TeacherContact/><Link className="student-landing-back" href="/">กลับหน้าหลัก</Link></main>;
  if (!staffEnabled) return <main className="student-preview"><section><h1>ตรวจสอบคะแนนนักเรียน — เจ้าหน้าที่</h1><p>ยังไม่เปิดบริการสำหรับเจ้าหน้าที่</p><Link href="/workspace">กลับพื้นที่ทำงาน</Link></section></main>;
  return checking ? <main className="student-preview"><LoadingPreview label="กำลังตรวจสอบบัญชีผู้ดูแล…"/></main> : staff
    ? audience==='admin-preview'?<AdminStudentPreview key={staff.uid} staff={staff}/>:<ScoreLookup key={staff.uid} staff={staff}/>
    : <main className="student-preview"><section><h1>ตรวจสอบคะแนนนักเรียน — เจ้าหน้าที่</h1><Link href="/login/teacher">เข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่เดิม</Link><p>หลังเข้าสู่ระบบ ให้กลับมาที่หน้านี้</p><Link href="/student">หน้าสำหรับนักเรียน</Link></section><TeacherContact/></main>;
}

function AdminStudentPreview({staff}:{staff:User}){
 const [allowed,setAllowed]=useState<boolean|null>(null),[input,setInput]=useState(''),[selected,setSelected]=useState('');
 useEffect(()=>{try{return onSnapshot(doc(firebaseServices().db,'profiles',staff.uid),{includeMetadataChanges:true},snap=>{const p=snap.data();const ok=!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites&&p?.active===true&&['admin','super_admin'].includes(p.role);setAllowed(ok);if(!ok)setSelected('')},()=>{setAllowed(false);setSelected('')})}catch{setAllowed(false);setSelected('')}},[staff.uid]);
 function submit(e:FormEvent){e.preventDefault();if(allowed&&/^[0-9]{5}$/.test(input.trim()))setSelected(input.trim())}
 return <main className="student-preview student-portal hybrid-student" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · โรงเรียนสามพรานวิทยา</p></header><section aria-label="โหมดทดลองของผู้ดูแล"><strong>โหมดทดลองมุมมองนักเรียน · ผู้ดูแลเท่านั้น</strong><p>อ่านข้อมูลจริงแบบเดียวกับนักเรียน ภายในเวลาเผยแพร่คะแนน ไม่ได้เข้าสู่บัญชี Gmail ของนักเรียนหรือแก้ไขข้อมูล</p><Link href="/workspace">กลับพื้นที่ทำงาน</Link></section>{allowed===null?<LoadingPreview label="กำลังตรวจสอบสิทธิ์ผู้ดูแล…"/>:!allowed?<section><p role="alert">เฉพาะผู้ดูแลระบบที่ได้รับอนุญาต</p><Link href="/login/teacher">เข้าสู่ระบบผู้ดูแล</Link></section>:<><ViewingWindowNotice/><section><form className="student-portal-form" onSubmit={submit}><label>เลขประจำตัวนักเรียน 5 หลัก<input inputMode="numeric" pattern="[0-9]{5}" maxLength={5} required value={input} onChange={e=>{setInput(e.target.value);setSelected('')}}/></label><button type="submit">ทดลองมุมมองนักเรียน</button></form>{selected&&<><p>กำลังทดลองเลขประจำตัว {selected}</p><button type="button" onClick={()=>{setSelected('');setInput('')}}>ปิดมุมมองนักเรียน</button></>}</section>{selected&&<SchoolGoogleResults key={staff.uid+'-'+selected} user={staff} previewNumber={selected}/>}</>}<TeacherContact/></main>
}

function SchoolGoogleLookup(){
 const {theme,chooseTheme,motion,chooseMotion}=useEvolutionTheme('gradeflow-student-hybrid-theme');
 const [user,setUser]=useState<User|null>(null),[checking,setChecking]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{try{return onIdTokenChanged(studentAuth(),u=>{setUser(u);setChecking(false)},()=>{setUser(null);setChecking(false);setMessage('ตรวจสอบบัญชีไม่ได้ กรุณาลองอีกครั้ง')})}catch{setChecking(false);setMessage('ระบบเข้าสู่ระบบยังไม่พร้อม')}},[]);
 async function login(){if(busy)return;setBusy(true);setMessage('');try{
  const provider=new GoogleAuthProvider();provider.setCustomParameters({hd:'spw.ac.th',prompt:'select_account'});
  const auth=studentAuth();const credential=await signInWithPopup(auth,provider,browserPopupRedirectResolver);
  if(!credential.user.emailVerified||!/^(?:\d{3})?\d{5}@spw\.ac\.th$/i.test(credential.user.email??'')){await signOut(auth);setMessage('กรุณาเลือกบัญชีนักเรียน บัญชีตัวเลข@spw.ac.th')}
 }catch(e){const code=(e as {code?:string}).code;setMessage(code==='auth/operation-not-allowed'?'ระบบ Google Sign-In ยังไม่เปิดใน Firebase กรุณาแจ้งคุณครู':code==='auth/unauthorized-domain'?'เว็บไซต์นี้ยังไม่ได้รับอนุญาตใน Firebase กรุณาแจ้งคุณครู':code==='auth/popup-blocked'?'อนุญาตหน้าต่างเข้าสู่ระบบ Google หรือเปิดเว็บในเบราว์เซอร์โดยตรง':'เข้าสู่ระบบ Google ไม่สำเร็จ กรุณาลองอีกครั้ง')}finally{setBusy(false)}}
 async function logout(){setMessage('');try{await signOut(studentAuth())}catch{setMessage('ออกจากระบบไม่ได้ กรุณาปิดหน้านี้')}}
 const eligible=user?.emailVerified===true&&/^(?:\d{3})?\d{5}@spw\.ac\.th$/i.test(user.email??'');
 return <main className="student-preview student-portal hybrid-student" data-theme={theme}><header className="evolution-student-header"><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · โรงเรียนสามพรานวิทยา</p><EvolutionMascot theme={theme} motion={motion}/><details className="evolution-student-preferences"><summary>ธีมและการตกแต่ง</summary><EvolutionThemePicker theme={theme} onTheme={chooseTheme} motion={motion} onMotion={chooseMotion}/><AvatarStudio/><StudentWorldDemo/></details></header><ViewingWindowNotice/>
 {checking?<LoadingPreview label="กำลังตรวจสอบบัญชี…"/>:eligible&&user?<><section><h2>บัญชีนักเรียน</h2><p>{user.email}</p><button type="button" onClick={()=>void logout()}>ออกจากระบบ</button></section><SchoolGoogleResults key={user.uid} user={user}/></>:<section><h2>เข้าสู่ระบบนักเรียน</h2><p>ใช้บัญชี Gmail ของโรงเรียน บัญชีตัวเลข@spw.ac.th ไม่ต้องสร้างบัญชีใหม่</p><button type="button" disabled={busy} onClick={()=>void login()}>{busy?'กำลังเข้าสู่ระบบ…':'เข้าสู่ระบบด้วย Google'}</button>{user&&<button type="button" onClick={()=>void logout()}>ออกจากบัญชีที่ไม่ใช่บัญชีนักเรียน</button>}</section>}
 {message&&<p role="alert">{message}</p>}<TeacherContact/><section><details className="evolution-student-preferences"><summary>What’s New · แผนพัฒนา 2.0</summary><EvolutionRoadmap/></details></section><Link href="/">กลับหน้าหลัก</Link></main>
}
async function schoolGoogleRequest(user:User,body:object,signal:AbortSignal,previewNumber?:string){
 const auth=previewNumber!==undefined?firebaseServices().auth:studentAuth();
 if(auth.currentUser?.uid!==user.uid)throw Error('identity');
 const bearer=await user.getIdToken();if(signal.aborted||auth.currentUser?.uid!==user.uid)throw Error('identity');
 const response=await fetch(previewNumber!==undefined?'/api/student/admin-preview':'/api/student/school-google',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify(previewNumber!==undefined?{...body,studentNumber:previewNumber}:body),cache:'no-store',signal});
 if(response.status===403)throw Error('denied');if(!response.ok)throw Error('unavailable');
 const result=await response.json();if(signal.aborted||auth.currentUser?.uid!==user.uid||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=Date.now())throw Error('denied');
 return result;
}
function SchoolGoogleResults({user,previewNumber}:{user:User;previewNumber?:string}){
 const [terms,setTerms]=useState<Term[]>([]),[term,setTerm]=useState(''),[result,setResult]=useState<Result|null>(null),[expires,setExpires]=useState(0),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0),[filter,setFilter]=useState<'all'|'graded'|'pending'|'missing'>('all');
 const [tab,setTab]=useState<'scores'|'champions'|'criteria'>('scores');
 const active=useRef<AbortController|null>(null);
 const clear=(text:string)=>{active.current?.abort();setTerms([]);setTerm('');setResult(null);setExpires(0);setTab('scores');setMessage(text)};
 useEffect(()=>{
  const controller=new AbortController();active.current=controller;setMessage('กำลังโหลดคะแนน…');
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
  schoolGoogleRequest(user,{},signal,previewNumber).then(data=>{if(controller.signal.aborted)return;setTerms(data.terms);setTerm(data.selectedTerm);setResult(data.initialResult);setExpires(data.expiresAt);setMessage(data.terms.length?'':'ยังไม่มีภาคเรียน')}).catch(e=>{if(!controller.signal.aborted)clear(e instanceof Error&&e.message==='denied'?'ไม่พบสิทธิ์ดูคะแนน กรุณาตรวจสอบบัญชีโรงเรียนและเลขประจำตัวกับคุณครู':'โหลดคะแนนไม่ได้ กรุณาลองอีกครั้ง')});
  return()=>controller.abort()
 },[user.uid,previewNumber,refresh]);
 useEffect(()=>{
  if(!expires)return;
  let timer:number;const controller=new AbortController();let busy=false;
  const check=async()=>{if(busy||controller.signal.aborted)return;busy=true;try{const data=await schoolGoogleRequest(user,{statusOnly:true},AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),previewNumber);if(!controller.signal.aborted)setExpires(data.expiresAt)}catch{if(!controller.signal.aborted)clear('หมดช่วงเวลาดูคะแนนหรือไม่สามารถตรวจสอบสิทธิ์ได้')}finally{busy=false}};
  const tick=()=>{const remaining=expires-Date.now();if(remaining<=0)clear('หมดช่วงเวลาดูคะแนนแล้ว');else timer=window.setTimeout(tick,Math.min(remaining,60000))};
  const hide=()=>{if(document.visibilityState==='hidden')clear('ปิดคะแนนเพื่อความเป็นส่วนตัว กดโหลดคะแนนอีกครั้ง')};const pagehide=()=>clear('ปิดหน้าคะแนนแล้ว');
  tick();const poll=window.setInterval(check,15000);document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',pagehide);
  return()=>{controller.abort();window.clearTimeout(timer);window.clearInterval(poll);document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',pagehide)}
 },[user.uid,previewNumber,expires]);
 async function change(next:string){active.current?.abort();const controller=new AbortController();active.current=controller;setTerm(next);setFilter('all');setResult(null);setMessage('กำลังโหลดคะแนน…');try{const data=await schoolGoogleRequest(user,{termId:next},AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),previewNumber);if(!controller.signal.aborted){setResult(data);setExpires(data.expiresAt);setMessage('')}}catch{if(!controller.signal.aborted)clear('โหลดคะแนนไม่ได้ กรุณาลองอีกครั้ง')}}
 return <>{terms.length>0&&expires>Date.now()&&<section><label>ภาคเรียน<select value={term} onChange={e=>void change(e.target.value)}>{terms.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label></section>}{result&&expires>Date.now()&&<><div className="school-champion-switch" role="group" aria-label="เมนูนักเรียน"><button type="button" aria-pressed={tab==='scores'} onClick={()=>setTab('scores')}>คะแนนและงาน</button><button type="button" aria-pressed={tab==='champions'} onClick={()=>setTab('champions')}>🌸 Sakura Champions</button><button type="button" aria-pressed={tab==='criteria'} onClick={()=>setTab('criteria')}>เกณฑ์คะแนน</button></div><div hidden={tab!=='scores'}><SakuraGrowth submitted={result.works.filter(w=>w.submitted).length} total={result.works.length}><SubmissionHistory works={result.works}/></SakuraGrowth><section><h2>คะแนนสะสม</h2><strong>{result.summary.points} / {result.summary.possible}</strong></section><SubjectOverview works={result.works}/><section><h2>งานของฉัน</h2><label>สถานะงาน<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">ทั้งหมด</option><option value="graded">ตรวจแล้ว</option><option value="pending">รอตรวจ</option><option value="missing">ยังไม่ส่ง</option></select></label>{(filter==='all'||filter==='missing')&&<WorkGroup label="ยังไม่ส่ง" works={result.works.filter(w=>!w.submitted)}/>}{(filter==='all'||filter==='pending')&&<WorkGroup label="ส่งแล้วรอตรวจ" works={result.works.filter(w=>w.submitted&&w.score===null)}/>}{(filter==='all'||filter==='graded')&&<WorkGroup label="ตรวจแล้ว" works={result.works.filter(w=>w.submitted&&w.score!==null)}/>}</section></div>{tab==='criteria'&&<StudentCriteria key={term} works={result.works}/>}{tab==='champions'&&<SchoolChampions key={user.uid+'-'+term} user={user} term={term} result={result} previewNumber={previewNumber} onDenied={()=>clear('หมดสิทธิ์ดูคะแนน กรุณาเข้าสู่ระบบใหม่')}/>}</>}{message&&<section><p role="status">{message}</p>{!message.startsWith('กำลัง')&&<button type="button" onClick={()=>setRefresh(x=>x+1)}>โหลดคะแนนอีกครั้ง</button>}</section>}</>
}

function SchoolChampions({user,term,result,onDenied,previewNumber}:{user:User;term:string;result:Result;onDenied:()=>void;previewNumber?:string}){
 const [hall,setHall]=useState<Hall|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[replay,setReplay]=useState(0),[view,setView]=useState<'room'|'overall'>('room');
 const request=useRef<AbortController|null>(null),last=useRef(0),lock=useRef(false);
 useEffect(()=>()=>request.current?.abort(),[]);
 const total=result.works.length,submitted=result.works.filter(w=>w.submitted).length,graded=result.works.filter(w=>w.submitted&&w.score!==null).length;
 const medals=[{rank:1,label:'ก้าวแรก',detail:'ส่งงานอย่างน้อย 1 งาน',earned:submitted>0},{rank:2,label:'ซากุระผลิบาน',detail:'ส่งงานครบ 100%',earned:total>0&&submitted===total},{rank:3,label:'Sakura Champion',detail:'ได้รับคะแนนครบทุกงาน',earned:total>0&&graded===total}];
 async function load(){
  if(lock.current||Date.now()-last.current<60000)return;
  lock.current=true;last.current=Date.now();setBusy(true);setMessage('');
  const c=new AbortController();request.current=c;
  try{const data=await schoolGoogleRequest(user,{termId:term,ranksOnly:true},AbortSignal.any([c.signal,AbortSignal.timeout(30000)]),previewNumber);if(!c.signal.aborted){setHall(data.hall);setReplay(x=>x+1)}}catch(e){if(!c.signal.aborted){setHall(null);if(e instanceof Error&&e.message==='denied')onDenied();else setMessage('คำนวณอันดับไม่ได้ คะแนนเดิมยังดูได้ กรุณาลองอีกครั้งในอีก 1 นาที')}}finally{if(!c.signal.aborted){setBusy(false);lock.current=false}}
 }
 const board=hall?.[view],winner=board?.rank!==null&&board?.rank!==undefined&&board.rank<=3;
 return <section id="champions" className="hybrid-metric student-hall school-champions"><div className="school-champion-heading"><div><small>SAKURA CHAMPIONS 2.0</small><h2>🌸 Sakura Hall of Fame</h2></div><SakuraAnimalAvatar animal="cat"/></div><p>อันดับจากสัดส่วนการส่งงาน ไม่ใช้คะแนนสอบ และไม่แสดงชื่อหรือคะแนนของเพื่อน</p>
 <div className="school-champion-medals" aria-label="เหรียญความสำเร็จ">{medals.map(m=><div key={m.rank} className={m.earned?'earned':'locked'}><SakuraRankMedal rank={m.rank}/><strong>{m.label}</strong><small>{m.detail}</small><small>{m.earned?'ได้รับแล้ว':'ยังไม่ปลดล็อก'}</small></div>)}</div><p>เหรียญภาคเรียนนี้ {medals.filter(m=>m.earned).length} / {medals.length} · คำนวณจากงานที่เปิดใช้งานปัจจุบัน</p>
 {!hall?<button type="button" disabled={busy} onClick={()=>void load()}>{busy?'กำลังคำนวณอันดับ…':'เปิดดูอันดับของฉัน'}</button>:<><div className="school-champion-switch" role="group" aria-label="ประเภทอันดับ"><button type="button" aria-pressed={view==='room'} onClick={()=>{setView('room');setReplay(x=>x+1)}}>อันดับในห้อง</button><button type="button" aria-pressed={view==='overall'} onClick={()=>{setView('overall');setReplay(x=>x+1)}}>อันดับรวม</button></div><div key={view+'-'+replay} className="school-champion-stage">{winner&&<div className="school-champion-celebration"><span aria-hidden="true">👑</span><strong>ยินดีด้วย! อันดับ {board?.rank}</strong><div className="hybrid-celebrate" aria-hidden="true">{Array.from({length:10},(_,i)=><i key={i} style={{left:(5+i*9)+'%',animationDelay:i*.08+'s'}}/>)}</div></div>}{board&&<HallPodium title={view==='room'?'อันดับของฉันในห้อง':'อันดับของฉันรวม'} board={board}/>}</div><button type="button" onClick={()=>setReplay(x=>x+1)}>เล่นแอนิเมชันอีกครั้ง</button><p><small>อันดับคำนวณเมื่อกดเปิด ไม่ใช่อันดับสด หากข้อมูลมากเกินขอบเขต ระบบจะไม่แสดงอันดับที่ไม่ครบ</small></p></>}
 {message&&<p role="status">{message}</p>}</section>
}

function PersonalLinkLookup(){
 const [token,setToken]=useState(''),[terms,setTerms]=useState<Term[]>([]),[term,setTerm]=useState(''),[result,setResult]=useState<Result|null>(null),[message,setMessage]=useState('กำลังตรวจสอบลิงก์…'),[expiresAt,setExpiresAt]=useState(0);
 const captured=useRef(false);useEffect(()=>{if(captured.current)return;captured.current=true;const value=window.location.hash.slice(1);window.history.replaceState(null,'',window.location.pathname);if(/^[a-f0-9]{64}$/.test(value))setToken(value);else setMessage('กรุณาเปิดลิงก์ส่วนตัวที่ได้รับจากครู')},[]);
 useEffect(()=>{if(!token)return;const c=new AbortController();const run=async()=>{try{const r=await fetch('/api/student/personal-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token}),cache:'no-store',signal:c.signal});if(!r.ok)throw Error();const data=await r.json();if(c.signal.aborted)return;setTerms(data.terms);setTerm(data.terms[0]?.id??'');setExpiresAt(data.expiresAt);setMessage(data.terms.length?'':'ยังไม่มีภาคเรียน')}catch{if(!c.signal.aborted){setToken('');setMessage('ลิงก์ไม่สามารถใช้งานได้ หรือหมดช่วงเวลาเผยแพร่')}}};void run();return()=>c.abort()},[token]);
 useEffect(()=>{if(!token||!term)return;const c=new AbortController();let busy=false;setResult(null);const load=async()=>{if(busy||c.signal.aborted)return;busy=true;try{const r=await fetch('/api/student/personal-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,termId:term}),cache:'no-store',signal:c.signal});if(!r.ok)throw Error();const data=await r.json();if(!c.signal.aborted){setResult(data);setExpiresAt(data.expiresAt);setMessage('')}}catch{if(!c.signal.aborted){setResult(null);setToken('');setMessage('หมดสิทธิ์ดูคะแนน กรุณาติดต่อครู')}}finally{busy=false}};void load();return()=>c.abort()},[token,term]);
 useEffect(()=>{if(!token)return;const c=new AbortController();let busy=false;const check=async()=>{if(busy||c.signal.aborted)return;busy=true;try{const r=await fetch('/api/student/personal-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,statusOnly:true}),cache:'no-store',signal:c.signal});if(!r.ok)throw Error();const data=await r.json();if(!c.signal.aborted)setExpiresAt(data.expiresAt)}catch{if(!c.signal.aborted){setResult(null);setToken('');setTerms([]);setMessage('หมดสิทธิ์ดูคะแนน กรุณาติดต่อครู')}}finally{busy=false}};const timer=window.setInterval(check,15000);return()=>{c.abort();window.clearInterval(timer)}},[token]);
 useEffect(()=>{if(!token)return;const clear=()=>{setToken('');setResult(null);setTerms([]);setMessage('ปิดหน้าคะแนนแล้ว กรุณาเปิดลิงก์จากครูอีกครั้ง')};const hide=()=>{if(document.visibilityState==='hidden')clear()};let timer:number|undefined;const check=()=>{if(!expiresAt)return;const remaining=expiresAt-Date.now();if(remaining<=0)clear();else timer=window.setTimeout(check,Math.min(remaining,60_000))};check();document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',clear);return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',clear)}},[token,expiresAt]);
 return <main className="student-preview student-portal hybrid-student" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Sakura Student Portal · {demoEnabled?'ข้อมูลทดสอบ':'โรงเรียนสามพรานวิทยา'}</p></header>{token&&terms.length>0&&<section><label>ภาคเรียน<select value={term} onChange={e=>setTerm(e.target.value)}>{terms.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><button type="button" onClick={()=>{setToken('');setResult(null);setTerms([]);setMessage('ปิดหน้าคะแนนแล้ว')}}>ปิดหน้าคะแนน</button></section>}{token&&result&&<><SakuraGrowth submitted={result.works.filter(w=>w.submitted).length} total={result.works.length}/><section><h2>คะแนนสะสม</h2><strong>{result.summary.points} / {result.summary.possible}</strong></section><SubjectOverview works={result.works}/><section><h2>งานของฉัน</h2><WorkGroup label="ยังไม่ส่ง" works={result.works.filter(w=>!w.submitted)}/><WorkGroup label="ส่งแล้วรอตรวจ" works={result.works.filter(w=>w.submitted&&w.score===null)}/><WorkGroup label="ตรวจแล้ว" works={result.works.filter(w=>w.submitted&&w.score!==null)}/></section></>}{message&&<section><p role="status">{message}</p></section>}<TeacherContact/><Link href="/student">กลับหน้าหลัก</Link></main>
}

function VerifiedScoreLookup(){
 const [number,setNumber]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[data,setData]=useState<{expiresAt:number;terms:(Term&{summary:Result['summary'];works:Work[]})[]}|null>(null),[term,setTerm]=useState('');
 const [status,setStatus]=useState<'open'|'scheduled'|'closed'>('closed');
 const [filter,setFilter]=useState<'all'|'graded'|'pending'|'missing'>('all');
 useEffect(()=>{
  let current=true;const controller=new AbortController();
  const refresh=async()=>{try{const r=await fetch('/api/student/viewing-window',{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error();const s=await r.json();if(!current)return;setStatus(s.state==='open'?'open':s.state==='scheduled'?'scheduled':'closed');setData(old=>s.state==='open'&&typeof s.closesAt==='number'&&old&&Date.now()<Math.min(s.closesAt,old.expiresAt)?old:null)}catch{if(current){setStatus('closed');setData(null)}}};
  void refresh();const timer=window.setInterval(refresh,10000);return()=>{current=false;controller.abort();window.clearInterval(timer)}
 },[]);
 useEffect(()=>{if(!data)return;const close=()=>{setData(null);setTerm('');setMessage('หมดเวลาการดูคะแนน กรุณาตรวจสอบใหม่')};const timer=window.setTimeout(close,Math.max(0,data.expiresAt-Date.now()));const hidden=()=>{if(document.visibilityState==='hidden')close()};document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',close);return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',close)}},[data]);
 async function check(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy||status!=='open')return;const form=e.currentTarget;const password=String(new FormData(form).get('password')??'');form.reset();setBusy(true);setMessage('');setData(null);
  try{const r=await fetch('/api/student/verified-scores',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({studentNumber:number,password}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error();const result=await r.json();if(!Array.isArray(result.terms)||typeof result.expiresAt!=='number'||result.expiresAt<=Date.now()||document.visibilityState!=='visible')throw Error();setData(result);setTerm(result.terms[0]?.id??'');setFilter('all');setNumber('')}catch{setMessage('ตรวจสอบไม่ได้ กรุณาตรวจข้อมูลและช่วงเวลาเปิด หรือแจ้งผู้ดูแล')}finally{setBusy(false)}
 }
 const selected=data?.terms.find(t=>t.id===term);
 return <main className="student-preview student-portal hybrid-student" data-theme="sakura"><header><h1>🌸 คะแนนของฉัน</h1><p>Student Portal · ทดสอบ Firebase Staging เท่านั้น</p></header><ViewingWindowNotice/>
 {data&&status==='open'?<><section><label>ภาคเรียน<select value={term} onChange={e=>{setTerm(e.target.value);setFilter('all')}}>{data.terms.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><button type="button" onClick={()=>{setData(null);setTerm('')}}>ปิดหน้าคะแนน</button>{!selected&&<p>ยังไม่มีผลคะแนนที่เผยแพร่</p>}</section>{selected&&<><SakuraGrowth submitted={selected.works.filter(w=>w.submitted).length} total={selected.works.length}><SubmissionHistory works={selected.works}/></SakuraGrowth><section><h2>คะแนนสะสม</h2><strong>{selected.summary.points} / {selected.summary.possible}</strong></section><SubjectOverview works={selected.works}/><section><h2>งานของฉัน</h2><label>สถานะงาน<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">ทั้งหมด</option><option value="graded">ตรวจแล้ว</option><option value="pending">รอตรวจ</option><option value="missing">ยังไม่ส่ง</option></select></label>{(filter==='all'||filter==='missing')&&<WorkGroup label="ยังไม่ส่ง" works={selected.works.filter(w=>!w.submitted)}/>}{(filter==='all'||filter==='pending')&&<WorkGroup label="ส่งแล้วรอตรวจ" works={selected.works.filter(w=>w.submitted&&w.score===null)}/>}{(filter==='all'||filter==='graded')&&<WorkGroup label="ตรวจแล้ว" works={selected.works.filter(w=>w.submitted&&w.score!==null)}/>}</section></>}</>:<section><h2>ตรวจคะแนนแบบครั้งเดียว</h2><p>ใช้เลขนักเรียนและรหัสผ่านนักเรียนเดิม ไม่ต้องใช้บัญชีครู ไม่สร้างเซสชันล็อกอิน</p><form className="student-portal-form" onSubmit={check} autoComplete="off"><label>เลขประจำตัวนักเรียน<input required inputMode="numeric" pattern="[0-9]{1,32}" maxLength={32} value={number} onChange={e=>setNumber(e.target.value)} disabled={busy||status!=='open'}/></label><label>รหัสผ่านเดิม<input type="password" name="password" autoComplete="off" minLength={10} maxLength={128} required disabled={busy||status!=='open'}/></label><button disabled={busy||status!=='open'}>{busy?'กำลังตรวจสอบ…':'ดูคะแนน'}</button></form>{status!=='open'&&<p>ยังไม่อยู่ในช่วงเวลาเผยแพร่คะแนน</p>}</section>}{message&&<p role="alert">{message}</p>}<p><Link href="/student/demo">ทดลองเลขสมมติ</Link></p><TeacherContact/></main>
}

function ScoreLookup({staff, privateScore = false}: {staff?:User; privateScore?:boolean}) {
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [theme,setTheme]=useState('sakura');
  const [workFilter,setWorkFilter]=useState<'all'|'graded'|'pending'|'missing'>('all');
  useEffect(()=>{try{const saved=localStorage.getItem('gradeflow-student-hybrid-theme');if(saved&&['sakura','mint','night'].includes(saved))setTheme(saved)}catch{}},[]);
  function changeTheme(next:string){setTheme(next);try{localStorage.setItem('gradeflow-student-hybrid-theme',next)}catch{}}

  useEffect(() => {
    if (expiresAt === null) return;
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      if (expiresAt === null) return;
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        setCode('');
        setExpiresAt(null);
        setTerms([]);
        setTerm('');
        setResult(null);
        setError('หมดช่วงเวลาดูคะแนนแล้ว');
      } else timer = window.setTimeout(check, Math.min(remaining, 60_000));
    }
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [expiresAt]);

  function close() {
    setExpiresAt(null);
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
      const response = await lookupGrades(input,undefined,false,staff,!!staff,false,privateScore);
      const published: Term[] = response.terms;
      const firstTerm = staff ? response.selectedTerm : published[0]?.id ?? '';
      const initial: Result | null = staff ? response.initialResult : firstTerm ? await lookupGrades(input, firstTerm,false,staff,false,false,privateScore) : null;
      if (privateScore && (typeof response.expiresAt !== 'number' || response.expiresAt <= Date.now())) throw Error('invalid');
      setWorkFilter('all');
      setTerms(published);
      setTerm(firstTerm);
      setResult(initial);
      if (privateScore && typeof response.expiresAt === 'number') setExpiresAt(response.expiresAt);
      setCode(input);
      setInput('');
    } catch (failure) {
      setError(privateScore && failure instanceof Error && failure.message === 'invalid' ? 'รหัสไม่ถูกต้อง หรืออยู่นอกช่วงเวลาดูคะแนน' : errorMessage(failure,!!staff));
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
      const data = await lookupGrades(code,nextTerm,ranks,staff,false,rankUpdate,privateScore);
      if (privateScore && (typeof data.expiresAt !== 'number' || data.expiresAt <= Date.now())) throw Error('invalid');
      if(rankUpdate) setResult(current=>current?{...current,standings:data.standings,hall:data.hall}:current);
      else setResult(data);
      if(nextTerm!==term)setWorkFilter('all');
      setTerm(nextTerm);
    } catch (failure) {
      if (failure instanceof Error && failure.message === 'invalid') close();
      setError(privateScore && failure instanceof Error && failure.message === 'invalid' ? 'รหัสไม่ถูกต้อง หรืออยู่นอกช่วงเวลาดูคะแนน' : errorMessage(failure,!!staff));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="student-preview student-portal hybrid-student" data-theme={theme}>
      <header><h1>{staff?'ตรวจสอบคะแนนนักเรียน':'คะแนนของฉัน'}</h1><p>{staff?(productionStaff?'ข้อมูลระบบตรวจงาน — ผู้ดูแลเท่านั้น':'ทดลองอ่านข้อมูลจาก Firebase Staging — ผู้ดูแลเท่านั้น'):privateScore?'ใช้รหัสส่วนตัวที่ได้รับจากครู':'หน้าทดลอง — ข้อมูลสมมติเท่านั้น'}</p><label className="hybrid-theme">ธีม<select aria-label="เลือกธีม" value={theme} onChange={e=>changeTheme(e.target.value)}><option value="sakura">Sakura Light</option><option value="mint">Matcha Calm</option><option value="night">Sakura Night</option></select></label></header>
      {!staff&&process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED==='true'&&<ViewingWindowNotice/>}
      {!(staff ? staffEnabled : demoEnabled) && !privateScore ? (
        <section><h2>ยังไม่เปิดให้บริการ</h2><Link href="/student-preview">ตัวอย่างหน้าคะแนน</Link></section>
      ) : !code ? (
        <section>
          {staff&&<p><Link href="/staff/student-preview">🌸 ทดลองมุมมองนักเรียน (ผู้ดูแล)</Link></p>}
          <form className="student-portal-form" onSubmit={submit}>
            <label>{privateScore?'รหัสตรวจคะแนนส่วนตัว':'เลขประจำตัวนักเรียน'}
              <input type="text" name="studentNumber" inputMode="numeric" pattern={privateScore?'[0-9]{20}':'[0-9]{1,32}'}
                autoComplete="off" required maxLength={privateScore?20:32} disabled={busy} value={input}
                onChange={event => setInput(event.target.value)} />
            </label>
            {!staff && !privateScore && <details className="hybrid-demo-options"><summary>เลขทดลอง (ข้อมูลสมมติ)</summary><div className="hybrid-demo-grid">{[{id:'00001',label:'ส่ง 75% / มีคะแนน 0'},{id:'00003',label:'ส่งครบ 100%'},{id:'00004',label:'ยังไม่มีงาน'}].map(item=><button type="button" key={item.id} disabled={busy} onClick={()=>setInput(item.id)}><strong>{item.id}</strong><small>{item.label}</small></button>)}</div></details>}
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
          {staff&&personalLinksEnabled&&<PersonalLinkPanel key={code} staff={staff} studentNumber={code}/>}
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
              </> : !privateScore && <button type="button" disabled={busy} onClick={() => void load(term, true)}>{busy ? 'กำลังคำนวณ…' : 'ดู Sakura Champions'}</button>}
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
