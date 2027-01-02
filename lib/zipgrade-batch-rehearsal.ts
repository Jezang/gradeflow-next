// Synthetic ZipGrade batch rehearsal only. No Firestore, network, or real score writes.
import {buildScopedZipReview,validateZipExamTarget,type ZipExamTarget, type previewZipGrade} from './zipgrade-import.ts';
import {sameExamPrevious,type ExamPrevious} from './exam-entry.ts';
type Preview=ReturnType<typeof previewZipGrade>;
export type SyntheticExamRow={id:string;active:boolean;previous:ExamPrevious};
export type SyntheticExamSnapshot={kind:'synthetic-exam-snapshot';target:ZipExamTarget;rows:SyntheticExamRow[]};
export type SyntheticExamPlan={kind:'synthetic-zipgrade-plan';scope:string;entries:{id:string;score:number;previous:ExamPrevious;operationId:string}[]};
export type SyntheticExamReceipt={id:string;operationId:string;state:'saved'|'blocked'|'unknown'|'not-attempted';reason?:string};
function scope(t:ZipExamTarget){const v=validateZipExamTarget(t,t.room,t.max,t.title);if(v.period===null)throw Error('Choose a midterm or final exam');return JSON.stringify([v.courseId,v.workId,v.subject,v.term,v.room,v.title,v.period,v.max])}
function validPrevious(p:ExamPrevious,max:number){return p===null||typeof p.submitted==='boolean'&&(p.score===null||p.submitted&&Number.isFinite(p.score)&&p.score>=0&&p.score<=max)&&(p.auditId===null||typeof p.auditId==='string'&&p.auditId.length>0)&&(p.updatedAt===null||Number.isSafeInteger(p.updatedAt)&&p.updatedAt>=0)}
function inspect(s:SyntheticExamSnapshot){
 if(s.kind!=='synthetic-exam-snapshot'||!s.rows.length||s.rows.length>500)throw Error('Synthetic snapshot required');
 const key=scope(s.target),rows=new Map<string,SyntheticExamRow>();
 for(const r of s.rows){if(!/^\d{5}$/.test(r.id)||rows.has(r.id)||typeof r.active!=='boolean'||!validPrevious(r.previous,s.target.max))throw Error('Invalid synthetic roster');rows.set(r.id,r)}
 return {key,rows};
}
function opId(key:string,id:string,score:number,previous:ExamPrevious){return JSON.stringify([key,id,score,previous===null?null:[previous.score,previous.submitted,previous.auditId,previous.updatedAt]])}
export function planSyntheticZipBatch(preview:Preview,selected:readonly string[],snapshot:SyntheticExamSnapshot,confirmed:boolean):SyntheticExamPlan{
 const {key,rows}=inspect(snapshot);
 if(selected.length>50)throw Error('Select at most 50 students per batch');
 const review=buildScopedZipReview(preview,selected,snapshot.target,confirmed);
 const entries=review.entries.map(e=>{
  const r=rows.get(e.id);
  if(!r?.active||(r.previous?.score??null)!==e.previous)throw Error('Score or roster changed before review');
  const previous=structuredClone(r.previous);
  return {id:e.id,score:e.proposed!,previous,operationId:opId(key,e.id,e.proposed!,previous)};
 });
 return {kind:'synthetic-zipgrade-plan',scope:key,entries};
}
function validateBatchPlan(plan: SyntheticExamPlan, latest: SyntheticExamSnapshot) {
 const {key, rows} = inspect(latest);
 if(plan.kind!=='synthetic-zipgrade-plan'||plan.scope!==key||!plan.entries.length||plan.entries.length>50||new Set(plan.entries.map(e=>e.id)).size!==plan.entries.length)throw Error('Invalid batch confirmation or scope');
 for(const e of plan.entries){
  if(!rows.has(e.id)||!Number.isFinite(e.score)||e.score<0||e.score>latest.target.max||!validPrevious(e.previous,latest.target.max)||e.previous?.score===e.score||e.operationId!==opId(key,e.id,e.score,e.previous))throw Error('Invalid batch entry');
 }
 return rows;
}

function expectedScore(entry: SyntheticExamPlan['entries'][number]): NonNullable<ExamPrevious> {
 return {score:entry.score, submitted:true, auditId:'synthetic:'+entry.operationId,
  updatedAt:(entry.previous?.updatedAt??0)+1};
}

export function reconcileSyntheticZipBatch(plan: SyntheticExamPlan, latest: SyntheticExamSnapshot) {
 const rows = validateBatchPlan(plan, latest);
 return plan.entries.map(entry => {
  const row = rows.get(entry.id)!;
  const state = !row.active ? 'changed'
   : sameExamPrevious(row.previous, expectedScore(entry)) ? 'verified'
   : sameExamPrevious(row.previous, entry.previous) ? 'unchanged' : 'changed';
  return {id:entry.id, operationId:entry.operationId, state};
 });
}

export function rehearseZipBatch(plan:SyntheticExamPlan,latest:SyntheticExamSnapshot,confirmed:boolean,options:{failAt?:number;unknownAt?:number;previousReceipts?:readonly SyntheticExamReceipt[]}={}){
 if(!confirmed)throw Error('Invalid batch confirmation');
 const snapshot=structuredClone(latest),rows=validateBatchPlan(plan,snapshot);
 const prior=new Map((options.previousReceipts??[]).map(r=>[r.operationId,r])),receipts:SyntheticExamReceipt[]=[];
 let stopped=false;
 for(let i=0;i<plan.entries.length;i++){
  const e=plan.entries[i],r=rows.get(e.id)!;
  const record=(state:SyntheticExamReceipt['state'],reason?:string)=>receipts.push({id:e.id,operationId:e.operationId,state,...(reason?{reason}:{})});
  if(stopped){record('not-attempted');continue}
  const earlier=prior.get(e.operationId);
  if(earlier?.state==='saved'||earlier?.state==='unknown'){record('blocked','reconcile previous attempt');stopped=true;continue}
  if(!r.active||!sameExamPrevious(r.previous,e.previous)){record('blocked','score, revision or enrollment changed');stopped=true;continue}
  if(options.failAt===i){record('blocked','synthetic failure before write');stopped=true;continue}
  r.previous=expectedScore(e);
  if(options.unknownAt===i){record('unknown','synthetic lost acknowledgement');stopped=true;continue}
  record('saved');
 }
 return {kind:'synthetic-zipgrade-result' as const,snapshot,receipts};
}
