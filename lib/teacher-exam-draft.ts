// Local teacher authoring prototype. No student access, publishing, persistence or network writes.
export type DraftQuestion={id:string;prompt:string;options:string[];correct:number;points:number};
export type ExamDraft={title:string;room:string;period:'midterm'|'final'|'quiz';opensAt:number;closesAt:number;durationMinutes:number;targetMax:number;shuffleQuestions:boolean;shuffleOptions:boolean;questions:DraftQuestion[]};
export function validateExamDraft(d:ExamDraft):string[]{
 const errors:string[]=[];
 if(!d.title.trim()||d.title.length>160)errors.push('กรุณาระบุชื่อข้อสอบไม่เกิน 160 ตัวอักษร');
 if(!d.room.trim()||d.room.length>40)errors.push('กรุณาระบุห้องเรียนจำลอง');
 if(!['midterm','final','quiz'].includes(d.period))errors.push('ประเภทสอบไม่ถูกต้อง');
 if(!Number.isSafeInteger(d.opensAt)||!Number.isSafeInteger(d.closesAt)||d.opensAt<0||d.closesAt<=d.opensAt)errors.push('เวลาเปิด–ปิดไม่ถูกต้อง');
 if(!Number.isInteger(d.durationMinutes)||d.durationMinutes<1||d.durationMinutes>180||d.durationMinutes*60000>d.closesAt-d.opensAt)errors.push('เวลาทำข้อสอบต้องอยู่ในช่วง 1–180 นาที และไม่เกินช่วงเปิดสอบ');
 if(!Number.isInteger(d.targetMax)||d.targetMax<1||d.targetMax>100)errors.push('คะแนนเต็มต้องอยู่ระหว่าง 1–100');
 if(!d.questions.length||d.questions.length>100||new Set(d.questions.map(q=>q.id)).size!==d.questions.length)errors.push('จำนวนข้อสอบหรือรหัสข้อไม่ถูกต้อง');
 for(const [i,q] of d.questions.entries()){
  if(!q.id||!q.prompt.trim()||q.prompt.length>1000||q.options.length!==4||q.options.some(o=>!o.trim()||o.length>300)||new Set(q.options.map(o=>o.trim().toLowerCase())).size!==4||!Number.isInteger(q.correct)||q.correct<0||q.correct>3||!Number.isInteger(q.points)||q.points<1||q.points>100)errors.push('ตรวจสอบคำถาม ตัวเลือก เฉลย และคะแนนข้อ '+(i+1));
 }
 return errors;
}
export function reviewExamDraft(d:ExamDraft){
 const errors=validateExamDraft(d);
 if(errors.length)throw Error(errors.join(' · '));
 return {kind:'synthetic-exam-draft' as const,writeStatus:'not-published' as const,exam:structuredClone(d),rawMax:d.questions.reduce((sum,q)=>sum+q.points,0)};
}
export function examWindow(d:ExamDraft,now:number){
 if(!Number.isSafeInteger(now)||validateExamDraft(d).length)return 'invalid';
 return now<d.opensAt?'scheduled':now>=d.closesAt?'closed':'open';
}
