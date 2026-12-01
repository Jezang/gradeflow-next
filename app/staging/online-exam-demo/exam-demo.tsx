'use client';
import {useEffect,useRef,useState} from 'react';
import {startExamRehearsal,tickExam,recordExamSignal,enterExamFullscreen,submitExamRehearsal,summarizeExamSignals,type ExamSession,type ExamSignalKind} from '../../../lib/online-exam-rehearsal';
const questions=[
 {question:'Choose the correct sentence.',options:['She goes to school.','She go to school.','She going to school.']},
 {question:'Which word is a noun?',options:['Quickly','Library','Beautiful']},
 {question:'Complete: They ___ happy.',options:['is','am','are']},
];
const labels:Record<ExamSignalKind,string>={hidden:'หน้าสอบไม่แสดง',visible:'กลับสู่หน้าสอบ','fullscreen-exit':'ออกจากเต็มหน้าจอ',offline:'การเชื่อมต่อขาดหาย',online:'กลับมาออนไลน์'};
export default function OnlineExamDemo(){
 const [session,setSession]=useState<ExamSession|null>(null),[answers,setAnswers]=useState<Record<number,number>>({}),[message,setMessage]=useState('');
 const root=useRef<HTMLElement|null>(null);
 const clock=useRef({epoch:0,origin:0});
 const now=()=>Math.floor(clock.current.epoch+Math.max(0,performance.now()-clock.current.origin));
 const running=session?.status==='running';
 useEffect(()=>{
  if(!running)return;
  const time=()=>Math.floor(clock.current.epoch+Math.max(0,performance.now()-clock.current.origin));
  const add=(kind:ExamSignalKind)=>setSession(s=>s?recordExamSignal(s,{kind,at:time()}):s);
  const visibility=()=>add(document.hidden?'hidden':'visible');
  const fullscreen=()=>{if(document.fullscreenElement===root.current)setSession(s=>s?enterExamFullscreen(s,time()):s);else add('fullscreen-exit')};
  const offline=()=>add('offline'),online=()=>add('online');
  const tick=()=>setSession(s=>s?tickExam(s,time()):s);
  document.addEventListener('visibilitychange',visibility);document.addEventListener('fullscreenchange',fullscreen);
  window.addEventListener('offline',offline);window.addEventListener('online',online);
  const timer=window.setInterval(tick,500);
  visibility();fullscreen();if(!navigator.onLine)offline();
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);document.removeEventListener('fullscreenchange',fullscreen);window.removeEventListener('offline',offline);window.removeEventListener('online',online)};
 },[running]);
 async function requestFull(){
  try{if(!root.current?.requestFullscreen)throw Error('unavailable');await root.current.requestFullscreen();setMessage('เปิดเต็มหน้าจอแล้ว · ยังสามารถออกได้ตามข้อจำกัดของอุปกรณ์')}
  catch{setMessage('อุปกรณ์หรือเบราว์เซอร์ไม่รองรับเต็มหน้าจอ · ทดลองต่อได้')}
 }
 function start(){clock.current={epoch:Date.now(),origin:performance.now()};setAnswers({});setMessage('');setSession(startExamRehearsal(now(),180,document.fullscreenElement===root.current))}
 function submit(){if(!running||!window.confirm('ส่งคำตอบทดลอง?'))return;setSession(s=>s?submitExamRehearsal(s,now()):s);if(document.fullscreenElement===root.current)void document.exitFullscreen().catch(()=>{})}
 const left=session?Math.max(0,Math.ceil((session.deadline-session.lastAt)/1000)):180;
 const summary=session?summarizeExamSignals(session):null;
 return <main ref={root} className="panel" style={{maxWidth:760,margin:'16px auto',padding:20,background:'var(--surface,#fff8fb)',overflow:'auto',minHeight:'80vh'}}>
  <h1>Sakura Exam Lab</h1><p>ห้องทดลองข้อสอบ · ข้อมูลจำลอง · ไม่บันทึกคะแนนจริง</p>
  <p>เมื่อออกจากหน้าสอบ ระบบอาจตรวจพบการเปลี่ยนการมองเห็นหรือการออกจากเต็มหน้าจอ ไม่สามารถรู้ว่าคุณเปิดแอปใด และไม่ถือว่าเป็นหลักฐานทุจริต</p>
  {!session&&<button type="button" className="primary" onClick={start}>เริ่มข้อสอบทดลอง 3 นาที</button>}
  {running&&<><div className="filters"><strong aria-label="เวลาที่เหลือ">เวลาที่เหลือ {Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</strong><button type="button" onClick={()=>void requestFull()}>เปิดเต็มหน้าจอ (ถ้ารองรับ)</button></div>
  <p role="status">{session.hidden?'หน้าสอบไม่แสดงอยู่':session.offline?'ออฟไลน์ · คำตอบอยู่ในหน้านี้':'กำลังทำข้อสอบ'} · ตอบแล้ว {Object.keys(answers).length}/{questions.length}</p>
  {questions.map((q,i)=><fieldset key={i} style={{margin:'12px 0',padding:12,borderRadius:12}}><legend>{i+1}. {q.question}</legend>{q.options.map((option,j)=><label key={j} style={{display:'flex',gap:8,padding:'8px 0'}}><input type="radio" name={'q-'+i} checked={answers[i]===j} onChange={()=>{if(now()>=session.deadline){setSession(s=>s?tickExam(s,now()):s);return}setAnswers(a=>({...a,[i]:j}))}}/>{option}</label>)}</fieldset>)}
  <button type="button" className="primary" onClick={submit}>ส่งคำตอบทดลอง</button></>}
  {session&&!running&&<><h2>{session.status==='expired'?'หมดเวลาทดลอง':'ส่งคำตอบทดลองแล้ว'}</h2><p>ตอบแล้ว {Object.keys(answers).length}/{questions.length} ข้อ · ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์</p><button type="button" onClick={start}>เริ่มใหม่</button>{session.fullscreen&&<button type="button" onClick={()=>void document.exitFullscreen().catch(()=>{})}>ออกจากเต็มหน้าจอ</button>}</>}
  <p role="status">{message}</p>
  {summary&&<section><h2>เหตุการณ์สำหรับตรวจสอบ</h2><p>หน้าสอบไม่แสดง {summary.visibility} ครั้ง · ออกจากเต็มหน้าจอ {summary.fullscreen} ครั้ง · ออฟไลน์ {summary.connection} ครั้ง</p>{summary.dropped>0&&<p>เหตุการณ์เกินขีดจำกัด {summary.dropped} รายการ</p>}<details><summary>ดูเหตุการณ์ ({session?.events.length??0})</summary><ol>{session?.events.map((e,i)=><li key={i}>{Math.floor((e.at-session.startedAt)/1000)} วินาที · {labels[e.kind]}</li>)}</ol></details><small>เหตุการณ์อาจเกิดจากสายโทรเข้า การแจ้งเตือน เครือข่าย หรือการใช้งานปกติ ครูต้องตรวจสอบบริบท · รีเฟรชหรือลงจากหน้านี้จะสูญเสียคำตอบและเหตุการณ์จำลอง</small></section>}
 </main>
}
