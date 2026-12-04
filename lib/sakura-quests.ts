import {type WorldState,worldLevel} from './student-world-demo.ts';
export const DAILY_MISSIONS=[
 {id:'review',label:'ทบทวนบทเรียน',coin:10,xp:10},
 {id:'plan',label:'วางแผนงานที่ต้องส่ง',coin:10,xp:10},
 {id:'reflect',label:'สะท้อนสิ่งที่ได้เรียนรู้',coin:15,xp:15},
] as const;
export const DEMO_DAYS=['2026-12-01','2026-12-02','2026-12-03'] as const;
export type DemoDay=typeof DEMO_DAYS[number];
export type DailyClaim={day:DemoDay;mission:string};
export function claimDailyDemo(state:WorldState,day:string,id:string):WorldState{
 const mission=DAILY_MISSIONS.find(m=>m.id===id);
 if(!mission||!DEMO_DAYS.some(d=>d===day)||state.dailyClaims.some(c=>c.day===day&&c.mission===id))return state;
 return {...state,coin:state.coin+mission.coin,xp:state.xp+mission.xp,dailyClaims:[...state.dailyClaims,{day:day as DemoDay,mission:id}]};
}
// Only synthetic counts in this phase. No identities, attendance, ranks, or per-person status.
export function questAggregate(completed:number,total:number){
 if(!Number.isSafeInteger(completed)||!Number.isSafeInteger(total)||total<10||total>500||completed<0||completed>total)return null;
 // Deliberately expose broad progress bands, not exact counts or complement.
 const pct=completed/total;
 return {band:pct===1?'complete':pct>=.75?'near':pct>=.5?'half':pct>=.25?'growing':'start',progress:pct===1?100:Math.floor(pct*4)*25};
}
export const DEMO_QUEST={title:'ช่วยกันสร้างนิสัยส่งงาน',description:'ฝึกวางแผนและส่งงานตามเป้าหมายของห้อง',completed:24,total:40};
export function personalYearbook(state:WorldState){
 return {level:worldLevel(state.xp),xp:state.xp,activities:state.claimed.length+state.dailyClaims.length,days:new Set(state.dailyClaims.map(c=>c.day)).size,items:state.owned.length};
}
