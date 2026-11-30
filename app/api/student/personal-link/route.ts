import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {personalScoreLinksEnabled} from '../../../../lib/student-personal-link-policy';
import {changePersonalLink,readPersonalLink,validPersonalLink} from '../../../../lib/student-personal-link';
import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const enabled=()=>personalScoreLinksEnabled(process.env)&&process.env.NEXT_PUBLIC_STUDENT_PERSONAL_LINK_ENABLED==='true';
async function body(request:Request):Promise<Record<string,unknown>|null>{
 const stream=request.body?.getReader();if(!stream)return null;
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
 try{while(true){const {done,value}=await stream.read();if(done)break;bytes+=value.byteLength;if(bytes>4096)return null;text+=decoder.decode(value,{stream:true})}const b=JSON.parse(text+decoder.decode());return b&&typeof b==='object'&&!Array.isArray(b)?b:null}catch{return null}finally{await stream.cancel().catch(()=>{})}
}
export async function PUT(request:Request){
 if(!enabled())return json({error:'Unavailable'},503);
 const bearer=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];if(!bearer)return json({error:'Forbidden'},403);
 const input=await body(request);
 if(typeof input?.studentNumber!=='string'||! /^[0-9]{1,32}$/.test(input.studentNumber)||(input.action!=='issue'&&input.action!=='revoke'))return json({error:'Invalid request'},400);
 try{const {auth,db}=staffGradeAdminServices();const uid=await authorizeStudentAdmin(auth,bearer);if(!uid)return json({error:'Forbidden'},403);const result=await changePersonalLink(db,uid,input.studentNumber,input.action);return result?json(result):json({error:'Unavailable'},403)}catch{return json({error:'Unavailable'},503)}
}
export async function POST(request:Request){
 if(!enabled())return json({error:'Unavailable'},503);
 const input=await body(request);if(!validPersonalLink(input?.token)||(input.termId!==undefined&&!validStudentProjectionId(input.termId))||(input.statusOnly!==undefined&&typeof input.statusOnly!=='boolean')||(input.statusOnly===true&&input.termId!==undefined))return json({error:'Invalid request'},400);
 try{const {db}=staffGradeAdminServices();const result=await readPersonalLink(db,input.token,input.termId,Date.now,input.statusOnly===true);return result?json(result):json({error:'Unavailable'},403)}catch{return json({error:'Unavailable'},503)}
}
