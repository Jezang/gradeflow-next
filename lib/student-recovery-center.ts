import {deadlineState,parseBangkokDate} from './work-tracking.ts';
export type RecoveryStudent={id:string;name:string};
export type RecoveryWork={id:string;title:string;max:number;due:number|null;revision:number|null;results:Map<string,{submitted:boolean;score:unknown}>};
export function recoverySignals(students:readonly RecoveryStudent[],works:readonly RecoveryWork[],now:number){
 if(!Number.isFinite(now)||students.length>500||works.length>100||new Set(students.map(s=>s.id)).size!==students.length||new Set(works.map(w=>w.id)).size!==works.length||works.some(w=>!Number.isFinite(w.max)||w.max<=0))throw Error('ข้อมูลรายวิชาไม่ถูกต้อง');
 return students.map(s=>{
  let submitted=0,graded=0,earned=0,maximum=0;const overdue:string[]=[],waiting:string[]=[],invalid:string[]=[];
  for(const w of works){maximum+=w.max;const r=w.results.get(s.id);
   if(r?.submitted===true){submitted++;if(typeof r.score==='number'&&Number.isFinite(r.score)&&r.score>=0&&r.score<=w.max){earned+=r.score;graded++}else if(r.score===null||r.score===undefined)waiting.push(w.title);else invalid.push(w.title)}
   else if(deadlineState(false,w.due,w.revision,now)==='overdue')overdue.push(w.title);
  }
  return {...s,expected:works.length,submitted,graded,earned,maximum,overdue,waiting,invalid,complete:works.length>0&&graded===works.length};
 });
}
export const CASE_TYPES=['review','0','ร','มส'] as const;
export const CASE_STAGES=['draft','planned','in-progress','await-review','reviewed'] as const;
export type CaseType=typeof CASE_TYPES[number];
export type CaseStage=typeof CASE_STAGES[number];
export type RecoveryDraft={type:CaseType;stage:CaseStage;action:string;appointment:string;note:string};
export function newRecoveryDraft():RecoveryDraft{return {type:'review',stage:'draft',action:'',appointment:'',note:''}}
export function validateRecoveryDraft(d:RecoveryDraft){
 if(!CASE_TYPES.includes(d.type)||!CASE_STAGES.includes(d.stage)||d.action.length>500||d.note.length>500)return false;
 try{parseBangkokDate(d.appointment)}catch{return false}
 return d.stage==='draft'||d.action.trim().length>0;
}
export function transitionRecovery(d:RecoveryDraft,next:CaseStage):RecoveryDraft{
 const i=CASE_STAGES.indexOf(d.stage),j=CASE_STAGES.indexOf(next);
 if(!validateRecoveryDraft(d)||j<0||i<0||j!==i+1)return d;
 const updated={...d,stage:next};
 return validateRecoveryDraft(updated)?updated:d;
}
