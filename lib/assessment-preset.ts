import {defaultAssessmentSelection,validateSelection,type AssessmentSelection} from './assessment-review.ts';
export type StoredPreset={characterMask:number;readingMask:number};
export function presetToStored(s:AssessmentSelection):StoredPreset{
 if(!s||!validateSelection(s))throw Error('หัวข้อประเมินไม่ถูกต้อง');
 const mask=(a:number[])=>a.reduce((m,n)=>m|(1<<(n-1)),0);
 return {characterMask:mask(s.character),readingMask:mask(s.reading)};
}
export function presetFromStored(v:StoredPreset):AssessmentSelection{
 if(!v||Object.keys(v).length!==2||!Number.isInteger(v.characterMask)||v.characterMask<0||v.characterMask>255||!Number.isInteger(v.readingMask)||v.readingMask<0||v.readingMask>31)throw Error('แม่แบบที่บันทึกไม่ถูกต้อง');
 const topics=(mask:number,n:number)=>Array.from({length:n},(_,i)=>i+1).filter(i=>(mask&(1<<(i-1)))!==0);
 return {character:topics(v.characterMask,8),reading:topics(v.readingMask,5)};
}
export function presetWritePlan(existing:{revision:number;values:StoredPreset}|null,expectedRevision:number,selection:AssessmentSelection){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||(existing?.revision??0)!==expectedRevision||existing&&(!Number.isSafeInteger(existing.revision)||existing.revision<1))throw Error('แม่แบบถูกแก้ไขจากอีกหน้าจอ กรุณาโหลดใหม่');
 const values=presetToStored(selection),before=existing?presetToStored(presetFromStored(existing.values)):presetToStored(defaultAssessmentSelection());
 if(existing&&values.characterMask===before.characterMask&&values.readingMask===before.readingMask)return {kind:'unchanged' as const,revision:expectedRevision,values,before};
 return {kind:existing?'update' as const:'create' as const,revision:expectedRevision+1,values,before};
}
