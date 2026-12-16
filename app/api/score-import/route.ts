import {getApps,initializeApp} from 'firebase-admin/app';
import {headers} from 'next/headers';
import {handleSyntheticImport,handleProductionImport} from '../../../lib/v1-score-import-auth-emulator';
import {productionImportEnabled,productionImportRequestAllowed,productionImportApp} from '../../../lib/v1-score-import-production';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const unavailable=()=>Response.json({error:'disabled'},{status:503,headers:{'Cache-Control':'no-store'}});
export async function POST(request:Request){
 // The hosted path is disabled unless every independent release gate is set.
 if(process.env.NODE_ENV==='production'||process.env.VERCEL==='1'){
  if(!productionImportEnabled(process.env)||!productionImportRequestAllowed(request))return unavailable();
  try{return await handleProductionImport(productionImportApp(async()=>{
   const token=(await headers()).get('x-vercel-oidc-token');
   if(!token)throw Error('import runtime token unavailable');
   return token;
  }),request);}catch{return unavailable();}
 }
 // Local synthetic path remains isolated and unchanged.
 if(process.env.NODE_ENV!=='development'||process.env.VERCEL==='1'||
    process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='emulator'||
    process.env.NEXT_PUBLIC_V1_SCORE_IMPORT_EMULATOR_ENABLED!=='true'||
    process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED!=='true'||
    process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||
    process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'){
  if(process.env.NODE_ENV==='development'&&process.env.VERCEL!=='1'&&process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED==='true')console.warn('V1_IMPORT_QA_GATE environment',JSON.stringify({mode:process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE==='emulator',publicFlag:process.env.NEXT_PUBLIC_V1_SCORE_IMPORT_EMULATOR_ENABLED==='true',firestore:process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080',auth:process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099'}));
  return unavailable();
 }
 // Next may normalize the internal Request URL to localhost. Require the
 // actual Host and browser Origin to be the exact loopback listener, too.
 const url=new URL(request.url),origin=request.headers.get('origin'),host=request.headers.get('host');
 if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.port!=='3100'||
    host!=='127.0.0.1:3100'||(origin!==null&&origin!=='http://127.0.0.1:3100')){
  console.warn('V1_IMPORT_QA_GATE request-origin');
  return unavailable();
 }
 try{
  const name='gradeflow-v1-import-local';
  const app=getApps().find(a=>a.name===name)??initializeApp({projectId:'demo-gradeflow'},name);
  return await handleSyntheticImport(app,request,'demo-gradeflow',true);
 }catch(e){console.warn('V1_IMPORT_QA_GATE initialize',e instanceof Error?e.name:'unknown');return unavailable();}
}
