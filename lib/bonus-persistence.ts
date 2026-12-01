import {parseOptionalBonus} from './term-total-preview.ts';
import type {BonusDraft} from './bulk-bonus.ts';
export const blankBonus=():BonusDraft=>({mid:'',final:''});
export type StoredBonus={midCents:number|null;finalCents:number|null};
export function bonusToStored(d:BonusDraft):StoredBonus{
 const cents=(s:string)=>{if(typeof s!=='string')throw Error('คะแนนเสริมไม่ถูกต้อง');if(!s.trim())return null;const n=parseOptionalBonus(s);if(n===null)throw Error('คะแนนเสริมต้องอยู่ระหว่าง 0–50 และทศนิยมไม่เกิน 2 ตำแหน่ง');return Math.round(n*100)};
 return {midCents:cents(d.mid),finalCents:cents(d.final)};
}
export function bonusFromStored(v:StoredBonus):BonusDraft{
 if(!v||Object.keys(v).length!==2)throw Error('ข้อมูลคะแนนเสริมไม่ถูกต้อง');
 const text=(n:number|null)=>{if(n===null)return '';if(!Number.isInteger(n)||n<0||n>5000)throw Error('ข้อมูลคะแนนเสริมไม่ถูกต้อง');return String(n/100)};
 return {mid:text(v.midCents),final:text(v.finalCents)};
}
export function bonusWritePlan(existing:{revision:number;values:StoredBonus}|null,expectedRevision:number,draft:BonusDraft){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||(existing?.revision??0)!==expectedRevision||existing&&(!Number.isSafeInteger(existing.revision)||existing.revision<1))throw Error('ข้อมูลถูกแก้ไขจากอีกหน้าจอ กรุณาโหลดใหม่');
 const values=bonusToStored(draft),before=existing?bonusToStored(bonusFromStored(existing.values)):bonusToStored(blankBonus());
 if(values.midCents===before.midCents&&values.finalCents===before.finalCents)return {kind:'unchanged' as const,revision:expectedRevision,values,before};
 return {kind:existing?'update' as const:'create' as const,revision:expectedRevision+1,values,before};
}

/** Preflight the entire selected batch before any transaction starts. */
export function prepareBonusSaveBatch(ids:readonly string[],drafts:Readonly<Record<string,BonusDraft>>,revisions:Readonly<Record<string,number>>){
 if(!ids.length||ids.length>50||new Set(ids).size!==ids.length)throw Error('เลือกชุดบันทึก 1–50 คน');
 return ids.map(id=>{
  if(!Object.hasOwn(revisions,id)||!Number.isSafeInteger(revisions[id])||revisions[id]<0)throw Error('รายชื่อเปลี่ยน กรุณาโหลดคะแนนเสริมใหม่');
  const draft=Object.hasOwn(drafts,id)?drafts[id]:blankBonus();
  bonusToStored(draft);
  return {id,revision:revisions[id],draft:{...draft}};
 });
}
