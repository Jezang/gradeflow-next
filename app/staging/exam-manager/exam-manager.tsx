'use client';
import {useState} from 'react';
import {reviewExamDraft,validateExamDraft,examWindow,type ExamDraft,type DraftQuestion} from '../../../lib/teacher-exam-draft';
import {buildSyntheticExamForm,type SyntheticExamForm} from '../../../lib/exam-randomizer';
const questionBank = [
 {prompt:'Choose the correct sentence.',options:['She goes to school.','She go to school.','She going to school.','She gone to school.'],correct:0,points:1},
 {prompt:'What is the past tense of go?',options:['goes','went','gone','going'],correct:1,points:1},
 {prompt:'Which word is an adjective?',options:['quickly','run','quiet','under'],correct:2,points:1},
] satisfies Omit<DraftQuestion,'id'>[];
const blankQuestion = {prompt:'',options:['','','',''],correct:0,points:1};
function thaiTime(value:string){return value?Date.parse(value+':00+07:00'):NaN}
export default function ExamManager(){
 const [title,setTitle]=useState('English Midterm'),[room,setRoom]=useState('DEMO'),[period,setPeriod]=useState<ExamDraft['period']>('midterm');
 const [opens,setOpens]=useState(''),[closes,setCloses]=useState(''),[duration,setDuration]=useState('30'),[max,setMax]=useState('20');
 const [shuffleQuestions,setShuffleQuestions]=useState(true),[shuffleOptions,setShuffleOptions]=useState(true);
 const [questions,setQuestions]=useState<DraftQuestion[]>(()=>[{...questionBank[0],id:'q1'}]),[nextId,setNextId]=useState(2),[review,setReview]=useState<ReturnType<typeof reviewExamDraft>|null>(null),[message,setMessage]=useState('');
 const [form,setForm]=useState<SyntheticExamForm|null>(null),[seed,setSeed]=useState('1');
 const draft:ExamDraft={title,room,period,opensAt:thaiTime(opens),closesAt:thaiTime(closes),durationMinutes:Number(duration),targetMax:Number(max),shuffleQuestions,shuffleOptions,questions};
 const errors=validateExamDraft(draft);
 function changeQuestion(id:string,patch:Partial<DraftQuestion>){setQuestions(old=>old.map(q=>q.id===id?{...q,...patch}:q));setReview(null);setForm(null);setMessage('')}
 function edit(){setReview(null);setForm(null);setMessage('')}
 function addQuestion(question: Omit<DraftQuestion,'id'>) {
  setQuestions(old=>[...old,{...question,id:'q'+nextId}]);
  setNextId(id=>id+1);
  edit();
 }
 function inspect(){try{setReview(reviewExamDraft(draft));setMessage('ตรวจสอบฉบับร่างแล้ว · ยังไม่เผยแพร่')}catch(e){setMessage(e instanceof Error?e.message:'ตรวจสอบไม่ได้')}}
 function download(){
  try{const payload=reviewExamDraft(draft);if(!window.confirm('ดาวน์โหลดข้อสอบจำลองพร้อมเฉลยเป็นไฟล์ส่วนตัว?'))return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sakura-exam-draft-private.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('สร้างไฟล์ฉบับร่างแล้ว · เก็บเฉลยเป็นส่วนตัว');
  }catch(e){setMessage(e instanceof Error?e.message:'สร้างไฟล์ไม่ได้')}
 }
 return <main className="panel exam-manager-mobile">
  <header className="exam-manager-heading"><small>SAKURA · TEACHER STUDIO</small><h1>Sakura Exam Manager</h1><p>สร้างข้อสอบจำลอง · ไม่เชื่อมบัญชีหรือห้องเรียนจริง</p></header>
  <section className="exam-manager-section"><h2>ตั้งค่าข้อสอบ</h2><div className="exam-manager-fields" onChange={edit}>
   <label>ชื่อข้อสอบ<input value={title} maxLength={160} onChange={e=>setTitle(e.target.value)}/></label>
   <label>ห้องเรียนจำลอง<input value={room} maxLength={40} onChange={e=>setRoom(e.target.value)}/></label>
   <label>ประเภทสอบ<select value={period} onChange={e=>setPeriod(e.target.value as ExamDraft['period'])}><option value="midterm">สอบกลางภาค</option><option value="final">สอบปลายภาค</option><option value="quiz">สอบเก็บคะแนน</option></select></label>
   <label>คะแนนเต็มปลายทาง<input type="number" min="1" max="100" value={max} onChange={e=>setMax(e.target.value)}/></label>
   <label>เปิดสอบ (เวลาไทย)<input type="datetime-local" value={opens} onChange={e=>setOpens(e.target.value)}/></label>
   <label>ปิดสอบ (เวลาไทย)<input type="datetime-local" value={closes} onChange={e=>setCloses(e.target.value)}/></label>
   <label>เวลาทำข้อสอบ (นาที)<input type="number" min="1" max="180" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
   <label className="exam-manager-check"><input type="checkbox" checked={shuffleQuestions} onChange={e=>setShuffleQuestions(e.target.checked)}/>วางแผนสุ่มลำดับข้อสอบ</label>
   <label className="exam-manager-check"><input type="checkbox" checked={shuffleOptions} onChange={e=>setShuffleOptions(e.target.checked)}/>วางแผนสุ่มตัวเลือก</label>
  </div><small>ทดลองสุ่มได้ในหน้าตรวจสอบฉบับร่างเท่านั้น ไม่ได้เผยแพร่ให้นักเรียน</small></section>
  <section className="exam-manager-section"><h2>ข้อสอบฉบับร่าง · {questions.length} ข้อ</h2>
   <details className="exam-manager-bank">
    <summary>คลังคำถามตัวอย่าง</summary>
    {questionBank.map(question=><div key={question.prompt}>
     <p>{question.prompt}</p>
     <button type="button" disabled={questions.length>=100||questions.some(q=>q.prompt.trim()===question.prompt)}
      onClick={()=>addQuestion(question)} aria-label={'เพิ่มจากคลัง '+question.prompt}>เพิ่มจากคลัง</button>
    </div>)}
   </details><p>คะแนนดิบรวม {questions.reduce((sum,q)=>sum+q.points,0)} · คะแนนเต็มปลายทาง {max||'—'}</p>
   {questions.map((q,i)=><fieldset key={q.id}><legend>ข้อ {i+1}</legend><label>คำถาม<textarea maxLength={1000} value={q.prompt} onChange={e=>changeQuestion(q.id,{prompt:e.target.value})}/></label>
    {q.options.map((option,j)=><label key={j}>ตัวเลือก {String.fromCharCode(65+j)}<input maxLength={300} value={option} onChange={e=>changeQuestion(q.id,{options:q.options.map((v,k)=>k===j?e.target.value:v)})}/></label>)}
    <div className="exam-manager-fields"><label>เฉลย<select value={q.correct} onChange={e=>changeQuestion(q.id,{correct:Number(e.target.value)})}>{q.options.map((_,j)=><option key={j} value={j}>{String.fromCharCode(65+j)}</option>)}</select></label><label>คะแนนข้อนี้<input type="number" min="1" max="100" value={q.points} onChange={e=>changeQuestion(q.id,{points:Number(e.target.value)})}/></label></div>
    <button type="button" disabled={questions.length===1} onClick={()=>{setQuestions(old=>old.filter(v=>v.id!==q.id));edit()}}>ลบข้อ {i+1}</button>
   </fieldset>)}
   <button type="button" disabled={questions.length>=100} onClick={()=>addQuestion(blankQuestion)}>+ เพิ่มคำถาม</button>
  </section>
  <section className="exam-manager-section"><h2>ตรวจสอบก่อนเผยแพร่</h2>
   {errors.length>0&&<ul>{errors.map((e,i)=><li key={i}>{e}</li>)}</ul>}
   <button type="button" className="primary" disabled={errors.length>0} onClick={inspect}>ตรวจสอบฉบับร่าง</button>
   {review&&<><p>ข้อสอบ {review.exam.questions.length} ข้อ · คะแนนดิบ {review.rawMax} · คะแนนเต็ม {review.exam.targetMax} · สถานะจำลอง {examWindow(review.exam,Date.now())==='open'?'อยู่ในช่วงเวลาเปิด':examWindow(review.exam,Date.now())==='scheduled'?'ยังไม่ถึงเวลาเปิด':'ปิดแล้ว'}</p><button type="button" onClick={download}>ดาวน์โหลดฉบับร่าง (มีเฉลย)</button><label>เลขชุดทดลอง<input type="number" min="1" max="4294967295" value={seed} onChange={e=>{setSeed(e.target.value);setForm(null)}}/></label><button type="button" onClick={()=>{try{setForm(buildSyntheticExamForm(review.exam,Number(seed),review.exam.opensAt).form);setMessage('สร้างชุดทดลองแล้ว · จำลอง ณ เวลาเปิดสอบ')}catch(e){setMessage(e instanceof Error?e.message:'สร้างชุดไม่ได้')}}}>ทดลองสุ่มข้อสอบ</button></>}{form&&<section aria-label="ตัวอย่างข้อสอบที่สุ่ม"><h3>ตัวอย่างมุมมองนักเรียน · ชุด {seed}</h3>{form.questions.map((q,i)=><fieldset key={q.id}><legend>{i+1}. {q.prompt} ({q.points} คะแนน)</legend>{q.options.map((o,j)=><p key={o.id}>{String.fromCharCode(65+j)}. {o.text}</p>)}</fieldset>)}<small>ไม่แสดงเฉลยในตัวอย่าง · ยังไม่มีการส่งข้อสอบหรือบันทึกคำตอบ</small></section>}
   <p role="status">{message}</p><small>ไม่มีการเผยแพร่ข้อสอบจริง · รีเฟรชแล้วฉบับร่างจะหาย · ห้ามส่งไฟล์ที่มีเฉลยให้นักเรียน</small>
  </section>
 </main>
}
