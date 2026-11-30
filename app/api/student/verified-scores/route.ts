import {studentAdminServices,studentServerEnabled} from '../../../../lib/student-admin-sdk';
import {verifyStudentSignIn} from '../../../../lib/student-sign-in';
import {studentSignInBackend} from '../../../../lib/student-sign-in-server';
import {validStudentPassword} from '../../../../lib/student-login-identity';
import {readVerifiedStudentScores} from '../../../../lib/student-verified-scores';
import {viewingWindowPath,viewingWindowStatus} from '../../../../lib/student-viewing-window';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
async function readBody(request:Request):Promise<unknown>{
 const stream=request.body?.getReader();if(!stream)throw Error();
 const decoder=new TextDecoder('utf-8',{fatal:true});let body='',bytes=0;
 try{while(true){const {done,value}=await stream.read();if(done)break;bytes+=value.byteLength;if(bytes>4096)throw Error();body+=decoder.decode(value,{stream:true})}return JSON.parse(body+decoder.decode())}finally{await stream.cancel().catch(()=>{})}
}
export async function POST(request:Request){
 // Preview only. Never authorize real production grades from an unreviewed release.
 if(process.env.VERCEL_ENV!=='preview'||process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED!=='true'||!studentServerEnabled())return json({error:'Unavailable'},503);
 let body:unknown;try{body=await readBody(request)}catch{return json({error:'Invalid request'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);
 const {studentNumber,password}=body as Record<string,unknown>;
 if(typeof studentNumber!=='string'||typeof password!=='string'||!validStudentPassword(studentNumber,password))return json({error:'Invalid request'},400);
 try{
  const {auth,db}=studentAdminServices();
  if(viewingWindowStatus((await db.doc(viewingWindowPath).get()).data(),Date.now()).state!=='open')return json({error:'Closed'},403);
  const proof=await verifyStudentSignIn(studentSignInBackend(auth,db),body);
  if(proof.status!==200)return json({error:'Unable to verify'},proof.status);
  const result=await readVerifiedStudentScores(db,proof.verifier);
  return result?json(result):json({error:'Unavailable'},403);
 }catch{return json({error:'Unavailable'},503)}
}
