import type {PortalWork} from './student-portal-overview.ts';
export const GRADE_LABELS=['4','3.5','3','2.5','2','1.5','1'] as const;
export function parseCriteria(raw:string):number[]|null{
 const pieces=raw.split(',').map(s=>s.trim());
 if(pieces.length!==7||pieces.some(x=>!/^\d+(?:\.\d+)?$/.test(x)))return null;
 const values=pieces.map(Number);
 return values.every((n,i)=>Number.isFinite(n)&&n>0&&n<=100&&(i===0||n<values[i-1]))?values:null;
}
export function summarizeCriteriaProgress(works:readonly PortalWork[]){
 const groups=new Map<string,{id:string;label:string;earned:number;gradedMax:number;listedMax:number;remainingMax:number;graded:number;pending:number;missing:number;invalid:boolean;ids:Set<string>}>();
 for(const w of works){
  const id=w.subjectId??w.subject;
  const g=groups.get(id)??{id,label:w.subject,earned:0,gradedMax:0,listedMax:0,remainingMax:0,graded:0,pending:0,missing:0,invalid:false,ids:new Set<string>()};
  groups.set(id,g);
  if(g.ids.has(w.id)||w.subject!==g.label||typeof w.submitted!=='boolean'||!Number.isFinite(w.maxScore)||w.maxScore<0||(w.score!==null&&(!w.submitted||!Number.isFinite(w.score)||w.score<0||w.score>w.maxScore))){g.invalid=true;continue}
  g.ids.add(w.id);g.listedMax+=w.maxScore;
  if(w.submitted&&w.score!==null){g.earned+=w.score;g.gradedMax+=w.maxScore;g.graded++}
  else{g.remainingMax+=w.maxScore;if(w.submitted)g.pending++;else g.missing++}
  if(![g.earned,g.gradedMax,g.listedMax,g.remainingMax].every(Number.isFinite))g.invalid=true;
 }
 return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'th')||a.id.localeCompare(b.id)).map(({ids,...g})=>g);
}

export function standardCourseCategories(){
 return [{name:'เก็บก่อนกลางภาค',weight:'30'},{name:'สอบกลางภาค',weight:'20'},{name:'เก็บหลังกลางภาค',weight:'30'},{name:'สอบปลายภาค',weight:'20'}];
}
export function allWorksCategorized(ids:readonly string[],assignments:Readonly<Record<string,number>>,categoryCount:number){
 return ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>Object.hasOwn(assignments,id)&&Number.isSafeInteger(assignments[id])&&assignments[id]>=0&&assignments[id]<categoryCount);
}
