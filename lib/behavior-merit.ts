// Pure simulation. Never writes grades, rewards, or attendance.
export const MERIT_REASONS=[
 {id:'participation',label:'มีส่วนร่วมในการเรียน',merit:10,behaviorQuarter:2},
 {id:'answer',label:'ตอบคำถาม / แสดงความคิดเห็น',merit:5,behaviorQuarter:1},
 {id:'help',label:'ช่วยเหลือเพื่อน',merit:10,behaviorQuarter:2},
 {id:'extra',label:'ทำกิจกรรมเสริมการเรียนรู้',merit:20,behaviorQuarter:4},
 {id:'responsibility',label:'ความรับผิดชอบ',merit:10,behaviorQuarter:2},
 {id:'alternative',label:'กิจกรรมทดแทนที่ครูอนุมัติ',merit:10,behaviorQuarter:2}
] as const;
export type ReasonId=typeof MERIT_REASONS[number]['id'];
export type Earn={id:string;day:string;reason:ReasonId};
export type Policy={dailyMeritCap:number;termBehaviorQuarterCap:number;meritPerPoint:number;exchangePointCap:number;category:'before'|'after';categoryAvailableQuarter:number};
export const DEFAULT_POLICY:Policy={dailyMeritCap:40,termBehaviorQuarterCap:12,meritPerPoint:100,exchangePointCap:3,category:'before',categoryAvailableQuarter:12};
export function validPolicy(p:Policy){
 return (p.category==='before'||p.category==='after')&&[p.dailyMeritCap,p.termBehaviorQuarterCap,p.meritPerPoint,p.exchangePointCap,p.categoryAvailableQuarter].every(Number.isSafeInteger)&&p.dailyMeritCap>=0&&p.dailyMeritCap<=1000&&p.termBehaviorQuarterCap>=0&&p.termBehaviorQuarterCap<=120&&p.meritPerPoint>0&&p.meritPerPoint<=10000&&p.exchangePointCap>=0&&p.exchangePointCap<=30&&p.categoryAvailableQuarter>=0&&p.categoryAvailableQuarter<=120;
}
function validDay(day:string){return /^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(Date.parse(day+'T00:00:00Z')).toISOString().slice(0,10)===day}
export function simulateMerit(p:Policy,events:readonly Earn[],requestedPoints:number){
 if(!validPolicy(p)||!Number.isSafeInteger(requestedPoints)||requestedPoints<0||events.length>500)throw Error('เกณฑ์ไม่ถูกต้อง');
 const seen=new Set<string>(),daily=new Map<string,number>();
 let merit=0,quarter=0;
 const ledger=events.map(e=>{
  if(typeof e.id!=='string'||!e.id||seen.has(e.id)||!validDay(e.day))throw Error('รายการซ้ำหรือวันที่ไม่ถูกต้อง');
  seen.add(e.id);
  const reason=MERIT_REASONS.find(r=>r.id===e.reason);if(!reason)throw Error('ไม่พบเหตุผล');
  const earned=Math.max(0,Math.min(reason.merit,p.dailyMeritCap-(daily.get(e.day)??0)));
  const behavior=Math.max(0,Math.min(reason.behaviorQuarter,p.termBehaviorQuarterCap-quarter,p.categoryAvailableQuarter-quarter));
  merit+=earned;quarter+=behavior;daily.set(e.day,(daily.get(e.day)??0)+earned);
  return {...e,earned,behaviorQuarter:behavior};
 });
 const maxExchange=Math.max(0,Math.min(Math.floor(merit/p.meritPerPoint),p.exchangePointCap,Math.floor((p.categoryAvailableQuarter-quarter)/4)));
 const eligible=requestedPoints<=maxExchange;
 // Proposal only. Points are not spent until an authorized future workflow approves.
 return {ledger,merit,behaviorPoints:quarter/4,maxExchange,requestedPoints,eligible,cost:eligible?requestedPoints*p.meritPerPoint:null,proposedTotal:eligible?quarter/4+requestedPoints:null,category:p.category};
}
