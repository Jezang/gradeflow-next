// Synthetic evidence only. Achievements are independent of grades, wallet purchases and avatar ownership.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
export const ACHIEVEMENTS=[
 {id:'first-step',title:'First Sakura Step',description:'ส่งงานอย่างน้อย 1 งาน',kind:'flower'},
 {id:'steady-effort',title:'Steady Effort',description:'ส่งงานครบอย่างน้อย 3 งาน จากงานที่มอบหมายทั้งหมด',kind:'medal'},
 {id:'learning-reflection',title:'Learning Reflection',description:'ทำกิจกรรมสะท้อนการเรียนรู้ที่ครูตรวจรับอย่างน้อย 1 ครั้ง',kind:'star'},
 {id:'helping-hand',title:'Helping Hand',description:'ช่วยเพื่อนผ่านกิจกรรมที่ครูตรวจรับอย่างน้อย 1 ครั้ง',kind:'heart'}
] as const;
export type AchievementEvidence={assigned:number;submitted:number;reflections:number;helping:number};
const FIXTURES:Readonly<Record<string,AchievementEvidence>>={
 'demo-1':{assigned:4,submitted:4,reflections:1,helping:0},
 'demo-2':{assigned:4,submitted:3,reflections:0,helping:1},
 'demo-3':{assigned:4,submitted:0,reflections:1,helping:0}
};
export function evaluateAchievements(e:AchievementEvidence){
 if(![e.assigned,e.submitted,e.reflections,e.helping].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=500)||e.submitted>e.assigned)throw Error('Invalid synthetic achievement evidence');
 const earned=[e.submitted>=1,e.assigned>=3&&e.submitted===e.assigned,e.reflections>=1,e.helping>=1];
 return ACHIEVEMENTS.map((a,i)=>({...a,earned:earned[i]}));
}
export function demoChampionsShowcase(student:string){
 if(!DEMO_IDS.some(id=>id===student))throw Error('Unknown demo student');
 const badges=evaluateAchievements(FIXTURES[student]);
 return {badges,earnedCount:badges.filter(b=>b.earned).length,writeStatus:'not-written' as const};
}
