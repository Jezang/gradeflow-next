// Production import boundary. No ADC or existing Student Portal credential fallback.
// The dedicated identity is a proposed configuration, not a provisioned account.
import {cert,getApps,initializeApp,type App} from 'firebase-admin/app';
export const productionImportProject='gradeflow-next' as const;
export const productionImportOrigin='https://gradeflow-next.vercel.app';
export const productionImportPrincipal='gradeflow-score-import@gradeflow-next.iam.gserviceaccount.com';
const appName='gradeflow-v1-import-production';
const authorizedApps=new WeakSet<App>();
type Env=Record<string,string|undefined>;
export function productionImportEnabled(env:Env){
 return env.NODE_ENV==='production'&&env.VERCEL==='1'&&env.VERCEL_ENV==='production'&&
  env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE==='production'&&
  env.NEXT_PUBLIC_V1_SCORE_IMPORT_PRODUCTION_ENABLED==='true'&&
  env.V1_SCORE_IMPORT_PRODUCTION_ENABLED==='true'&&
  env.V1_SCORE_IMPORT_PRODUCTION_RELEASE_APPROVED==='true'&&
  env.V1_SCORE_IMPORT_PRODUCTION_BACKUP_READY==='true'&&
  env.V1_SCORE_IMPORT_PROJECT_ID===productionImportProject&&
  env.V1_SCORE_IMPORT_SERVICE_ACCOUNT===productionImportPrincipal&&
  env.FIRESTORE_EMULATOR_HOST===undefined&&env.FIREBASE_AUTH_EMULATOR_HOST===undefined;
}
export function productionImportRequestAllowed(request:Request){
 const url=new URL(request.url);
 return request.method==='POST'&&url.origin===productionImportOrigin&&
  url.pathname==='/api/score-import'&&url.search===''&&
  request.headers.get('host')==='gradeflow-next.vercel.app'&&
  request.headers.get('origin')===productionImportOrigin;
}
export function readDedicatedImportCredential(value:string|undefined){
 let p:unknown;
 try{p=JSON.parse(value??'');}catch{throw Error('import credential unavailable');}
 if(!p||typeof p!=='object'||Array.isArray(p))throw Error('import credential unavailable');
 const {type,project_id,client_email,private_key}=p as Record<string,unknown>;
 if(type!=='service_account'||project_id!==productionImportProject||client_email!==productionImportPrincipal||
    typeof private_key!=='string'||!private_key.startsWith('-----BEGIN PRIVATE KEY-----'))throw Error('import credential unavailable');
 return {projectId:productionImportProject,clientEmail:productionImportPrincipal,privateKey:private_key};
}
export function productionImportApp():App{
 if(!productionImportEnabled(process.env))throw Error('import disabled');
 // Dedicated JSON adapter only; no key is created here. Keyless is preferred
 // but must be validated separately against the actual hosted identity.
 const account=readDedicatedImportCredential(process.env.V1_SCORE_IMPORT_SERVICE_ACCOUNT_JSON);
 const existing=getApps().find(a=>a.name===appName);
 if(existing){if(!authorizedApps.has(existing)||existing.options.projectId!==productionImportProject)throw Error('import app mismatch');return existing;}
 const app=initializeApp({projectId:productionImportProject,credential:cert(account)},appName);
 authorizedApps.add(app);
 return app;
}
export function requireProductionImportApp(app:App){
 if(!productionImportEnabled(process.env)||app.name!==appName||app.options.projectId!==productionImportProject||!authorizedApps.has(app))throw Error('production import disabled');
}
export function productionImportIdentityAllowed(identity:{aud?:unknown;iss?:unknown;firebase?:{sign_in_provider?:unknown}}){
 return identity.aud===productionImportProject&&identity.iss==='https://securetoken.google.com/'+productionImportProject&&
  (identity.firebase?.sign_in_provider==='google.com'||identity.firebase?.sign_in_provider==='password');
}
