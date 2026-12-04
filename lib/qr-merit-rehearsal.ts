// Synthetic QR check-in and merit preview only. Not a real authentication or QR security boundary.
import {classSessionKey,attendanceMeritPreview} from './class-attendance.ts';
export const DEMO_ROOM='DEMO-ENGLISH';
export const DEMO_IDS=['demo-1','demo-2','demo-3'] as const;
export type DemoSession={room:string;date:string;period:string;nonce:string;opensAt:number;lateAt:number;closesAt:number};
export const DEMO_QR_SESSION:Readonly<DemoSession>={room:DEMO_ROOM,date:'2026-12-01',period:'2',nonce:'demo-nonce-01',opensAt:1000,lateAt:2000,closesAt:3000};
export type DemoCheckin={id:string;session:string;student:string;at:number;status:'present'|'late'};
export function sessionId(s:DemoSession){
 const key=classSessionKey(s.date,s.period);
 if(s.room!==DEMO_ROOM||!key||!/^[a-zA-Z0-9-]{8,64}$/.test(s.nonce)||![s.opensAt,s.lateAt,s.closesAt].every(Number.isSafeInteger)||s.opensAt>=s.lateAt||s.lateAt>=s.closesAt)throw Error('Invalid demo session');
 return s.room+':'+key;
}
export function demoQr(s:DemoSession){return 'gradeflow-demo:'+sessionId(s)+':'+s.nonce}
export function checkIn(s:DemoSession,token:string,student:string,now:number,existing:readonly DemoCheckin[]){
 const session=sessionId(s);
 if(token!==demoQr(s)||!DEMO_IDS.some(id=>id===student)||!Number.isSafeInteger(now)||now<s.opensAt||now>=s.closesAt)throw Error('Invalid or expired demo check-in');
 const id=session+':'+student;
 if(existing.some(e=>e.id===id||e.session===session&&e.student===student))throw Error('Duplicate demo check-in');
 const mark:DemoCheckin={id,session,student,at:now,status:now<s.lateAt?'present':'late'};
 return [...existing,mark];
}
export function previewWallet(student:string,marks:readonly DemoCheckin[],present:number,late:number){
 if(!DEMO_IDS.some(id=>id===student)||attendanceMeritPreview('present',present,late)===null||marks.length>180)throw Error('Invalid demo wallet');
 const seen=new Set<string>();
 const ledger=marks.filter(m=>m.student===student).map(m=>{
  if(m.id!==m.session+':'+m.student||seen.has(m.session)||!m.session.startsWith(DEMO_ROOM+':')||!Number.isSafeInteger(m.at)||!['present','late'].includes(m.status))throw Error('Invalid or duplicate wallet event');
  seen.add(m.session);return {...m,points:attendanceMeritPreview(m.status,present,late)!};
 });
 return {kind:'synthetic-wallet' as const,writeStatus:'not-written' as const,ledger,balance:ledger.reduce((sum,e)=>sum+e.points,0)};
}
export function previewExchange(balance:number,requested:number,rate:number,cap:number,available:number){
 if(![balance,requested,rate,cap,available].every(Number.isSafeInteger)||balance<0||requested<1||rate<1||cap<0||available<0)throw Error('Invalid demo exchange');
 const max=Math.min(Math.floor(balance/rate),cap,available);
 return {status:requested<=max?'pending-teacher-review' as const:'ineligible' as const,cost:requested<=max?requested*rate:null,max,writeStatus:'not-written' as const};
}
