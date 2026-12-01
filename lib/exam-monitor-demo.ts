// Synthetic teacher-monitor rehearsal. No identity or network source.
export type MonitorStatus='not-started'|'running'|'submitted'|'expired';
export type MonitorEvent={at:number;kind:'hidden'|'visible'|'offline'|'online'};
export type MonitorRow={id:string;no:number;name:string;status:MonitorStatus;answered:number;total:number;lastSeen:number|null;events:MonitorEvent[]};
export type MonitorFilter='all'|MonitorStatus|'review';
export const MONITOR_LABELS:Record<MonitorStatus,string>={'not-started':'ยังไม่เข้าสอบ',running:'กำลังสอบ',submitted:'ส่งแล้ว',expired:'หมดเวลา'};
const start=Date.UTC(2026,11,10,2,0);
export function demoMonitorRows():MonitorRow[]{return [
 {id:'demo-1',no:1,name:'นักเรียนจำลอง 1',status:'running',answered:12,total:20,lastSeen:start+60000,events:[]},
 {id:'demo-2',no:2,name:'นักเรียนจำลอง 2',status:'running',answered:8,total:20,lastSeen:start+45000,events:[{at:start+30000,kind:'hidden'},{at:start+45000,kind:'visible'}]},
 {id:'demo-3',no:3,name:'นักเรียนจำลอง 3',status:'submitted',answered:20,total:20,lastSeen:start+50000,events:[]},
 {id:'demo-4',no:4,name:'นักเรียนจำลอง 4',status:'not-started',answered:0,total:20,lastSeen:null,events:[]},
 {id:'demo-5',no:5,name:'นักเรียนจำลอง 5',status:'expired',answered:15,total:20,lastSeen:start+60000,events:[{at:start+30000,kind:'offline'}]},
 ]};
export function reviewSignals(row:MonitorRow){return row.events.filter(e=>e.kind==='hidden'||e.kind==='offline').length}
export function monitorSummary(rows:readonly MonitorRow[]){
 const counts={total:rows.length,'not-started':0,running:0,submitted:0,expired:0,review:0};
 for(const row of rows){counts[row.status]++;if(reviewSignals(row)>0)counts.review++}
 return counts;
}
export function filterMonitor(rows:readonly MonitorRow[],filter:MonitorFilter,search=''){
 const q=search.trim().toLowerCase();
 return rows.filter(row=>(filter==='all'||(filter==='review'?reviewSignals(row)>0:row.status===filter))&&(!q||[row.name,String(row.no)].some(v=>v.toLowerCase().includes(q)))).sort((a,b)=>a.no-b.no);
}
export function simulateMonitorStep(rows:readonly MonitorRow[]){
 return rows.map(row=>{
  if(row.status==='not-started')return {...row,status:'running' as const,lastSeen:start+90000};
  if(row.status!=='running')return row;
  const answered=Math.min(row.total,row.answered+4);
  return {...row,answered,status:answered===row.total?'submitted' as const:'running' as const,lastSeen:Math.max(row.lastSeen??start,start+90000)+1000};
 });
}
