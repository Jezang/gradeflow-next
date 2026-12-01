// Pure, in-memory teacher approval rehearsal. Never writes grades or balances to storage.
import {DEMO_IDS,previewExchange} from './qr-merit-rehearsal.ts';
export type MeritCategory='before'|'after';
export type RequestStatus='pending'|'approved'|'rejected';
export type MeritPolicy={rate:number;cap:number;before:number;after:number};
export type MeritRequest={id:string;student:string;category:MeritCategory;points:number;cost:number;status:RequestStatus;reason:string;reviewer:string|null};
export type MeritState={policy:MeritPolicy;requests:MeritRequest[];nextId:number};
const balances:Readonly<Record<string,number>>={'demo-1':12,'demo-2':7,'demo-3':5};
export const TEACHER='demo-teacher';
export const DEFAULT_MERIT_POLICY:MeritPolicy={rate:5,cap:2,before:2,after:2};
export function validMeritPolicy(p:MeritPolicy){
 return [p.rate,p.cap,p.before,p.after].every(Number.isSafeInteger)&&p.rate>=1&&p.rate<=1000&&p.cap>=0&&p.cap<=10&&p.before>=0&&p.before<=10&&p.after>=0&&p.after<=10;
}
export function newMeritState(policy=DEFAULT_MERIT_POLICY):MeritState{
 if(!validMeritPolicy(policy))throw Error('Invalid policy');
 return {policy:{...policy},requests:[],nextId:1};
}
export function walletSummary(state:MeritState,student:string){
 if(!DEMO_IDS.some(id=>id===student))throw Error('Unknown demo student');
 const approved=state.requests.filter(r=>r.student===student&&r.status==='approved');
 const spent=approved.reduce((n,r)=>n+r.cost,0);
 const before=approved.filter(r=>r.category==='before').reduce((n,r)=>n+r.points,0);
 const after=approved.filter(r=>r.category==='after').reduce((n,r)=>n+r.points,0);
 return {balance:balances[student]-spent,spent,before,after,total:before+after};
}
function eligibility(state:MeritState,student:string,category:MeritCategory,points:number){
 if(!['before','after'].includes(category)||!validMeritPolicy(state.policy))throw Error('Invalid category or policy');
 const w=walletSummary(state,student),p=state.policy;
 return previewExchange(w.balance,points,p.rate,Math.max(0,p.cap-w.total),Math.max(0,p[category]-w[category]));
}
export function requestMerit(state:MeritState,student:string,category:MeritCategory,points:number):MeritState{
 if(state.requests.length>=100||state.requests.some(r=>r.student===student&&r.status==='pending'))throw Error('Existing pending request or demo limit');
 const result=eligibility(state,student,category,points);
 if(result.status!=='pending-teacher-review'||result.cost===null)throw Error('Insufficient balance or cap');
 const request:MeritRequest={id:'demo-request-'+state.nextId,student,category,points,cost:result.cost,status:'pending',reason:'',reviewer:null};
 return {...state,nextId:state.nextId+1,requests:[...state.requests,request]};
}
export function updateMeritPolicy(state:MeritState,policy:MeritPolicy,actor:string):MeritState{
 if(actor!==TEACHER||!validMeritPolicy(policy))throw Error('Invalid demo policy change');
 if(DEMO_IDS.some(id=>{const w=walletSummary(state,id);return w.total>policy.cap||w.before>policy.before||w.after>policy.after}))throw Error('Policy below already approved points');
 return {...state,policy:{...policy}};
}
export function decideMerit(state:MeritState,id:string,decision:'approved'|'rejected',reason:string,actor:string):MeritState{
 const request=state.requests.find(r=>r.id===id),note=reason.trim();
 if(actor!==TEACHER||!request||request.status!=='pending'||!['approved','rejected'].includes(decision)||!note||note.length>200)throw Error('Invalid demo review');
 if(decision==='approved'){
  const result=eligibility(state,request.student,request.category,request.points);
  if(result.status!=='pending-teacher-review'||result.cost!==request.cost)throw Error('Request is no longer eligible at current policy');
 }
 return {...state,requests:state.requests.map(r=>r.id===id?{...r,status:decision,reason:note,reviewer:actor}:r)};
}
