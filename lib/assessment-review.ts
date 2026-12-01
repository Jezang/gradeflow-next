import {ACADEMIC_HEADERS,type AcademicScope,type academicPreview} from './academic-bridge.ts';
// Suggested draft labels. School-approved evaluation and official forms must be checked separately.
export const CHARACTER_FIELDS=['รักชาติ ศาสน์ กษัตริย์','ซื่อสัตย์สุจริต','มีวินัย','ใฝ่เรียนรู้','อยู่อย่างพอเพียง','มุ่งมั่นในการทำงาน','รักความเป็นไทย','มีจิตสาธารณะ'] as const;
export const ASSESS_LEVELS=['0','1','2','3'] as const;
export const READING_FIELDS=[1,2,3,4,5] as const;
export type AssessmentSelection={character:number[];reading:number[]};
export const ENGLISH_SELECTION:AssessmentSelection={character:[2,4,5],reading:[2,4,5]};
export function defaultAssessmentSelection():AssessmentSelection{return {character:CHARACTER_FIELDS.map((_,i)=>i+1),reading:[...READING_FIELDS]}}
export function validateSelection(s:AssessmentSelection){return [s.character,s.reading].every((a,i)=>Array.isArray(a)&&new Set(a).size===a.length&&a.every(n=>Number.isInteger(n)&&n>=1&&n<=(i===0?8:5)))}
export type AssessmentDraft={character:string[];reading:string[];characterOverall:string;readingOverall:string;planned:string;attended:string};
export function blankAssessment():AssessmentDraft{return {character:CHARACTER_FIELDS.map(()=>''),reading:READING_FIELDS.map(()=>''),characterOverall:'',readingOverall:'',planned:'',attended:''}}
function validLevel(v:string){return v===''||(ASSESS_LEVELS as readonly string[]).includes(v)}
function hours(v:string){if(v.trim()==='')return null;if(!/^\d+(?:\.\d{1,2})?$/.test(v.trim()))throw Error('เวลาเรียนไม่ถูกต้อง');const n=Number(v);if(!Number.isFinite(n)||n<0||n>2000)throw Error('เวลาเรียนไม่ถูกต้อง');return n}
export function assessmentValues(d:AssessmentDraft,selection:AssessmentSelection=defaultAssessmentSelection()){
 if(!validateSelection(selection)||d.reading.length!==READING_FIELDS.length||!d.reading.every(validLevel)||d.character.length!==CHARACTER_FIELDS.length||!d.character.every(validLevel)||!validLevel(d.characterOverall)||!validLevel(d.readingOverall))throw Error('ระดับประเมินไม่ถูกต้อง');
 const planned=hours(d.planned),attended=hours(d.attended);
 if(planned!==null&&attended!==null&&attended>planned)throw Error('เวลาเรียนจริงเกินเวลาเรียนทั้งหมด');
 const levels=[...d.character.map((v,i)=>selection.character.includes(i+1)?v:''),...d.reading.map((v,i)=>selection.reading.includes(i+1)?v:''),d.characterOverall,d.readingOverall].map(v=>v===''?null:Number(v));
 return [...levels,planned,attended];
}
export const ASSESS_HEADERS=[...CHARACTER_FIELDS,...READING_FIELDS.map(n=>'อ่าน คิด วิเคราะห์ เขียน ข้อ '+n),'คุณลักษณะรวม (ครูประเมินเอง)','อ่าน คิด วิเคราะห์ เขียน (ครูประเมินเอง)','เวลาเรียนทั้งหมด (ชม.)','เวลาเข้าเรียน (ชม.)'] as const;
export function assessmentReview(scope:AcademicScope,data:ReturnType<typeof academicPreview>,drafts:Readonly<Record<string,AssessmentDraft>>,selection:AssessmentSelection=defaultAssessmentSelection()){
 if(!validateSelection(selection))throw Error('ตัวเลือกหัวข้อไม่ถูกต้อง');
 const seen=new Set<string>();
 const rows=data.rows.map(row=>{
  const id=String(row.cells[0]);if(!/^\d{5}$/.test(id)||seen.has(id)||row.cells.length!==ACADEMIC_HEADERS.length)throw Error('รหัสหรือข้อมูลต้นทางไม่ถูกต้อง');seen.add(id);
  return [...row.cells,...assessmentValues(Object.hasOwn(drafts,id)?drafts[id]:blankAssessment(),selection)];
 });
 return [['ภาคเรียน',scope.term],['รายวิชา',scope.subject],['ห้อง',scope.room],['ขอบเขต','ฉบับเตรียม ปพ.5 · '+scope.course+' · ไม่ใช่แบบทางการ · คุณลักษณะข้อ '+(selection.character.slice().sort((a,b)=>a-b).join(',')||'ไม่เลือก')+' · อ่านคิดเขียนข้อ '+(selection.reading.slice().sort((a,b)=>a-b).join(',')||'ไม่เลือก')],[...ACADEMIC_HEADERS,...ASSESS_HEADERS],...rows];
}

/** Draft identity follows the class and roster, not changing grades or row order. */
export function assessmentRosterKey(scope:AcademicScope,data:ReturnType<typeof academicPreview>){
 const ids=data.rows.map(row=>String(row.cells[0]));
 if(!ids.length||ids.length>500||new Set(ids).size!==ids.length||ids.some(id=>!/^\d{5}$/.test(id)))throw Error('รายชื่อไม่ถูกต้อง');
 return JSON.stringify([scope.course,scope.term,scope.room,scope.subject,ids.slice().sort()]);
}
