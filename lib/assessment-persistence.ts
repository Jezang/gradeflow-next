import {assessmentValues,defaultAssessmentSelection,blankAssessment,type AssessmentDraft} from './assessment-review.ts';
export type StoredAssessment={character:(number|null)[];reading:(number|null)[];characterOverall:number|null;readingOverall:number|null;planned:number|null;attended:number|null};
export function assessmentToStored(draft:AssessmentDraft):StoredAssessment{
 const v=assessmentValues(draft,defaultAssessmentSelection());
 return {character:v.slice(0,8),reading:v.slice(8,13),characterOverall:v[13],readingOverall:v[14],planned:v[15],attended:v[16]};
}
export function assessmentFromStored(value:StoredAssessment):AssessmentDraft{
 const level=(v:number|null)=>{if(v===null)return '';if(!Number.isInteger(v)||v<0||v>3)throw Error('ผลประเมินที่บันทึกไม่ถูกต้อง');return String(v)};
 const hour=(v:number|null)=>{if(v===null)return '';if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>2000||!/^\d+(?:\.\d{1,2})?$/.test(String(v)))throw Error('เวลาเรียนที่บันทึกไม่ถูกต้อง');return String(v)};
 if(!value||!Array.isArray(value.character)||value.character.length!==8||!Array.isArray(value.reading)||value.reading.length!==5)throw Error('ผลประเมินที่บันทึกไม่ถูกต้อง');
 const draft={character:value.character.map(level),reading:value.reading.map(level),characterOverall:level(value.characterOverall),readingOverall:level(value.readingOverall),planned:hour(value.planned),attended:hour(value.attended)};
 assessmentToStored(draft);return draft;
}
export function assessmentWritePlan(existing:{revision:number;values:StoredAssessment}|null,expectedRevision:number,draft:AssessmentDraft){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||(existing?.revision??0)!==expectedRevision)throw Error('ข้อมูลถูกแก้ไขจากอีกหน้าจอ กรุณาโหลดใหม่ก่อนบันทึก');
 if(existing&&(!Number.isSafeInteger(existing.revision)||existing.revision<1))throw Error('เลขรุ่นข้อมูลไม่ถูกต้อง');
 const values=assessmentToStored(draft);
 const before=existing?assessmentToStored(assessmentFromStored(existing.values)):assessmentToStored(blankAssessment());
 if(JSON.stringify(values)===JSON.stringify(before))return {kind:'unchanged' as const,revision:expectedRevision,values,before};
 return {kind:existing?'update' as const:'create' as const,revision:expectedRevision+1,values,before};
}

/** Bulk draft editing is local only, explicit selected students and criteria.
 * Existing assessed values (including zero) are preserved by default. */
export function bulkAssessmentDrafts(input:{drafts:Readonly<Record<string,AssessmentDraft>>;roster:readonly string[];ids:readonly string[];kind:'character'|'reading';topics:readonly number[];level:string;overwrite:boolean}){
 const {drafts,roster,ids,kind,topics,level,overwrite}=input;
 const max=kind==='character'?8:5;
 if((kind!=='character'&&kind!=='reading')||!['0','1','2','3'].includes(level)||!ids.length||ids.length>500||new Set(ids).size!==ids.length||new Set(roster).size!==roster.length||ids.some(id=>!roster.includes(id))||!topics.length||new Set(topics).size!==topics.length||topics.some(n=>!Number.isInteger(n)||n<1||n>max))throw Error('ตรวจสอบนักเรียน หัวข้อ และระดับประเมิน');
 const next={...drafts};let changed=0,skipped=0;
 for(const id of ids){
  const draft=Object.hasOwn(drafts,id)?drafts[id]:blankAssessment();assessmentToStored(draft);
  const values=[...draft[kind]];let touched=false;
  for(const n of topics){const i=n-1;if(values[i]===level||(!overwrite&&values[i]!=='')){skipped++;continue;}values[i]=level;touched=true;changed++}
  if(touched)next[id]={...draft,[kind]:values};
 }
 return {drafts:next,changed,skipped};
}
