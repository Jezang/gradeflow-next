import {parseOptionalBonus} from './term-total-preview.ts';
export type BonusDraft={mid:string;final:string};
export type BonusPart=keyof BonusDraft;
export type BonusBatchMode='add'|'set';
export type BonusBatchRow={id:string;before:string;after:string};
export function prepareBonusBatch(input:{ids:readonly string[];allowed:readonly string[];drafts:Readonly<Record<string,BonusDraft>>;part:BonusPart;mode:BonusBatchMode;amount:string}):BonusBatchRow[]{
 const {ids,allowed,drafts,part,mode,amount}=input;
 if(!ids.length||ids.length>500||new Set(ids).size!==ids.length||!['mid','final'].includes(part)||!['add','set'].includes(mode))throw Error('เลือกนักเรียนและช่วงคะแนนให้ถูกต้อง');
 const scope=new Set(allowed);
 if(ids.some(id=>!scope.has(id)))throw Error('มีนักเรียนอยู่นอกชุดการสอน');
 const n=parseOptionalBonus(amount);
 if(!amount.trim()||n===null||mode==='add'&&n<=0)throw Error('ระบุคะแนนที่ต้องการเพิ่มหรือกำหนด');
 return ids.map(id=>{
  const before=Object.hasOwn(drafts,id)?drafts[id][part]:'';
  const existing=parseOptionalBonus(before);
  if(existing===null)throw Error('มีคะแนนเสริมเดิมไม่ถูกต้อง กรุณาแก้ก่อน');
  const cents=mode==='add'?Math.round(existing*100)+Math.round(n*100):Math.round(n*100);
  if(cents>5000)throw Error('คะแนนเสริมที่ขอเกิน 50 กรุณาลดจำนวนคะแนน');
  return {id,before,after:String(cents/100)};
 });
}
export function applyBonusBatch(drafts:Readonly<Record<string,BonusDraft>>,part:BonusPart,rows:readonly BonusBatchRow[]){
 if(!rows.length||rows.length>500||new Set(rows.map(r=>r.id)).size!==rows.length||!['mid','final'].includes(part))throw Error('รายการไม่ถูกต้อง');
 const next={...drafts};
 for(const row of rows){
  const current=Object.hasOwn(drafts,row.id)?drafts[row.id]:{mid:'',final:''};
  if(current[part]!==row.before||parseOptionalBonus(row.after)===null||!row.after.trim())throw Error('คะแนนเปลี่ยนแล้ว กรุณาตรวจสอบใหม่');
  Object.defineProperty(next,row.id,{value:{...current,[part]:row.after},enumerable:true,writable:true,configurable:true});
 }
 return next;
}
