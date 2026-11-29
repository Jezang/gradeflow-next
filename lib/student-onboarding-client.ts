import type {User} from 'firebase/auth';

export const onboardingQueueUiEnabled=process.env.NEXT_PUBLIC_STUDENT_ONBOARDING_QUEUE_ENABLED==='true';
type QueueStatus='queued'|'already-queued'|'existing-account'|'needs-review';
export type QueueResult={studentId:string;status:QueueStatus};
const validStatus=(v:unknown):v is QueueStatus=>v==='queued'||v==='already-queued'||v==='existing-account'||v==='needs-review';

export async function queueRosterAccounts(ids:readonly string[],user:Pick<User,'getIdToken'>,isCurrent:()=>boolean,send:typeof fetch=fetch):Promise<QueueResult[]>{
 const unique=[...new Set(ids)];
 const results:QueueResult[]=[];
 for(let i=0;i<unique.length;i+=10){
  const batch=unique.slice(i,i+10);
  const review=()=>batch.map(studentId=>({studentId,status:'needs-review' as const}));
  try{
   if(!isCurrent()||batch.some(id=>!/^[0-9]{1,32}$/.test(id))){results.push(...review());continue}
   const token=await user.getIdToken();
   if(!isCurrent()){results.push(...review());continue}
   const response=await send('/api/student/onboarding/queue',{
    method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({studentIds:batch}),signal:AbortSignal.timeout(30000),
   });
   if(!response.ok||!isCurrent()){results.push(...review());continue}
   const payload=await response.json();
   if(!isCurrent()||!Array.isArray(payload?.results)||payload.results.length!==batch.length){
    results.push(...review());continue
   }
   const verified:QueueResult[]=[];
   for(const studentId of batch){
    const matches=payload.results.filter((item:unknown)=>item&&typeof item==='object'&&(item as QueueResult).studentId===studentId);
    if(matches.length!==1||!validStatus(matches[0].status))break;
    verified.push({studentId,status:matches[0].status});
   }
   results.push(...(verified.length===batch.length?verified:review()));
  }catch{results.push(...review())}
 }
 return results;
}

export function summarizeRosterQueue(results:readonly QueueResult[]){
 return {
  pending:results.filter(row=>row.status==='queued'||row.status==='already-queued').length,
  existing:results.filter(row=>row.status==='existing-account').length,
  review:results.filter(row=>row.status==='needs-review').map(row=>row.studentId),
 };
}
