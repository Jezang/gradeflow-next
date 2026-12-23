// V1.1 preview-only adaptation of the synthetic Phase 7 engine.
// This module does not authorize writes or establish a Firestore transaction limit.
export type ImportCell = string | number | null;
export type ParsedScoreFile = {header:string[];body:ImportCell[][];rowNumbers?:number[]};
export type ImportRow = {row:number;id:ImportCell;score:ImportCell};
export type RosterRow = {id:string;active:boolean};
export type SubmissionRow = {id:string;submitted:boolean;score:number|null;auditId?:string|null};
export type PreviewRow = {row:number;id:string;status:'error'|'skip'|'create'|'update';reason?:string;score?:number;expected?:Omit<SubmissionRow,'id'>|null};
export const MAX_CSV_BYTES = 2 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,60}$/;
const DECIMAL = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
export function parseScoreCsv(text:string){
 if(new TextEncoder().encode(text).length>MAX_CSV_BYTES)throw Error('invalid file size');
 if(text.charCodeAt(0)===0xfeff)text=text.slice(1);
 const rows:string[][]=[];let row:string[]=[],field='',state:string='start';
 const pushField=()=>{row.push(field);field='';state='start';if(row.length>100)throw Error('too many columns')};
 const pushRow=()=>{pushField();if(row.some(cell=>cell!==''))rows.push(row);row=[];if(rows.length>501)throw Error('too many rows')};
 for(let i=0;i<text.length;i++){
  const c=text[i];if(c==='\0')throw Error('NUL in file');
  if(state==='quoted'){
   if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else state='closed'}else field+=c;
  }else if(c===',')pushField();
  else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow()}
  else if(state==='closed')throw Error('unexpected character after quote');
  else if(c==='"'){if(state!=='start')throw Error('unexpected quote');state='quoted'}
  else{state='plain';field+=c}
  if(field.length>10000)throw Error('field too long');
 }
 if(state==='quoted')throw Error('unclosed quote');
 if(row.length||field.length||state!=='start')pushRow();
 if(rows.length<2)throw Error('header and data required');
 const [header,...body]=rows;
 if(header.some(x=>!x.trim())||new Set(header.map(x=>x.trim().toLowerCase())).size!==header.length)throw Error('invalid or duplicate header');
 if(body.some(x=>x.length!==header.length))throw Error('inconsistent column count');
 return {header,body};
}
export function mapScoreRows(parsed:ParsedScoreFile,idColumn:number,scoreColumn:number):ImportRow[]{
 if(!Number.isInteger(idColumn)||!Number.isInteger(scoreColumn)||idColumn===scoreColumn||Math.min(idColumn,scoreColumn)<0||Math.max(idColumn,scoreColumn)>=parsed.header.length)throw Error('invalid mapping');
 return parsed.body.map((row,index)=>({row:parsed.rowNumbers?.[index]??index+2,id:row[idColumn],score:row[scoreColumn]}));
}
export function previewScoreImport({rows,roster,submissions,targetMax,sourceMax=targetMax,allowUpdates=false}:{rows:ImportRow[];roster:RosterRow[];submissions:SubmissionRow[];targetMax:number;sourceMax?:number;allowUpdates?:boolean}){
 if(rows.length>500||!Number.isFinite(targetMax)||targetMax<=0||targetMax>1000||!Number.isFinite(sourceMax)||sourceMax<=0)throw Error('invalid input');
 const byId=new Map(roster.map(r=>[r.id,r])),existing=new Map(submissions.map(r=>[r.id,r]));
 if(byId.size!==roster.length||existing.size!==submissions.length)throw Error('ambiguous snapshot');
 const counts=new Map<string,number>();
 for(const row of rows)if(typeof row.id==='string'){const id=row.id.trim();counts.set(id,(counts.get(id)??0)+1)}
 const result:PreviewRow[]=rows.map(row=>{
  const id=typeof row.id==='string'?row.id.trim():'';
  const bad=(reason:string):PreviewRow=>({row:row.row,id,status:'error',reason});
  if(!ID.test(id))return bad('invalid-id');
  if((counts.get(id)??0)>1)return bad('duplicate-id');
  if(byId.get(id)?.active!==true)return bad('unknown-or-inactive-id');
  const base={row:row.row,id};
  if(row.score===null||(typeof row.score==='string'&&!row.score.trim()))return {...base,status:'skip',reason:'blank-score'};
  const raw=typeof row.score==='number'?row.score:DECIMAL.test(row.score.trim())?Number(row.score.trim()):NaN;
  if(!Number.isFinite(raw)||raw<0||raw>sourceMax)return bad('invalid-score');
  const score=sourceMax===targetMax?raw:Math.min(targetMax,Math.round((raw/sourceMax*targetMax+Number.EPSILON)*100)/100);
  const prior=existing.get(id);
  if(prior&&prior.submitted&&prior.score===score)return {...base,status:'skip',reason:'unchanged',score};
  if(prior&&!allowUpdates)return bad('existing-record-requires-confirmation');
  return {...base,status:prior?'update':'create',score,expected:prior?{submitted:prior.submitted,score:prior.score,auditId:prior.auditId??null}:null};
 });
 const errors=result.filter(r=>r.status==='error').length;
 return {rows:result,errors,proposedChanges:errors?0:result.filter(r=>r.status==='create'||r.status==='update').length};
}
