import type {StudentWork} from './student-foundation';
export function sakuraMilestones(works:readonly StudentWork[]){
 const total=works.length,submitted=works.filter(w=>w.submitted).length;
 const graded=works.filter(w=>w.submitted&&w.score!==null).length;
 const ratio=total?submitted/total:0;
 return {total,submitted,graded,stage:total===0?'seed':ratio===1?'bloom':ratio>=.5?'blossom':ratio>0?'sprout':'seed',badges:[...(submitted>0?['first-submission']:[]),...(total>0&&submitted===total?['all-submitted']:[]),...(total>0&&graded===total?['all-graded']:[])]};
}


const dayMs = 86_400_000;
const bangkokOffset = 7 * 60 * 60 * 1000;
const dayNumber = (timestamp:number) => Math.floor((timestamp + bangkokOffset) / dayMs);

// Count recorded results within the selected term. A missing timestamp on any
// submitted result makes the weekly count and consecutive-day streak uncertain.
export function sakuraHistory<T extends {submitted:boolean;score:number|null;recordedAt?:number}>(works:readonly T[],now:number) {
 const today = dayNumber(now);
 const monday = today - ((today + 3) % 7 + 7) % 7;
 const submitted = works.filter(work => work.submitted);
 const dated = submitted.flatMap(work => {
  const at = work.recordedAt;
  return typeof at === 'number' && Number.isFinite(at) && at > 0 && at <= now ? [{work, at}] : [];
 });
 const recentGraded = dated.filter(({work}) => work.score !== null)
  .sort((a,b) => b.at - a.at).slice(0,3).map(({work}) => work);
 if (!works.length || dated.length !== submitted.length) return {weekly:null, streak:null, recentGraded};
 const days = new Set(dated.map(({at}) => dayNumber(at)));
 const weekly = dated.filter(({at}) => dayNumber(at) >= monday).length;
 let streak = 0;
 for (let day = days.has(today) ? today : today - 1; days.has(day); day--) streak++;
 return {weekly, streak, recentGraded};
}
