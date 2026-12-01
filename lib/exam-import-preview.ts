import {parseCsv} from './reports.ts';
import {convertExamScore,validRounding,type RoundingMode} from './score-rounding.ts';
export function parseExamCsv(text:string){
 if(text.length>2_000_000)throw Error('ไฟล์เกินขนาดที่รองรับ');
 const rows=parseCsv(text).filter(row=>row.some(v=>v.trim()!==''));
 if(rows.length<2||rows.length>1501||rows[0].length<2||rows[0].length>100)throw Error('รองรับ 1–1,500 ผลสอบ และไม่เกิน 100 คอลัมน์');
 const headers=rows[0].map(s=>s.trim());
 if(headers.some(h=>!h||h.length>200)||new Set(headers).size!==headers.length||rows.slice(1).some(r=>r.length!==headers.length))throw Error('หัวตารางซ้ำ ว่าง หรือจำนวนคอลัมน์ไม่ตรงกัน');
 return {headers,rows:rows.slice(1)};
}
export type ExamRoster={id:string;score:number|null;submitted:boolean};
export type ExamState='proposed'|'same'|'conflict'|'missing'|'invalid'|'duplicate';
export function previewExam(input:{rows:string[][];idCol:number;scoreCol:number;rawMax:number;targetMax:number;decimals:number;roster:ExamRoster[];rounding?:RoundingMode;threshold?:number}){
 const {rows,idCol,scoreCol,rawMax,targetMax,decimals,roster}=input;
 const policy={mode:input.rounding??'nearest',decimals,threshold:input.threshold??0.5};
 if(!validRounding(policy))throw Error('เกณฑ์ปัดคะแนนไม่ถูกต้อง');
 if(!Number.isSafeInteger(idCol)||!Number.isSafeInteger(scoreCol)||idCol<0||scoreCol<0||idCol===scoreCol||!Number.isFinite(rawMax)||rawMax<=0||rawMax>10000||!Number.isFinite(targetMax)||targetMax<=0||targetMax>10000||![0,1,2].includes(decimals)||!roster.length||roster.length>500)throw Error('ตรวจสอบคอลัมน์ คะแนนเต็ม และรายชื่อ');
 if(roster.some(r=>!/^\d{5}$/.test(r.id)||typeof r.submitted!=='boolean'||(r.score!==null&&(!r.submitted||!Number.isFinite(r.score)||r.score<0||r.score>targetMax)))||new Set(roster.map(r=>r.id)).size!==roster.length)throw Error('รายชื่อต้องใช้รหัสนักเรียน 5 หลักที่ไม่ซ้ำ และคะแนนเดิมต้องถูกต้อง');
 const ids=new Set(roster.map(r=>r.id)),byId=new Map<string,string[]>();
 let outside=0,badId=0;
 for(const row of rows){
  if(idCol>=row.length||scoreCol>=row.length)throw Error('คอลัมน์ไม่ครบ');
  const id=row[idCol].trim();
  if(!/^\d{5}$/.test(id)){badId++;continue}
  if(!ids.has(id)){outside++;continue}
  const values=byId.get(id)??[];values.push(row[scoreCol].trim());byId.set(id,values);
 }
 const results=roster.map(r=>{
  const values=byId.get(r.id),base={id:r.id,previous:r.score,raw:null as number|null,converted:null as number|null,proposed:null as number|null};
  if(!values)return {...base,state:'missing' as ExamState};
  if(values.length!==1)return {...base,state:'duplicate' as ExamState};
  const value=values[0];
  if(value==='')return {...base,state:'missing' as ExamState};
  const raw=Number(value);
  if(!/^\d+(?:\.\d+)?$/.test(value)||!Number.isFinite(raw)||raw<0||raw>rawMax)return {...base,state:'invalid' as ExamState};
  const converted=raw/rawMax*targetMax;
  const proposed=convertExamScore(raw,rawMax,targetMax,policy);
  return {...base,raw,converted,proposed,state:(r.score===null?'proposed':r.score===proposed?'same':'conflict') as ExamState};
 });
 return {results,outside,badId};
}
