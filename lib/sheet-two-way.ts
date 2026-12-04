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

// Portable review drafts are local review notes, never an authorization to write grades.
export type ReviewChoice='web'|'sheet';
export type ReviewRow={studentId:string;row:number;webScore:number|null;sheetScore:unknown;state:Decision['state']};
type ReviewEntry={studentId:string;row:number;web:number;sheet:number;choice:ReviewChoice};
const maxDraftBytes=256*1024;
export const reviewDraftMaxBytes=maxDraftBytes;
function conflictEntry(row:ReviewRow,choice:unknown):ReviewEntry{
 if(row.state!=='conflict'||(choice!=='web'&&choice!=='sheet')||
    typeof row.webScore!=='number'||!Number.isFinite(row.webScore)||row.webScore<0||
    typeof row.sheetScore!=='number'||!Number.isFinite(row.sheetScore)||row.sheetScore<0||
    row.webScore===row.sheetScore||!row.studentId||!Number.isInteger(row.row)||row.row<5)throw Error('รายการขัดแย้งไม่ตรงกับข้อมูลล่าสุด');
 return {studentId:row.studentId,row:row.row,web:row.webScore,sheet:row.sheetScore,choice};
}
export function buildReviewDraft(scope:string,rows:readonly ReviewRow[],choices:Readonly<Record<string,ReviewChoice>>):string{
 const entries=Object.entries(choices).map(([id,choice])=>{
  const matches=rows.filter(row=>row.studentId===id);
  if(matches.length!==1)throw Error('รหัสนักเรียนไม่ตรงกับข้อมูลล่าสุด');
  return conflictEntry(matches[0],choice);
 });
 if(!scope||!entries.length||entries.length>500)throw Error('กรุณาเลือกคะแนนที่ขัดแย้งก่อนบันทึกฉบับร่าง');
 const raw=JSON.stringify({version:1,scope,entries});
 if(new TextEncoder().encode(raw).length>maxDraftBytes)throw Error('ฉบับร่างมีขนาดเกินกำหนด');
 return raw;
}
export function restoreReviewDraft(raw:string,scope:string,rows:readonly ReviewRow[]):Record<string,ReviewChoice>{
 if(!scope||new TextEncoder().encode(raw).length>maxDraftBytes)throw Error('ฉบับร่างไม่ถูกต้อง');
 let draft:unknown;
 try{draft=JSON.parse(raw)}catch{throw Error('ไฟล์ฉบับร่างไม่ถูกต้อง')}
 if(!draft||typeof draft!=='object')throw Error('ไฟล์ฉบับร่างไม่ถูกต้อง');
 const {version,scope:savedScope,entries}=draft as {version?:unknown;scope?:unknown;entries?:unknown};
 if(version!==1||savedScope!==scope||!Array.isArray(entries)||!entries.length||entries.length>500)throw Error('ฉบับร่างไม่ตรงกับบัญชี รายวิชา งาน หรือรายชื่อที่ยืนยันล่าสุด');
 const seen=new Set<string>(),choices:[string,ReviewChoice][]=[];
 for(const entry of entries){
  if(!entry||typeof entry!=='object'||typeof entry.studentId!=='string'||seen.has(entry.studentId))throw Error('รายการฉบับร่างไม่ถูกต้องหรือซ้ำกัน');
  const matches=rows.filter(row=>row.studentId===entry.studentId);
  if(matches.length!==1)throw Error('รหัสนักเรียนไม่ตรงกับข้อมูลล่าสุด');
  const current=conflictEntry(matches[0],entry.choice);
  if(current.row!==entry.row||current.web!==entry.web||current.sheet!==entry.sheet)throw Error('คะแนนหรือแถวในฉบับร่างเปลี่ยนแล้ว กรุณาเปรียบเทียบใหม่');
  seen.add(current.studentId);choices.push([current.studentId,current.choice]);
 }
 return Object.fromEntries(choices);
}

// A portable, teacher-confirmed comparison snapshot; never a sync receipt or write authority.
export type SyncMemory=ReadonlyMap<string,number>;
function memoryRoster(rows:readonly ReviewRow[]){
 if(!rows.length||rows.length>500)throw Error('รายชื่อไม่ถูกต้อง');
 const ids=new Map<string,ReviewRow>(),positions=new Set<number>();
 for(const row of rows){
  if(!row.studentId||!Number.isSafeInteger(row.row)||row.row<5||ids.has(row.studentId)||positions.has(row.row))throw Error('พบรหัสหรือแถวซ้ำ');
  ids.set(row.studentId,row);positions.add(row.row);
 }
 return ids;
}
function validMemoryScore(value:unknown,max:number):value is number{
 return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
}
export function buildSyncMemory(scope:string,max:number,rows:readonly ReviewRow[],confirmed:boolean):string{
 if(!confirmed||!scope||!Number.isFinite(max)||max<=0)throw Error('กรุณายืนยันข้อมูลคะแนนล่าสุดทั้งสองฝั่ง');
 memoryRoster(rows);
 const entries=rows.filter(row=>row.state==='same'&&validMemoryScore(row.webScore,max)&&row.webScore===row.sheetScore)
  .map(row=>({studentId:row.studentId,row:row.row,score:row.webScore}));
 if(!entries.length)throw Error('ไม่มีคะแนนตัวเลขที่ตรงกันให้บันทึก');
 const raw=JSON.stringify({version:1,kind:'gradeflow-sync-memory',scope,max,entries});
 if(new TextEncoder().encode(raw).length>reviewDraftMaxBytes)throw Error('ไฟล์เกินขนาดกำหนด');
 return raw;
}
export function readSyncMemory(raw:string,scope:string,max:number,rows:readonly ReviewRow[]):SyncMemory{
 if(!scope||!Number.isFinite(max)||max<=0||new TextEncoder().encode(raw).length>reviewDraftMaxBytes)throw Error('ไฟล์ความจำคะแนนไม่ถูกต้อง');
 const roster=memoryRoster(rows);
 let payload:unknown;
 try{payload=JSON.parse(raw)}catch{throw Error('ไฟล์ความจำคะแนนไม่ถูกต้อง')}
 if(!payload||typeof payload!=='object')throw Error('ไฟล์ความจำคะแนนไม่ถูกต้อง');
 const data=payload as {version?:unknown;kind?:unknown;scope?:unknown;max?:unknown;entries?:unknown};
 if(data.version!==1||data.kind!=='gradeflow-sync-memory'||data.scope!==scope||data.max!==max||!Array.isArray(data.entries)||!data.entries.length||data.entries.length>roster.size)throw Error('ความจำคะแนนไม่ตรงกับขอบเขตล่าสุด');
 const memory=new Map<string,number>();
 for(const entry of data.entries){
  if(!entry||typeof entry!=='object'||typeof entry.studentId!=='string'||memory.has(entry.studentId)||!validMemoryScore(entry.score,max)||roster.get(entry.studentId)?.row!==entry.row||!roster.has(entry.studentId))throw Error('รายการความจำคะแนนไม่ถูกต้องหรือแถวเปลี่ยน');
  memory.set(entry.studentId,entry.score);
 }
 return memory;
}

// Review history describes observed snapshots and proposed decisions, not committed changes.
export type ReviewHistoryEntry={studentId:string;row:number;web:Score;sheet:Score;baseline?:number;state:Decision['state'];choice?:ReviewChoice;proposed?:number;destination?:ReviewChoice};
export type ReviewHistory={version:1;kind:'gradeflow-sync-review-history';writeStatus:'not-written';recordedAt:string;scope:string;max:number;entries:ReviewHistoryEntry[]};
export function buildReviewHistory(scope:string,max:number,rows:readonly ReviewRow[],choices:Readonly<Record<string,ReviewChoice>>,memory:SyncMemory|undefined,recordedAt:string):ReviewHistory{
 if(!scope||!Number.isFinite(max)||max<=0||!Number.isFinite(Date.parse(recordedAt))||new Date(recordedAt).toISOString()!==recordedAt)throw Error('ข้อมูลประวัติไม่ถูกต้อง');
 const roster=memoryRoster(rows);
 for(const [id,choice] of Object.entries(choices)){
  const row=roster.get(id);if(!row)throw Error('ตัวเลือกไม่ตรงกับรายชื่อ');conflictEntry(row,choice);
 }
 if(memory)for(const [id,score] of memory)if(!roster.has(id)||!validMemoryScore(score,max))throw Error('ความจำคะแนนไม่ตรงกับรายชื่อ');
 const entries:ReviewHistoryEntry[]=rows.map(row=>{
  // Do not retain raw invalid text, formula text, or spreadsheet objects in history.
  const web=validMemoryScore(row.webScore,max)?row.webScore:null;
  const sheet=validMemoryScore(row.sheetScore,max)?row.sheetScore:null;
  const baseline=memory?.get(row.studentId);
  const entry:ReviewHistoryEntry={studentId:row.studentId,row:row.row,web,sheet,state:row.state,...(baseline===undefined?{}:{baseline})};
  if(row.state==='protected'||row.state==='invalid')return {...entry,web:null,sheet:null};
  const decision=decideTwoWay({web,sheet,webSubmitted:web!==null,formula:false,max,baseline});
  if(decision.state!==row.state)throw Error('ผลเปรียบเทียบไม่ตรงกับประวัติ กรุณาตรวจใหม่');
  const choice=Object.hasOwn(choices,row.studentId)?choices[row.studentId]:undefined;
  if(row.state==='conflict'&&choice){
   const proposed=choice==='web'?web:sheet;
   if(proposed===null)throw Error('ไม่สามารถเสนอคะแนนว่าง');
   return {...entry,choice,proposed,destination:choice==='web'?'sheet':'web'};
  }
  if(decision.state==='toWeb'||decision.state==='toSheet')return {...entry,proposed:decision.proposed,destination:decision.state==='toWeb'?'web':'sheet'};
  return entry;
 });
 const result:ReviewHistory={version:1,kind:'gradeflow-sync-review-history',writeStatus:'not-written',recordedAt,scope,max,entries};
 if(new TextEncoder().encode(JSON.stringify(result)).length>reviewDraftMaxBytes)throw Error('ประวัติเกินขนาดกำหนด');
 return result;
}

// Review journals are not write receipts. Recovery is a hypothetical comparison only.
export type RecoveryPreviewRow={studentId:string;row:number;destination:ReviewChoice;before:Score;proposed:number;current:Score;state:'candidate'|'unchanged'|'changed'|'blocked'|'blankReview'};
export function previewReviewRecovery(raw:string,scope:string,max:number,rows:readonly ReviewRow[]):{recordedAt:string;rows:RecoveryPreviewRow[]}{
 if(!scope||!Number.isFinite(max)||max<=0||new TextEncoder().encode(raw).length>reviewDraftMaxBytes)throw Error('ไฟล์ประวัติไม่ถูกต้อง');
 const roster=memoryRoster(rows);
 let data:any;
 try{data=JSON.parse(raw)}catch{throw Error('ไฟล์ประวัติไม่ถูกต้อง')}
 if(data?.version!==1||data.kind!=='gradeflow-sync-review-journal'||data.writeStatus!=='not-written'||!Array.isArray(data.records)||!data.records.length||data.records.length>10)throw Error('รองรับเฉพาะประวัติการตรวจที่ยังไม่เขียนคะแนน');
 const record=data.records[data.records.length-1];
 if(record?.version!==1||record.kind!=='gradeflow-sync-review-history'||record.writeStatus!=='not-written'||record.scope!==scope||record.max!==max||!Array.isArray(record.entries)||record.entries.length!==roster.size||typeof record.recordedAt!=='string')throw Error('ประวัติไม่ตรงกับขอบเขตปัจจุบัน');
 const oldRows:ReviewRow[]=[],choices:[string,ReviewChoice][]=[],baselines=new Map<string,number>(),seen=new Set<string>();
 for(const e of record.entries){
  if(!e||typeof e.studentId!=='string'||seen.has(e.studentId)||roster.get(e.studentId)?.row!==e.row||!roster.has(e.studentId)||!['same','toWeb','toSheet','conflict','protected','invalid','clearReview'].includes(e.state))throw Error('รายการประวัติไม่ถูกต้องหรือรายชื่อเปลี่ยน');
  if((e.web!==null&&!validMemoryScore(e.web,max))||(e.sheet!==null&&!validMemoryScore(e.sheet,max)))throw Error('คะแนนในประวัติไม่ถูกต้อง');
  seen.add(e.studentId);oldRows.push({studentId:e.studentId,row:e.row,webScore:e.web,sheetScore:e.sheet,state:e.state});
  if(e.choice!==undefined){if(e.choice!=='web'&&e.choice!=='sheet')throw Error('ตัวเลือกไม่ถูกต้อง');choices.push([e.studentId,e.choice]);}
  if(e.baseline!==undefined){if(!validMemoryScore(e.baseline,max))throw Error('คะแนนร่วมเดิมไม่ถูกต้อง');baselines.set(e.studentId,e.baseline);}
 }
 const verified=buildReviewHistory(scope,max,oldRows,Object.fromEntries(choices),baselines,record.recordedAt);
 const output:RecoveryPreviewRow[]=[];
 for(let i=0;i<verified.entries.length;i++){
  const e=verified.entries[i],saved=record.entries[i];
  if(e.proposed!==saved.proposed||e.destination!==saved.destination||e.web!==saved.web||e.sheet!==saved.sheet)throw Error('ข้อเสนอในประวัติไม่ตรงกับคะแนนเดิม');
  if(e.proposed===undefined||!e.destination)continue;
  const current=roster.get(e.studentId)!;
  const before=e.destination==='web'?e.web:e.sheet;
  const target=e.destination==='web'?current.webScore:current.sheetScore;
  const source=e.destination==='web'?current.sheetScore:current.webScore;
  const score=validMemoryScore(target,max)?target:null;
  const targetBlank=target===null||target===undefined||target==='';
  const state:RecoveryPreviewRow['state']=current.state==='protected'||current.state==='invalid'||(!targetBlank&&score===null)?'blocked'
   :before===null?'blankReview'
   :score===before?'unchanged'
   :score===e.proposed&&source===e.proposed?'candidate':'changed';
  output.push({studentId:e.studentId,row:e.row,destination:e.destination,before,proposed:e.proposed,current:score,state});
 }
 return {recordedAt:verified.recordedAt,rows:output};
}
