import {studentAdminServices,studentServerEnabled} from '../../../../../lib/student-admin-sdk';
import {activatePendingStudent} from '../../../../../lib/student-activation-redeem';
import {parseStudentActivation} from '../../../../../lib/student-activation';

export const runtime='nodejs';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function POST(request:Request){
 if(!studentServerEnabled()||process.env.STUDENT_ONBOARDING_ACTIVATION_ENABLED!=='true'||
    process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED!=='true')return json({error:'Unavailable'},503);
 const reader=request.body?.getReader();
 if(!reader)return json({error:'Invalid request'},400);
 try{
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
  if(!parseStudentActivation(input))return json({error:'Invalid request'},400);
  const {auth,db}=studentAdminServices();
  const result=await activatePendingStudent(auth,db,input);
  if(result==='activated')return json({ok:true});
  if(result==='limited')return json({error:'Try again later'},429);
  if(result==='needs-review')return json({error:'Activation unavailable'},503);
  return json({error:'Activation failed'},403);
 }catch{return json({error:'Unavailable'},503)}
}
