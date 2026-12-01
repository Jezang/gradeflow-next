// Only the fixed three-question synthetic lab. Never use for real exam attempts.
// A browser draft is mutable, untrusted and not a server receipt.
import {startExamRehearsal,tickExam,type ExamSession,type ExamSignalKind} from './online-exam-rehearsal.ts';
export const LAB_DRAFT_KEY='gradeflow:synthetic-exam-lab:v1';
export type LabDraft={session:ExamSession;answers:Record<number,number>;acknowledged:number};
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const kinds:ExamSignalKind[]=['hidden','visible','fullscreen-exit','offline','online'];
export function readLabDraft(raw:string,now:number):LabDraft{
 if(raw.length>48000||!integer(now,0,Number.MAX_SAFE_INTEGER))throw Error('Invalid draft');
 const d=JSON.parse(raw);
 if(d?.version!==1||d.kind!=='synthetic-lab-draft'||!d.session||!d.answers||Array.isArray(d.answers)||typeof d.answers!=='object')throw Error('Invalid draft');
 const s=d.session as ExamSession;
 if(!integer(s.startedAt,0,now)||s.deadline!==s.startedAt+180000||!integer(s.lastAt,s.startedAt,now)||!['running','submitted','expired'].includes(s.status)||
 ![s.hidden,s.offline,s.fullscreen].every(v=>typeof v==='boolean')||!integer(s.hiddenCount,0,100000)||!integer(s.dropped,0,100000)||!Array.isArray(s.events)||s.events.length>200||
 (s.hidden?s.hiddenSince===null||!integer(s.hiddenSince,s.startedAt,s.lastAt):s.hiddenSince!==null)||
 !integer(d.acknowledged,0,s.hiddenCount))throw Error('Invalid session');
 let previous=s.startedAt;
 for(const e of s.events){if(!e||!kinds.includes(e.kind)||!integer(e.at,previous,s.lastAt))throw Error('Invalid event');previous=e.at}
 if(s.events.filter(e=>e.kind==='hidden').length>s.hiddenCount||s.hiddenCount>s.events.length+s.dropped)throw Error('Invalid count');
 if(s.lastReturn!==null){const n=s.lastReturn;if(!n||!integer(n.count,1,s.hiddenCount)||!integer(n.hiddenAt,s.startedAt,s.lastAt)||!integer(n.returnedAt,n.hiddenAt,s.lastAt)||n.durationMs!==n.returnedAt-n.hiddenAt)throw Error('Invalid notice')}
 if(s.status==='expired'&&s.lastAt<s.deadline||s.status==='submitted'&&s.lastAt>=s.deadline||s.status==='running'&&s.lastAt>=s.deadline)throw Error('Invalid deadline state');
 const answers:Record<number,number>={};
 for(const [id,value] of Object.entries(d.answers)){if(!/^[012]$/.test(id)||!integer(value,0,2))throw Error('Invalid answer');answers[Number(id)]=value}
 return {session:tickExam({...s,fullscreen:false},now),answers,acknowledged:d.acknowledged};
}
export function encodeLabDraft(d:LabDraft):string{
 const raw=JSON.stringify({version:1,kind:'synthetic-lab-draft',session:d.session,answers:d.answers,acknowledged:d.acknowledged});
 readLabDraft(raw,d.session.lastAt);
 return raw;
}
export function summarizeLabDraft(d:LabDraft){
 return {kind:'synthetic-monitor-row' as const,answered:Object.keys(d.answers).length,total:3,status:d.session.status,visibility:d.session.hiddenCount,offline:d.session.offline,events:d.session.events.length,disposition:'teacher-review-only' as const};
}
