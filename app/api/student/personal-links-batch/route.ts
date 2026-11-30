import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {personalScoreLinksEnabled} from '../../../../lib/student-personal-link-policy';
import {issueClassroomPersonalLinks,listPersonalLinkCourses} from '../../../../lib/student-personal-link-batch';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
async function run(request:Request,issue:boolean){
 if(!personalScoreLinksEnabled(process.env)||process.env.NEXT_PUBLIC_STUDENT_PERSONAL_LINK_ENABLED!=='true')return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];if(!token)return json({error:'Forbidden'},403);
 let courseId:unknown;
 if(issue){const stream=request.body?.getReader();if(!stream)return json({error:'Invalid request'},400);let raw='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>1024)return json({error:'Invalid request'},400);raw+=decoder.decode(value,{stream:true})}courseId=JSON.parse(raw+decoder.decode()).courseId}catch{return json({error:'Invalid request'},400)}finally{await stream.cancel().catch(()=>{})}if(!validStudentProjectionId(courseId))return json({error:'Invalid request'},400)}
 try{
  const {auth,db}=staffGradeAdminServices();const identity=await auth.verifyIdToken(token,true).catch(()=>null);if(!identity)return json({error:'Forbidden'},403);
  if(!issue){const courses=await listPersonalLinkCourses(db,identity.uid);return courses?json({courses}):json({error:'Forbidden'},403)}
  const result=await issueClassroomPersonalLinks(db,identity.uid,courseId as string);return result?json(result):json({error:'Unable to issue'},403);
 }catch{return json({error:'Unavailable'},503)}
}
export const GET=(r:Request)=>run(r,false);
export const POST=(r:Request)=>run(r,true);
