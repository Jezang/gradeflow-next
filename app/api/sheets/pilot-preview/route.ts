import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {livePreviewEnabled,readPilotSpreadsheet} from '../../../../lib/sheet-live-server';
import {firebaseMode} from '../../../../lib/firebase-target';
import {pilotBinding} from '../../../../lib/sheet-live-preview';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
export async function POST(request:Request){
 if(!livePreviewEnabled(process.env,firebaseMode))return json({error:'Pilot disabled'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];if(!token)return json({error:'Forbidden'},403);
 const reader=request.body?.getReader();if(!reader)return json({error:'Invalid'},400);
 let raw='',bytes=0,body;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>512)return json({error:'Invalid'},400);raw+=decoder.decode(value,{stream:true})}body=JSON.parse(raw+decoder.decode())}catch{return json({error:'Invalid'},400)}finally{await reader.cancel().catch(()=>{})}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||typeof body.courseId!=='string'||!/^[A-Za-z0-9_-]{1,60}$/.test(body.courseId))return json({error:'Invalid'},400);
 try{
  const {auth,db}=staffGradeAdminServices();const identity=await auth.verifyIdToken(token,true).catch(()=>null);if(!identity)return json({error:'Forbidden'},403);
  const authorized=async()=>{const [profile,course]=await db.getAll(db.doc('profiles/'+identity.uid),db.doc('teachingAssignments/'+body.courseId));return profile.get('active')===true&&profile.get('role')==='super_admin'&&course.get('active')===true};
  if(!await authorized())return json({error:'Forbidden'},403);
  const pilot=pilotBinding(process.env.SHEETS_PILOT_BINDING_JSON,body.courseId);if(!pilot)return json({error:'Pilot not configured for course'},403);
  const result=await readPilotSpreadsheet(pilot,process.env.SHEETS_PILOT_SERVICE_ACCOUNT_JSON);
  if(!await authorized()||!await auth.verifyIdToken(token,true).catch(()=>null))return json({error:'Forbidden'},403);
  return json(result);
 }catch{return json({error:'Pilot read unavailable'},503)}
}
