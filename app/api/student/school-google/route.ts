import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {schoolGoogleEnabled,verifiedSchoolNumber,readSchoolGoogleResults} from '../../../../lib/student-school-google';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export async function POST(request:Request){
 if(!schoolGoogleEnabled(process.env)||process.env.NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED!=='true')return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];if(!token)return json({error:'Forbidden'},403);
 const reader=request.body?.getReader();if(!reader)return json({error:'Invalid request'},400);
 let raw='',bytes=0,body;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024)return json({error:'Invalid request'},400);raw+=decoder.decode(value,{stream:true})}body=JSON.parse(raw+decoder.decode())}catch{return json({error:'Invalid request'},400)}finally{await reader.cancel().catch(()=>{})}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['termId','statusOnly','ranksOnly'].includes(k))||(body.termId!==undefined&&!validStudentProjectionId(body.termId))||(body.statusOnly!==undefined&&typeof body.statusOnly!=='boolean')||(body.statusOnly===true&&body.termId!==undefined)||(body.ranksOnly!==undefined&&typeof body.ranksOnly!=='boolean')||(body.ranksOnly===true&&(body.statusOnly===true||body.termId===undefined)))return json({error:'Invalid request'},400);
 try{
  const {auth,db}=staffGradeAdminServices();const identity=await auth.verifyIdToken(token,true).catch(()=>null);if(!identity)return json({error:'Forbidden'},403);
  const user=await auth.getUser(identity.uid).catch(()=>null);if(!user)return json({error:'Forbidden'},403);
  const number=verifiedSchoolNumber(identity,user);if(!number)return json({error:'Forbidden'},403);
  const result=await readSchoolGoogleResults(db,number,body.termId,body.statusOnly===true,Date.now,body.ranksOnly===true);
  return result?json(result):json({error:'Forbidden or outside viewing window'},403);
 }catch{return json({error:'Unavailable'},503)}
}
