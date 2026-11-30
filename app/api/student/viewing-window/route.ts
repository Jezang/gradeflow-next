import {randomBytes} from 'node:crypto';
import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {staffGradeLookupEnabled} from '../../../../lib/student-staff-results';
import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';
import {parseViewingWindow,viewingWindowStatus,viewingWindowPath} from '../../../../lib/student-viewing-window';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const enabled=()=>process.env.NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED==='true'&&staffGradeLookupEnabled(process.env);
export async function GET(){
 if(!enabled())return json({error:'Unavailable'},503);
 try{const {db}=staffGradeAdminServices();const row=await db.doc(viewingWindowPath).get();return json(viewingWindowStatus(row.data(),Date.now()));}catch{return json({error:'Unavailable'},503);}
}
export async function PUT(request:Request){
 if(!enabled())return json({error:'Unavailable'},503);
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
  const {auth,db}=staffGradeAdminServices();const uid=await authorizeStudentAdmin(auth,token);
  if(!uid)return json({error:'Forbidden'},403);
  const input=await request.json().catch(()=>null);const window=input?.action==='schedule'?parseViewingWindow(input):null;
  if(input?.action!=='close'&&(!window||window.closesAt<=Date.now()))return json({error:'Invalid window'},400);
  const applied=await db.runTransaction(async tx=>{
   const profile=await tx.get(db.doc('profiles/'+uid));
   if(profile.get('active')!==true||!['admin','super_admin'].includes(profile.get('role')))return false;
   tx.set(db.doc(viewingWindowPath),{...(window??{opensAt:null,closesAt:null}),version:randomBytes(16).toString('hex'),updatedBy:uid,updatedAt:new Date()});return true;
  });
  return applied?json(viewingWindowStatus(window,Date.now())):json({error:'Forbidden'},403);
 }catch{return json({error:'Unavailable'},503);}
}
