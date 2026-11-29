export type PortalWork = {id:string;title:string;subject:string;subjectId?:string;score:number|null;maxScore:number;submitted:boolean;attendance?:'leave'|'absent';deadline?:number|null;revisionDeadline?:number|null;recordedAt?:number};
const validDate=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=8.64e15;
export function summarizeSubjects(works:readonly PortalWork[]){
 const groups=new Map<string,{id:string;label:string;total:number;submitted:number;graded:number;points:number;possible:number}>();
 for(const w of works){
  const key=w.subjectId??w.subject;
  const group=groups.get(key)??{id:key,label:w.subject,total:0,submitted:0,graded:0,points:0,possible:0};
  group.total++;
  if(w.submitted){group.submitted++;if(w.score!==null){group.graded++;group.points+=w.score;group.possible+=w.maxScore;}}
  groups.set(key,group);
 }
 return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'th')||a.id.localeCompare(b.id));
}
export function workDeadlineState(work:PortalWork,now:number){
 if(work.submitted||work.attendance||!validDate(work.deadline))return null;
 if(now>work.deadline){
  if(validDate(work.revisionDeadline)&&now<=work.revisionDeadline)return 'revision';
  return 'overdue';
 }
 return work.deadline-now<=3*86400000?'soon':null;
}
export function deadlineLabel(value:number|null|undefined){
 if(!validDate(value))return null;
 return new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(value);
}
