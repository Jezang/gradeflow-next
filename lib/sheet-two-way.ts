// Read-only planning. A baseline is a previously verified common value, never an assumed winner.
export type Score = number|null;
export type SyncCell = {web:unknown;sheet:unknown;webSubmitted:boolean;formula:boolean;max:number;baseline?:Score};
export type Decision = {state:'same'|'toWeb'|'toSheet'|'conflict'|'protected'|'invalid'|'clearReview';proposed?:number};
export function decideTwoWay(cell:SyncCell):Decision {
 if(cell.formula)return {state:'protected'};
 const valid=(v:unknown):v is Score=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=cell.max);
 const sheet=cell.sheet===''||cell.sheet===undefined?null:cell.sheet;
 const web=cell.web;
 if(!Number.isFinite(cell.max)||cell.max<=0||typeof cell.webSubmitted!=='boolean'||!valid(web)||!valid(sheet)||(web!==null&&!cell.webSubmitted)||(cell.baseline!==undefined&&!valid(cell.baseline)))return {state:'invalid'};
 const baseline=cell.baseline;
 // Blank is not permission to delete a previously saved grade.
 if(baseline!==undefined&&baseline!==null&&(web===null||sheet===null))return {state:'clearReview'};
 if(web===sheet)return {state:'same'};
 if(baseline===undefined){
  if(web===null&&typeof sheet==='number')return {state:'toWeb',proposed:sheet};
  if(sheet===null&&typeof web==='number')return {state:'toSheet',proposed:web};
  return {state:'conflict'};
 }
 if(web===baseline&&typeof sheet==='number')return {state:'toWeb',proposed:sheet};
 if(sheet===baseline&&typeof web==='number')return {state:'toSheet',proposed:web};
 return {state:'conflict'};
}
const key=(s:string)=>s.normalize('NFC').toLowerCase().replace(/[\s·\-_/]+/gu,'');
export function suggestColumnMappings(works:readonly {id:string;title:string;maxScore:number}[],columns:readonly {column:number;label:string;maxScore:number}[]){
 // Only unique exact normalized title (or unique suffix after the section) + identical max.
 // Never use position, fuzzy text, or a different maximum as identity.
 const result=works.map(w=>{
  const candidates=columns.filter(c=>c.maxScore===w.maxScore&&[c.label,c.label.split(' · ').slice(1).join(' ')].some(label=>key(label)!==''&&key(label)===key(w.title)));
  return {workId:w.id,candidates:candidates.map(c=>c.column)};
 });
 return result.map(w=>({...w,suggested:w.candidates.length===1&&result.filter(x=>x.candidates.includes(w.candidates[0])).length===1?w.candidates[0]:null}));
}
