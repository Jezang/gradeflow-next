// Fixed synthetic result center; no real roster, gradebook adapter or publish action.
import {buildSyntheticExamForm,gradeSyntheticForm} from './exam-randomizer.ts';
import {convertExamScore,validRounding,type RoundingPolicy} from './score-rounding.ts';
import type {ExamDraft} from './teacher-exam-draft.ts';
export const RESULT_EXAM:ExamDraft={title:'English Midterm · DEMO',room:'DEMO',period:'midterm',opensAt:Date.UTC(2026,11,10,2),closesAt:Date.UTC(2026,11,10,3),durationMinutes:30,targetMax:20,shuffleQuestions:true,shuffleOptions:true,questions:[
 {id:'grammar',prompt:'Choose the correct sentence.',options:['She goes to school.','She go to school.','She going to school.','She gone to school.'],correct:0,points:2},
 {id:'past',prompt:'What is the past tense of go?',options:['goes','went','gone','going'],correct:1,points:1},
 {id:'adjective',prompt:'Which word is an adjective?',options:['quickly','run','quiet','under'],correct:2,points:1},
]};
export type ResultStatus='submitted'|'expired'|'not-started';
export type ResultAttempt={id:string;no:number;name:string;status:ResultStatus;seed:number;choices:Record<string,number>};
export function demoResultAttempts():ResultAttempt[]{return [
 {id:'demo-1',no:1,name:'นักเรียนจำลอง 1',status:'submitted',seed:12345,choices:{grammar:0,past:1,adjective:2}},
 {id:'demo-2',no:2,name:'นักเรียนจำลอง 2',status:'submitted',seed:23456,choices:{grammar:1,past:1}},
 {id:'demo-3',no:3,name:'นักเรียนจำลอง 3',status:'submitted',seed:34567,choices:{grammar:2,past:0,adjective:0}},
 {id:'demo-4',no:4,name:'นักเรียนจำลอง 4',status:'expired',seed:45678,choices:{grammar:0}},
 {id:'demo-5',no:5,name:'นักเรียนจำลอง 5',status:'not-started',seed:56789,choices:{}},
 ]};
export function buildResultReview(policy:RoundingPolicy,attempts=demoResultAttempts()){
 if(!validRounding(policy)||attempts.length>100||new Set(attempts.map(a=>a.id)).size!==attempts.length)throw Error('Invalid result review');
 const items=RESULT_EXAM.questions.map(q=>({id:q.id,prompt:q.prompt,correct:0,incorrect:0,blank:0}));
 const rows=attempts.map(a=>{
  if(!['submitted','expired','not-started'].includes(a.status))throw Error('Invalid attempt status');
  for(const [id,choice] of Object.entries(a.choices))if(!RESULT_EXAM.questions.some(q=>q.id===id)||!Number.isInteger(choice)||choice<0||choice>3)throw Error('Invalid choice');
  if(a.status!=='submitted')return {id:a.id,no:a.no,name:a.name,status:a.status,score:null,raw:null,answered:Object.keys(a.choices).length};
  const {form,key}=buildSyntheticExamForm(RESULT_EXAM,a.seed,RESULT_EXAM.opensAt);
  const responses=key.answers.flatMap(k=>{
   const original=RESULT_EXAM.questions.find(q=>q.id===k.sourceQuestionId)!;
   const choice=a.choices[original.id],item=items.find(i=>i.id===original.id)!;
   if(choice===undefined){item.blank++;return []}
   if(choice===original.correct)item.correct++;else item.incorrect++;
   const option=form.questions.find(q=>q.id===k.id)!.options.find(o=>o.text===original.options[choice])!;
   return [{id:k.id,optionId:option.id}];
  });
  const grade=gradeSyntheticForm(key,responses);
  return {id:a.id,no:a.no,name:a.name,status:a.status,score:convertExamScore(grade.raw,grade.rawMax,RESULT_EXAM.targetMax,policy),raw:grade.raw,answered:grade.answered};
 });
 const submitted=rows.filter(r=>r.status==='submitted');
 return {kind:'synthetic-result-review' as const,writeStatus:'not-written' as const,targetMax:RESULT_EXAM.targetMax,rows,submitted:submitted.length,average:submitted.length?submitted.reduce((sum,r)=>sum+(r.score??0),0)/submitted.length:null,items:items.map(i=>({...i,denominator:submitted.length,correctRate:submitted.length?i.correct/submitted.length:null}))};
}
export function planResultReview(review:ReturnType<typeof buildResultReview>,selected:readonly string[],period:'midterm'|'final',confirmed:boolean){
 if(!confirmed||period!==RESULT_EXAM.period||!selected.length||new Set(selected).size!==selected.length)throw Error('Review selection or exam period not confirmed');
 const rows=selected.map(id=>{const row=review.rows.find(r=>r.id===id);if(!row||row.status!=='submitted'||row.score===null)throw Error('Only submitted results can be reviewed');return {id:row.id,score:row.score}});
 return {kind:'synthetic-score-plan' as const,writeStatus:'not-written' as const,period,targetMax:review.targetMax,rows};
}
