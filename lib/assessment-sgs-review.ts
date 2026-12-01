import {assessmentToStored} from './assessment-persistence.ts';
import {ENGLISH_SELECTION,validateSelection,type AssessmentDraft,type AssessmentSelection} from './assessment-review.ts';
import type {AcademicScope} from './academic-bridge.ts';
export type SavedAssessmentRow={revision:number;draft:AssessmentDraft};
export function savedAssessmentSgsPlan(input:{scope:AcademicScope;roster:readonly string[];ids:readonly string[];selection:AssessmentSelection;saved:Readonly<Record<string,SavedAssessmentRow>>;createdAt:string}){
 const {scope,roster,ids,selection,saved,createdAt}=input;
 if(!scope||!['course','term','room','subject'].every(k=>typeof scope[k as keyof AcademicScope]==='string'&&scope[k as keyof AcademicScope].trim().length>0)||!Number.isFinite(Date.parse(createdAt)))throw Error('ขอบเขตหรือเวลาไม่ถูกต้อง');
 if(!roster.length||roster.length>500||new Set(roster).size!==roster.length||roster.some(id=>!/^\d{5}$/.test(id))||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!roster.includes(id)))throw Error('รายชื่อนักเรียนไม่ถูกต้อง');
 if(!validateSelection(selection)||!selection.character.every(n=>ENGLISH_SELECTION.character.includes(n))||!selection.reading.every(n=>ENGLISH_SELECTION.reading.includes(n))||!selection.character.length&&!selection.reading.length)throw Error('เลือกเฉพาะหัวข้อภาษาอังกฤษ 2, 4, 5');
 const topics=(['character','reading'] as const).flatMap(kind=>[...selection[kind]].sort((a,b)=>a-b).map(topic=>({kind,topic})));
 const selected=new Set(ids),cells:{id:string;field:string;level:number;revision:number}[]=[];let blank=0;
 for(const id of roster.filter(id=>selected.has(id))){
  if(!Object.hasOwn(saved,id))throw Error('ยังไม่ได้โหลดผลประเมินของนักเรียน '+id);
  const row=saved[id];if(!Number.isSafeInteger(row.revision)||row.revision<0)throw Error('เลขรุ่นข้อมูลไม่ถูกต้อง');
  const values=assessmentToStored(row.draft);
  if(row.revision===0&&Object.values(values).flat().some(v=>v!==null))throw Error('พบข้อมูลที่ยังไม่บันทึก');
  for(const {kind,topic} of topics){
   const level=values[kind][topic-1];if(level===null){blank++;continue;}
   cells.push({id,field:kind+topic,level,revision:row.revision});
  }
 }
 const packet={schema:'gradeflow-sgs-assessment-review-v1',kind:'saved-gradeflow-review-only',scope:{course:scope.course,term:scope.term,room:scope.room,subject:scope.subject},createdAt,selection:{character:[...selection.character].sort((a,b)=>a-b),reading:[...selection.reading].sort((a,b)=>a-b)},cells};
 return {cells,blank,students:new Set(cells.map(c=>c.id)).size,json:JSON.stringify(packet,null,2)};
}
