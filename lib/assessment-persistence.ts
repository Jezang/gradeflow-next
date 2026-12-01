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
