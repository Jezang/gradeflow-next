import {studentAdminServices,studentServerEnabled} from '../../../../../lib/student-admin-sdk';
import {authorizeStudentAdmin} from '../../../../../lib/student-admin-authorization';
import {issueStudentActivation} from '../../../../../lib/student-activation-issue';

export const runtime='nodejs';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request:Request){
 if(!studentServerEnabled()||process.env.STUDENT_ONBOARDING_ACTIVATION_ENABLED!=='true')return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
  const {auth,db}=studentAdminServices();
  const actor=await authorizeStudentAdmin(auth,token);
  if(!actor)return json({error:'Forbidden'},403);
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
  const id=(input as Record<string,unknown>).studentId;
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return json({error:'Invalid request'},400);
  try{return json(await issueStudentActivation(db,id,actor))}
  catch{return json({error:'Activation unavailable'},409)}
 }catch{return json({error:'Unavailable'},503)}
}
