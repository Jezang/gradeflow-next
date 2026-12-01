// Synthetic randomizer and grading rehearsal, never a live student endpoint.
// Seeded order is for reproducible tests only; production must generate and store attempt order server-side.
import {reviewExamDraft,examWindow,type ExamDraft} from './teacher-exam-draft.ts';
function seeded(seed:number){
 if(!Number.isSafeInteger(seed)||seed<1||seed>0xffffffff)throw Error('Invalid synthetic seed');
 let state=seed>>>0;
 return ()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296};
}
function shuffle<T>(items:readonly T[],random:()=>number){const out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out}
export type StudentExamQuestion={id:string;prompt:string;options:{id:string;text:string}[];points:number};
export type SyntheticExamForm={kind:'synthetic-student-form';title:string;targetMax:number;deadline:number;questions:StudentExamQuestion[]};
export type SyntheticExamKey={kind:'synthetic-private-key';answers:{id:string;sourceQuestionId:string;correctOptionId:string;points:number;options:string[]}[];targetMax:number};
export function buildSyntheticExamForm(draft:ExamDraft,seed:number,now:number){
 const d=reviewExamDraft(draft).exam;
 if(examWindow(d,now)!=='open')throw Error('Exam window is not open');
 const random=seeded(seed);
 const ordered=d.shuffleQuestions?shuffle(d.questions,random):d.questions;
 const answers:SyntheticExamKey['answers']=[];
 const questions=ordered.map((q,i)=>{
  const id='q-'+(i+1);
  const options=q.options.map((text,j)=>({text,correct:j===q.correct}));
  const arranged=d.shuffleOptions?shuffle(options,random):options;
  const publicOptions=arranged.map((o,j)=>({id:'o-'+(j+1),text:o.text}));
  answers.push({id,sourceQuestionId:q.id,correctOptionId:publicOptions[arranged.findIndex(o=>o.correct)].id,points:q.points,options:publicOptions.map(o=>o.id)});
  return {id,prompt:q.prompt,options:publicOptions,points:q.points};
 });
 const form:SyntheticExamForm={kind:'synthetic-student-form',title:d.title,targetMax:d.targetMax,deadline:Math.min(d.closesAt,now+d.durationMinutes*60000),questions};
 const key:SyntheticExamKey={kind:'synthetic-private-key',answers,targetMax:d.targetMax};
 return {form,key};
}
export function gradeSyntheticForm(key:SyntheticExamKey,responses:readonly {id:string;optionId:string}[]){
 if(key.kind!=='synthetic-private-key'||!Number.isInteger(key.targetMax)||key.targetMax<1||key.targetMax>100||!key.answers.length||key.answers.length>100||new Set(key.answers.map(q=>q.id)).size!==key.answers.length)throw Error('Invalid private key');
 const byId=new Map(key.answers.map(q=>[q.id,q])),seen=new Set<string>();
 for(const q of key.answers)if(!Number.isInteger(q.points)||q.points<1||q.points>100||q.options.length!==4||new Set(q.options).size!==4||!q.options.includes(q.correctOptionId))throw Error('Invalid key question');
 let raw=0;
 for(const r of responses){const q=byId.get(r.id);if(!q||seen.has(r.id)||!q.options.includes(r.optionId))throw Error('Invalid or duplicate response');seen.add(r.id);if(r.optionId===q.correctOptionId)raw+=q.points}
 const rawMax=key.answers.reduce((n,q)=>n+q.points,0);
 return {kind:'synthetic-grade-preview' as const,writeStatus:'not-written' as const,raw,rawMax,answered:seen.size,unanswered:key.answers.length-seen.size,scaled:raw/rawMax*key.targetMax};
}
