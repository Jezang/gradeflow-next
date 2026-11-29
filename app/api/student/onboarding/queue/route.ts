import {studentAdminServices,studentServerEnabled} from '../../../../../lib/student-admin-sdk';
import {authorizeStudentAdmin} from '../../../../../lib/student-admin-authorization';
import {parseStudentBatch} from '../../../../../lib/student-batch-provision';
import {queueStudentOnboarding} from '../../../../../lib/student-onboarding-queue';

export const runtime='nodejs';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

// Disabled by default. This draft only queues records and cannot activate accounts.
export async function POST(request:Request){
 if(!studentServerEnabled()||process.env.STUDENT_ONBOARDING_QUEUE_ENABLED!=='true')return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
  const {auth,db}=studentAdminServices();
  const actor=await authorizeStudentAdmin(auth,token);
  if(!actor)return json({error:'Forbidden'},403);
  const gate=await db.doc('portalConfig/student').get();
  if(gate.get('enabled')!==true)return json({error:'Unavailable'},503);
  const reader=request.body?.getReader();
  if(!reader)return json({error:'Invalid request'},400);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let body='',bytes=0;
  try{
   while(true){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>4096)return json({error:'Invalid request'},400);
    body+=decoder.decode(value,{stream:true});
   }
   body+=decoder.decode();
  }finally{await reader.cancel().catch(()=>{});}
  let input:unknown;
  try{input=JSON.parse(body)}catch{return json({error:'Invalid request'},400)}
  const ids=input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===1
    ?parseStudentBatch((input as Record<string,unknown>).studentIds):null;
  if(!ids)return json({error:'Invalid student list'},400);
  const results=[];
  for(const studentId of ids){
   try{results.push({studentId,status:await queueStudentOnboarding(db,studentId,actor)})}
   catch{results.push({studentId,status:'needs-review'})}
  }
  return json({results});
 }catch{return json({error:'Unavailable'},503)}
}
