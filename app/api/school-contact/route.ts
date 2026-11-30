import {staffGradeAdminServices} from '../../../lib/student-admin-sdk';
import {staffGradeLookupEnabled} from '../../../lib/student-staff-results';
import {publicContact,readContactSettings,saveContactSettings} from '../../../lib/sakura-contact-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export async function GET(){
 if(!staffGradeLookupEnabled(process.env))return json({error:'Unavailable'},503);
 try{const {db}=staffGradeAdminServices();return json({contact:await publicContact(db)})}catch{return json({error:'Unavailable'},503)}
}
async function input(request:Request){
 const reader=request.body?.getReader();if(!reader)return null;
 const decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)return null;raw+=decoder.decode(value,{stream:true})}const body=JSON.parse(raw+decoder.decode());return body&&typeof body==='object'&&!Array.isArray(body)?body:null}catch{return null}finally{await reader.cancel().catch(()=>{})}
}
async function authorized(request:Request,write:boolean){
 if(!staffGradeLookupEnabled(process.env))return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];if(!token)return json({error:'Authentication required'},401);
 try{
  const {auth,db}=staffGradeAdminServices();const identity=await auth.verifyIdToken(token,true).catch(()=>null);if(!identity)return json({error:'Forbidden'},403);
  if(!write){const result=await readContactSettings(db,identity.uid);return json(result.body,result.status)}
  const body=await input(request);
  if(!body||Object.keys(body).some(k=>!['contact','revision','repair'].includes(k))||typeof body.repair!=='boolean')return json({error:'Invalid request'},400);
  const result=await saveContactSettings(db,identity.uid,body.contact,body.revision,body.repair);
  return json(result.body,result.status);
 }catch{return json({error:'Unavailable'},503)}
}
export const POST=(request:Request)=>authorized(request,false);
export const PUT=(request:Request)=>authorized(request,true);
