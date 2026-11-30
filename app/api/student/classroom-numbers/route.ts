import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {staffGradeLookupEnabled} from '../../../../lib/student-staff-results';
import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';
import {classroomNumbers} from '../../../../lib/classroom-numbering-server';
import {parseClassroomNumbers,validClassroomId} from '../../../../lib/classroom-numbering';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function run(request:Request,write:boolean){
 if(!staffGradeLookupEnabled(process.env))return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token)return json({error:'Forbidden'},403);
 const stream=request.body?.getReader();if(!stream)return json({error:'Invalid request'},400);
 let raw='',size=0,body;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>180000)return json({error:'Invalid request'},400);raw+=decoder.decode(value,{stream:true})}body=JSON.parse(raw+decoder.decode())}catch{return json({error:'Invalid request'},400)}finally{await stream.cancel().catch(()=>{})}
 if(!validClassroomId(body?.courseId))return json({error:'Invalid request'},400);
 const changes=write?parseClassroomNumbers(body.numbers):undefined,expected=write?parseClassroomNumbers(body.expected):undefined;
 if(write&&(!changes||!expected))return json({error:'Invalid request'},400);
 try{const {auth,db}=staffGradeAdminServices();const uid=write?await authorizeStudentAdmin(auth,token):(await auth.verifyIdToken(token,true).catch(()=>null))?.uid;if(!uid)return json({error:'Forbidden'},403);const result=await classroomNumbers(db,uid,body.courseId,changes??undefined,expected??undefined);return json(result.body,result.status)}catch{return json({error:'Unavailable'},503)}
}
export const POST=(request:Request)=>run(request,false);
export const PUT=(request:Request)=>run(request,true);
