import {parseScoreCsv,mapScoreRows,previewScoreImport,type ParsedScoreFile} from './v1-score-import-preview.ts';
import {scoreColumn} from './score-summary.ts';

// Offline helper: a roster is an explicit snapshot, not evidence of enrollment.
// No Firebase, credentials, network, persistence, or score writes.
export function parseLocalRoster(text:string){
 const parsed=parseScoreCsv(text);
 const h=parsed.header.map(v=>v.trim().toLowerCase());
 if(h.length!==2||!h.includes('id')||!h.includes('no'))throw Error('Roster must have ID,No columns only');
 const roster=parsed.body.map(row=>{
  const id=row[h.indexOf('id')].trim(), raw=row[h.indexOf('no')].trim();
  if(!/^[A-Za-z0-9_-]{1,60}$/.test(id)||!/^[1-9]\d{0,2}$/.test(raw))throw Error('Invalid roster ID or roll number');
  return {id,no:Number(raw),active:true};
 });
 if(new Set(roster.map(r=>r.id)).size!==roster.length||roster.map(r=>r.no).sort((a,b)=>a-b).some((n,i)=>n!==i+1))throw Error('Roster IDs must be unique; roll numbers must be contiguous');
 return roster;
}
export function localImportPreview({rosterText,parsed,idColumn,scoreColumnIndex,sourceMax,targetMax}:{rosterText:string;parsed:ParsedScoreFile;idColumn:number;scoreColumnIndex:number;sourceMax:number;targetMax:number}){
 const roster=parseLocalRoster(rosterText);
 const preview=previewScoreImport({rows:mapScoreRows(parsed,idColumn,scoreColumnIndex),roster,submissions:[],sourceMax,targetMax});
 const byId=new Map(preview.rows.map(r=>[r.id,r]));
 const rows=roster.slice().sort((a,b)=>a.no-b.no).map(r=>{
  const p=byId.get(r.id);
  const score=p?.status==='create'?p.score!:null;
  return {id:r.id,no:r.no,score,status:p?.status==='create'?'ready':p?.status==='error'?'error':p?.status==='skip'?'blank':'not-in-file'};
 });
 // Never produce a pasteable column on any error. Blanks are NOT zeroes and
 // cannot be safely pasted over an existing gradebook without manual review.
 const column=preview.errors||!preview.proposedChanges?null:scoreColumn(rows.map(r=>({id:r.id,name:'',no:r.no,submitted:r.score!==null,score:r.score})));
 return {rows,issues:preview.rows.filter(r=>r.status==='error'),errors:preview.errors,ready:preview.proposedChanges,blank:rows.filter(r=>r.score===null).length,column};
}
