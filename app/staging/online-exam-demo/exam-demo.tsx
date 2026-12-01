'use client';
import {useEffect,useRef,useState} from 'react';
import {startExamRehearsal,tickExam,recordExamSignal,enterExamFullscreen,submitExamRehearsal,summarizeExamSignals,type ExamSession,type ExamSignalKind} from '../../../lib/online-exam-rehearsal';
type WebKitElement=HTMLElement&{webkitRequestFullscreen?:()=>void|Promise<void>};
type WebKitDocument=Document&{webkitFullscreenElement?:Element|null;webkitFullscreenEnabled?:boolean;webkitExitFullscreen?:()=>void|Promise<void>};
function fullElement(){return document.fullscreenElement??(document as WebKitDocument).webkitFullscreenElement??null}
function fullscreenAvailable(element:HTMLElement|null){
 const doc=document as WebKitDocument;
 return !!element&&((typeof element.requestFullscreen==='function'&&document.fullscreenEnabled===true)||(typeof (element as WebKitElement).webkitRequestFullscreen==='function'&&doc.webkitFullscreenEnabled===true));
}
async function leaveFull(){const doc=document as WebKitDocument;try{if(document.fullscreenElement&&document.exitFullscreen)await document.exitFullscreen();else if(doc.webkitFullscreenElement&&doc.webkitExitFullscreen)await doc.webkitExitFullscreen()}catch{/* user can leave via native controls */}}
const questions=[
 {question:'Choose the correct sentence.',options:['She goes to school.','She go to school.','She going to school.']},
 {question:'Which word is a noun?',options:['Quickly','Library','Beautiful']},
 {question:'Complete: They ___ happy.',options:['is','am','are']},
];
const labels:Record<ExamSignalKind,string>={hidden:'หน้าสอบไม่แสดง',visible:'กลับสู่หน้าสอบ','fullscreen-exit':'ออกจากเต็มหน้าจอ',offline:'การเชื่อมต่อขาดหาย',online:'กลับมาออนไลน์'};
export default function OnlineExamDemo(){
 const [session,setSession]=useState<ExamSession|null>(null),[answers,setAnswers]=useState<Record<number,number>>({}),[message,setMessage]=useState('');
 const root=useRef<HTMLElement|null>(null);
 const clock=useRef({epoch:0,origin:0,last:0});
 const [canFull,setCanFull]=useState(false);
 useEffect(()=>{setCanFull(fullscreenAvailable(root.current))},[]);
 const now=()=>{const c=clock.current;c.last=Math.max(c.last,Date.now(),Math.floor(c.epoch+Math.max(0,performance.now()-c.origin)));return c.last};
 const running=session?.status==='running';
 useEffect(()=>{
  if(!running)return;
  const time=now;
  const add=(kind:ExamSignalKind)=>setSession(s=>s?recordExamSignal(s,{kind,at:time()}):s);
  const visibility=()=>add(document.hidden?'hidden':'visible');
  const fullscreen=()=>{if(fullElement()===root.current)setSession(s=>s?enterExamFullscreen(s,time()):s);else add('fullscreen-exit')};
  const offline=()=>add('offline'),online=()=>add('online');
  const tick=()=>setSession(s=>s?tickExam(s,time()):s);
  const hide=()=>add('hidden');
  const show=()=>{tick();visibility();fullscreen();if(navigator.onLine)online();else offline()};
  document.addEventListener('visibilitychange',visibility);document.addEventListener('fullscreenchange',fullscreen);document.addEventListener('webkitfullscreenchange',fullscreen);
  window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('focus',show);
  window.addEventListener('offline',offline);window.addEventListener('online',online);
  const timer=window.setInterval(tick,500);
  visibility();fullscreen();if(!navigator.onLine)offline();
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);document.removeEventListener('fullscreenchange',fullscreen);document.removeEventListener('webkitfullscreenchange',fullscreen);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('focus',show);window.removeEventListener('offline',offline);window.removeEventListener('online',online)};
 },[running]);
 async function requestFull(){
  try{const el=root.current as WebKitElement|null;if(!fullscreenAvailable(el)||!el)throw Error('unavailable');if(document.fullscreenEnabled&&el.requestFullscreen)await el.requestFullscreen();else if(el.webkitRequestFullscreen)await el.webkitRequestFullscreen();else throw Error('unavailable');setMessage('ขอเปิดเต็มหน้าจอแล้ว · ยังสามารถออกได้ตามข้อจำกัดของอุปกรณ์')}
  catch{setMessage('อุปกรณ์หรือเบราว์เซอร์ไม่รองรับเต็มหน้าจอ · ทดลองต่อได้')}
 }
 function start(){clock.current={epoch:Date.now(),origin:performance.now(),last:0};setAnswers({});setMessage('');setSession(startExamRehearsal(now(),180,fullElement()===root.current))}
 function submit(){if(!running||!window.confirm('ส่งคำตอบทดลอง?'))return;setSession(s=>s?submitExamRehearsal(s,now()):s);if(fullElement()===root.current)void leaveFull()}
 const left=session?Math.max(0,Math.ceil((session.deadline-session.lastAt)/1000)):180;
 const summary=session?summarizeExamSignals(session):null;
 return <main ref={root} className="panel online-exam-mobile">
  <h1>Sakura Exam Lab</h1><p>ห้องทดลองข้อสอบ · ข้อมูลจำลอง · ไม่บันทึกคะแนนจริง</p>
  <p>เมื่อออกจากหน้าสอบ ระบบอาจตรวจพบการเปลี่ยนการมองเห็นหรือการออกจากเต็มหน้าจอ ไม่สามารถรู้ว่าคุณเปิดแอปใด และไม่ถือว่าเป็นหลักฐานทุจริต</p>
  {!session&&<button type="button" className="primary" onClick={start}>เริ่มข้อสอบทดลอง 3 นาที</button>}
  {running&&<><div className="filters"><strong aria-label="เวลาที่เหลือ">เวลาที่เหลือ {Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</strong>{canFull?<button type="button" onClick={()=>void requestFull()}>เปิดเต็มหน้าจอ</button>:<small>โหมดหน้าสอบปกติ · ไม่รองรับเต็มจอ</small>}</div>
  <p role="status">{session.hidden?'หน้าสอบไม่แสดงอยู่':session.offline?'ออฟไลน์ · คำตอบอยู่ในหน้านี้':'กำลังทำข้อสอบ'} · ตอบแล้ว {Object.keys(answers).length}/{questions.length}</p>
  {questions.map((q,i)=><fieldset key={i} style={{margin:'12px 0',padding:12,borderRadius:12}}><legend>{i+1}. {q.question}</legend>{q.options.map((option,j)=><label key={j} className="exam-touch-option"><input type="radio" name={'q-'+i} checked={answers[i]===j} onChange={()=>{if(now()>=session.deadline){setSession(s=>s?tickExam(s,now()):s);return}setAnswers(a=>({...a,[i]:j}))}}/>{option}</label>)}</fieldset>)}
  <button type="button" className="primary" onClick={submit}>ส่งคำตอบทดลอง</button></>}
  {session&&!running&&<><h2>{session.status==='expired'?'หมดเวลาทดลอง':'ส่งคำตอบทดลองแล้ว'}</h2><p>ตอบแล้ว {Object.keys(answers).length}/{questions.length} ข้อ · ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์</p><button type="button" onClick={start}>เริ่มใหม่</button>{session.fullscreen&&<button type="button" onClick={()=>void leaveFull()}>ออกจากเต็มหน้าจอ</button>}</>}
  <p role="status">{message}</p>
  {summary&&<section><h2>เหตุการณ์สำหรับตรวจสอบ</h2><p>หน้าสอบไม่แสดง {summary.visibility} ครั้ง · ออกจากเต็มหน้าจอ {summary.fullscreen} ครั้ง · ออฟไลน์ {summary.connection} ครั้ง</p>{summary.dropped>0&&<p>เหตุการณ์เกินขีดจำกัด {summary.dropped} รายการ</p>}<details><summary>ดูเหตุการณ์ ({session?.events.length??0})</summary><ol>{session?.events.map((e,i)=><li key={i}>{Math.floor((e.at-(session?.startedAt??e.at))/1000)} วินาที · {labels[e.kind]}</li>)}</ol></details><small>เหตุการณ์อาจเกิดจากสายโทรเข้า การแจ้งเตือน เครือข่าย หรือการใช้งานปกติ ครูต้องตรวจสอบบริบท · รีเฟรชหรือลงจากหน้านี้จะสูญเสียคำตอบและเหตุการณ์จำลอง</small></section>}
 </main>
}
