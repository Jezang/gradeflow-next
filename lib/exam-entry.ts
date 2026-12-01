export type ExamPeriod='midterm'|'final';
export const EXAM_LABELS={midterm:'สอบกลางภาค',final:'สอบปลายภาค'} as const;
export function matchesExamPeriod(title:unknown,period:ExamPeriod){
 if(typeof title!=='string')return false;
 const t=title.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 const mid=t.includes('กลางภาค')||t.includes('midterm');
 const final=t.includes('ปลายภาค')||t.includes('finalexam')||t==='final';
 return mid!==final&&(period==='midterm'?mid:final);
}
export type ExamPrevious={score:number|null;submitted:boolean;auditId:string|null;updatedAt:number|null}|null;
export function sameExamPrevious(a:ExamPrevious,b:ExamPrevious){
 return a===null||b===null?a===b:a.score===b.score&&a.submitted===b.submitted&&a.auditId===b.auditId&&a.updatedAt===b.updatedAt;
}
export function parseExamEntry(raw:string,max:number):{state:'blank'|'invalid'}|{state:'valid';score:number}{
 const t=raw.trim();
 if(!t)return {state:'blank'};
 if(!Number.isFinite(max)||max<=0||!/^\d+(?:\.\d+)?$/.test(t))return {state:'invalid'};
 const n=Number(t);
 return Number.isFinite(n)&&n>=0&&n<=max?{state:'valid',score:n}:{state:'invalid'};
}
export type ExamDraft={id:string;raw:string;previous:ExamPrevious};
export function reviewExamEntries(drafts:readonly ExamDraft[],current:ReadonlyMap<string,ExamPrevious>,max:number){
 if(drafts.length>500||new Set(drafts.map(d=>d.id)).size!==drafts.length)throw Error('รายการซ้ำหรือมากเกินไป');
 return drafts.map(d=>{
  const parsed=parseExamEntry(d.raw,max);
  if(!current.has(d.id)||!sameExamPrevious(d.previous,current.get(d.id)!))return {...d,state:'stale' as const};
  if(parsed.state!=='valid')return {...d,state:parsed.state};
  if(d.previous?.submitted===true&&d.previous.score===parsed.score)return {...d,state:'same' as const};
  return {...d,state:'ready' as const,score:parsed.score};
 });
}
