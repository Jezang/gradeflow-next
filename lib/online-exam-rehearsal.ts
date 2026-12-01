// Local synthetic exam rehearsal. Visibility signals are review cues, not proof of cheating.
export type ExamSignalKind='hidden'|'visible'|'fullscreen-exit'|'offline'|'online';
export type ExamSignal={kind:ExamSignalKind;at:number};
export type ExamReturnNotice={count:number;hiddenAt:number;returnedAt:number;durationMs:number};
export type ExamSession={hiddenSince:number|null;hiddenCount:number;lastReturn:ExamReturnNotice|null;startedAt:number;deadline:number;lastAt:number;hidden:boolean;offline:boolean;fullscreen:boolean;events:ExamSignal[];dropped:number;status:'running'|'submitted'|'expired'};
const validTime=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function startExamRehearsal(at:number,durationSeconds:number,fullscreen=false):ExamSession{
 if(!validTime(at)||!Number.isSafeInteger(durationSeconds)||durationSeconds<1||durationSeconds>10800||!Number.isSafeInteger(at+durationSeconds*1000))throw Error('Invalid rehearsal duration');
 return {startedAt:at,deadline:at+durationSeconds*1000,lastAt:at,hiddenSince:null,hiddenCount:0,lastReturn:null,hidden:false,offline:false,fullscreen,events:[],dropped:0,status:'running'};
}
export function tickExam(s:ExamSession,at:number):ExamSession{
 if(!validTime(at)||at<s.lastAt||s.status!=='running')return s;
 return {...s,lastAt:at,status:at>=s.deadline?'expired':'running'};
}
export function recordExamSignal(s:ExamSession,signal:ExamSignal):ExamSession{
 if(!validTime(signal.at)||signal.at<s.lastAt||s.status!=='running')return s;
 const next=tickExam(s,signal.at);
 if(next.status!=='running')return next;
 let patch:Partial<ExamSession>={};
 switch(signal.kind){
  case 'hidden':if(next.hidden)return next;patch={hidden:true,hiddenSince:signal.at,hiddenCount:next.hiddenCount+1};break;
  case 'visible':if(!next.hidden)return next;patch={hidden:false,hiddenSince:null,lastReturn:next.hiddenSince===null?null:{count:next.hiddenCount,hiddenAt:next.hiddenSince,returnedAt:signal.at,durationMs:signal.at-next.hiddenSince}};break;
  case 'offline':if(next.offline)return next;patch={offline:true};break;
  case 'online':if(!next.offline)return next;patch={offline:false};break;
  case 'fullscreen-exit':if(!next.fullscreen)return next;patch={fullscreen:false};break;
  default:return next;
 }
 return {...next,...patch,events:next.events.length<200?[...next.events,signal]:next.events,dropped:next.dropped+(next.events.length>=200?1:0)};
}
export function enterExamFullscreen(s:ExamSession,at:number):ExamSession{
 const next=tickExam(s,at);
 return next.status==='running'&&validTime(at)&&at>=s.lastAt?{...next,fullscreen:true}:next;
}
export function submitExamRehearsal(s:ExamSession,at:number):ExamSession{
 if(!validTime(at)||at<s.lastAt)return s;
 const next=tickExam(s,at);
 return next.status==='running'?{...next,status:'submitted'}:next;
}
export function summarizeExamSignals(s:ExamSession){
 return {visibility:s.hiddenCount,fullscreen:s.events.filter(e=>e.kind==='fullscreen-exit').length,connection:s.events.filter(e=>e.kind==='offline').length,dropped:s.dropped,disposition:'teacher-review-only' as const};
}
