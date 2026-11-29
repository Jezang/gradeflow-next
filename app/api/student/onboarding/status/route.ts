import {studentAdminServices,studentServerEnabled} from '../../../../../lib/student-admin-sdk';
import {authorizeStudentAdmin} from '../../../../../lib/student-admin-authorization';
import {readOnboardingStatus} from '../../../../../lib/student-onboarding-status';

export const runtime='nodejs';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request:Request){
 if(!studentServerEnabled()||process.env.STUDENT_ONBOARDING_ACTIVATION_ENABLED!=='true')return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
  const {auth,db}=studentAdminServices();
  if(!await authorizeStudentAdmin(auth,token))return json({error:'Forbidden'},403);
  const reader=request.body?.getReader();
  if(!reader)return json({error:'Invalid request'},400);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let body='',bytes=0;
  try{
   while(true){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>2048)return json({error:'Invalid request'},400);
    body+=decoder.decode(value,{stream:true});
   }
   body+=decoder.decode();
  }finally{await reader.cancel().catch(()=>{});}
  let input:unknown;
  try{input=JSON.parse(body)}catch{return json({error:'Invalid request'},400)}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1)return json({error:'Invalid request'},400);
  const studentId=(input as Record<string,unknown>).studentId;
  if(typeof studentId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(studentId))return json({error:'Invalid request'},400);
  return json({studentId,status:await readOnboardingStatus(db,studentId)});
 }catch{return json({error:'Unavailable'},503)}
}
