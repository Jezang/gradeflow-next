// Authenticated import boundary. Production uses a separate guarded app and exact origin.
import type {App} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {requireProductionImportApp,productionImportRequestAllowed,productionImportIdentityAllowed} from './v1-score-import-production.ts';
import {getFirestore} from 'firebase-admin/firestore';
import {syncPublishedStudentWork} from './student-auto-sync.ts';
import {commitServerImportEmulator,prepareImportJournal,recoverImportJournal,clearImportJournal,cancelStaleImportJournal,checkStaleImportOutcome,reconcileStaleImportJournal,markImportJournalSync,type ImportScope,type ServerImport,type ImportEmulatorProject,type ImportProject} from './v1-score-import-server-emulator.ts';

const limit=64*1024;
const keys=(v:unknown,expected:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(v)&&!/^__.*__$/.test(v);
const loopback=(host:string|undefined)=>{const m=/^127\.0\.0\.1:([1-9]\d{0,4})$/.exec(host??'');return !!m&&Number(m[1])<=65535};
function enabled(app:App,project:ImportEmulatorProject){
 return ['demo-gradeflow-import','demo-gradeflow'].includes(project)&&app.options.projectId===project&&loopback(process.env.FIRESTORE_EMULATOR_HOST)&&loopback(process.env.FIREBASE_AUTH_EMULATOR_HOST)&&process.env.VERCEL!=='1'&&process.env.NODE_ENV!=='production';
}
async function boundedJson(request:Request):Promise<unknown>{
 if(!request.body)throw Error('body required');
 const len=request.headers.get('content-length');
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>limit))throw Error('body size');
 const reader=request.body.getReader(),out=new Uint8Array(limit);let n=0;
 try{
  for(;;){const part=await reader.read();if(part.done)break;if(n+part.value.length>limit){await reader.cancel();throw Error('body size');}out.set(part.value,n);n+=part.value.length;}
 }finally{reader.releaseLock();}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out.subarray(0,n)));
}
function parse(input:unknown):ServerImport|null{
 if(!keys(input,['courseId','workId','roomId','subjectId','termId','maxScore','operationId','allowUpdates','rows']))return null;
 if(![input.courseId,input.workId,input.roomId,input.subjectId,input.termId,input.operationId].every(id)||typeof input.allowUpdates!=='boolean'||typeof input.maxScore!=='number'||!Number.isFinite(input.maxScore)||input.maxScore<=0||input.maxScore>1000||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>50)return null;
 const max=input.maxScore;
 const valid=(s:unknown)=>typeof s==='number'&&Number.isFinite(s)&&s>=0&&s<=max;
 for(const row of input.rows){
  if(!keys(row,['id','score','expected'])||!id(row.id)||!valid(row.score))return null;
  if(row.expected!==null){
   const p=row.expected;
   if(!input.allowUpdates||!keys(p,['submitted','score','auditId','updatedAt'])||typeof p.submitted!=='boolean'||!(p.score===null||valid(p.score))||(!p.submitted&&p.score!==null)||!(p.auditId===null||id(p.auditId))||!keys(p.updatedAt,['seconds','nanoseconds']))return null;
   const {seconds,nanoseconds}=p.updatedAt;
   if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||typeof nanoseconds!=='number'||!Number.isInteger(nanoseconds)||nanoseconds<0||nanoseconds>=1e9)return null;
  }
 }
 if(new Set(input.rows.map(r=>r.id)).size!==input.rows.length)return null;
 return input as unknown as ServerImport;
}
function parseScope(input:unknown):ImportScope|null{
 if(!keys(input,['courseId','workId','roomId','subjectId','termId','maxScore'])||
    ![input.courseId,input.workId,input.roomId,input.subjectId,input.termId].every(id)||
    typeof input.maxScore!=='number'||!Number.isFinite(input.maxScore)||input.maxScore<=0||input.maxScore>1000)return null;
 return input as unknown as ImportScope;
}
const response=(status:number,value:unknown)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export async function handleSyntheticImport(app:App,request:Request,project:ImportEmulatorProject='demo-gradeflow-import',sync=false):Promise<Response>{
 // Must be the same isolated project in both emulators; never uses a production credential.
 const requestUrl=new URL(request.url);
 const localRoute=project==='demo-gradeflow'&&requestUrl.protocol==='http:'&&requestUrl.hostname==='localhost'&&requestUrl.port==='3100'&&request.headers.get('host')==='127.0.0.1:3100';
 if(!enabled(app,project)||!(requestUrl.hostname==='127.0.0.1'||localRoute)){
  if(process.env.NODE_ENV!=='production'&&process.env.VERCEL!=='1'&&process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED==='true')console.warn('V1_IMPORT_QA_GATE handler');
  return response(503,{error:'disabled'});
 }
 return handleVerifiedImport(app,request,project,sync);
}
export async function handleProductionImport(app:App,request:Request):Promise<Response>{
 try{requireProductionImportApp(app);}catch{return response(503,{error:'disabled'});}
 if(!productionImportRequestAllowed(request))return response(503,{error:'disabled'});
 return handleVerifiedImport(app,request,'gradeflow-next',true);
}
async function handleVerifiedImport(app:App,request:Request,project:ImportProject,sync:boolean):Promise<Response>{
 if(request.method!=='POST')return response(405,{error:'method'});
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return response(415,{error:'content-type'});
 const token=/^Bearer ([^\s,]+)$/.exec(request.headers.get('authorization')??'')?.[1];
 if(!token||token.length>16384)return response(401,{error:'unauthorized'});
 let actor:string;
 try{
  const identity=await getAuth(app).verifyIdToken(token,true);
  if(!id(identity.uid)||identity.aud!==app.options.projectId||(project==='gradeflow-next'&&!productionImportIdentityAllowed(identity)))return response(401,{error:'unauthorized'});
  actor=identity.uid;
 }catch{return response(401,{error:'unauthorized'});}
 let body:unknown;
 try{body=await boundedJson(request);}catch{return response(400,{error:'invalid input'});}
 try{
  if(sync&&keys(body,['action','payload'])&&body.action==='prepare'){
   const prepared=parse(body.payload);if(!prepared)return response(400,{error:'invalid input'});
   return response(200,await prepareImportJournal(app,actor,prepared,project));
  }
  if(sync&&keys(body,['action','scope'])&&body.action==='pending'){
   const scope=parseScope(body.scope);if(!scope)return response(400,{error:'invalid scope'});
   return response(200,await recoverImportJournal(app,actor,scope,project));
  }
  if(sync&&keys(body,['action','scope','operationId'])&&(body.action==='check-stale'||body.action==='reconcile-stale')){
   const scope=parseScope(body.scope);if(!scope||!id(body.operationId))return response(400,{error:'invalid scope'});
   const result=body.action==='check-stale'?await checkStaleImportOutcome(app,actor,scope,body.operationId,project):await reconcileStaleImportJournal(app,actor,scope,body.operationId,project);
   return response(200,result);
  }
  if(sync&&keys(body,['action','scope','operationId'])&&body.action==='cancel-stale'){
   const scope=parseScope(body.scope);if(!scope||!id(body.operationId))return response(400,{error:'invalid scope'});
   return response(200,await cancelStaleImportJournal(app,actor,scope,body.operationId,project));
  }
  if(sync&&keys(body,['action','scope','operationId'])&&(body.action==='cancel'||body.action==='finish')){
   const scope=parseScope(body.scope);if(!scope||!id(body.operationId))return response(400,{error:'invalid scope'});
   return response(200,await clearImportJournal(app,actor,scope,body.operationId,body.action,project));
  }
  const input=parse(body);if(!input)return response(400,{error:'invalid input'});
  const result=await commitServerImportEmulator(app,actor,input,project,sync);
  let portalSync:'not-attempted'|'acknowledged'|'retry-needed'='not-attempted';
  if(sync){
   portalSync='acknowledged';
   try{
    const db=getFirestore(app);
    for(let i=0;i<input.rows.length;i+=12){
     const settled=await Promise.allSettled(input.rows.slice(i,i+12).map(r=>syncPublishedStudentWork(db,actor,input!.courseId,input!.workId,r.id)));
     if(settled.some(r=>r.status==='rejected'))portalSync='retry-needed';
    }
    if(portalSync==='acknowledged')await markImportJournalSync(app,actor,input,project);
   }catch{portalSync='retry-needed';}
  }
  return response(200,{...result,portalSync});
 }catch(e){
  const msg=e instanceof Error?e.message:'';
  if(['forbidden actor','inactive course teacher'].includes(msg))return response(403,{error:'forbidden'});
  if(['stale scope','stale record','inactive or unknown student','operation conflict','invalid existing record','invalid existing timestamp','pending operation','operation cancelled','invalid import'].includes(msg))return response(409,{error:'conflict'});
  if(process.env.NODE_ENV!=='production'&&process.env.VERCEL!=='1'&&process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED==='true'){
   const code=typeof e==='object'&&e!==null&&'code' in e?e.code:undefined;
   console.warn('V1_IMPORT_QA_TRANSACTION',e instanceof Error?e.name:'unknown',typeof code==='number'?code:typeof code==='string'&&/^[a-zA-Z0-9_/-]{1,60}$/.test(code)?code:'unspecified');
  }
  return response(503,{error:'unavailable; retry with the same operationId'});
 }
}
