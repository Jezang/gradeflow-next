import {getApps,initializeApp} from 'firebase-admin/app';
import {handleSyntheticImport} from '../../../lib/v1-score-import-auth-emulator';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const unavailable=()=>Response.json({error:'disabled'},{status:503,headers:{'Cache-Control':'no-store'}});
export async function POST(request:Request){
 // Hard deny all hosted and production runtimes; both flags default to off.
 // A production-capable identity is intentionally not configured pending IAM review.
 if(process.env.NODE_ENV!=='development'||process.env.VERCEL==='1'||
    process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='emulator'||
    process.env.NEXT_PUBLIC_V1_SCORE_IMPORT_EMULATOR_ENABLED!=='true'||
    process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED!=='true'||
    process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||
    process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')return unavailable();
 const url=new URL(request.url),origin=request.headers.get('origin');
 if(url.hostname!=='127.0.0.1'||(origin!==null&&origin!==url.origin))return unavailable();
 try{
  const name='gradeflow-v1-import-local';
  const app=getApps().find(a=>a.name===name)??initializeApp({projectId:'demo-gradeflow'},name);
  return await handleSyntheticImport(app,request,'demo-gradeflow',true);
 }catch{return unavailable();}
}
