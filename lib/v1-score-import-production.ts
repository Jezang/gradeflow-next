// Production import boundary. No ADC or existing Student Portal credential fallback.
// The dedicated identity is a proposed configuration, not a provisioned account.
import {getApps,initializeApp,type App} from 'firebase-admin/app';
import type {Firestore} from '@google-cloud/firestore';
import {createImportOidcClients,importOidcConfig} from './v1-score-import-oidc.ts';
export const productionImportProject='gradeflow-next' as const;
export const productionImportOrigin='https://gradeflow-next.vercel.app';
export const productionImportPrincipal='gradeflow-score-import@gradeflow-next.iam.gserviceaccount.com';
const appName='gradeflow-v1-import-production';
const authorizedApps=new WeakMap<App,{db:Firestore;config:string}>();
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
  env.V1_SCORE_IMPORT_AUTH_MODE==='oidc'&&env.V1_SCORE_IMPORT_SERVICE_ACCOUNT_JSON===undefined&&
  env.FIRESTORE_EMULATOR_HOST===undefined&&env.FIREBASE_AUTH_EMULATOR_HOST===undefined;
}
export function productionImportRequestAllowed(request:Request){
 const url=new URL(request.url);
 return request.method==='POST'&&url.origin===productionImportOrigin&&
  url.pathname==='/api/score-import'&&url.search===''&&
  request.headers.get('host')==='gradeflow-next.vercel.app'&&
  request.headers.get('origin')===productionImportOrigin;
}
export function productionImportApp(fetchToken:()=>Promise<string>):App{
 if(!productionImportEnabled(process.env))throw Error('import disabled');
 const config=importOidcConfig(process.env),signature=JSON.stringify(config);
 const existing=getApps().find(a=>a.name===appName);
 if(existing){if(authorizedApps.get(existing)?.config!==signature||existing.options.projectId!==productionImportProject)throw Error('import app mismatch');return existing;}
 const {credential,db}=createImportOidcClients(config,fetchToken);
 const app=initializeApp({projectId:productionImportProject,credential,serviceAccountId:productionImportPrincipal},appName);
 authorizedApps.set(app,{db,config:signature});
 return app;
}
export function requireProductionImportApp(app:App){
 if(!productionImportEnabled(process.env)||app.name!==appName||app.options.projectId!==productionImportProject||!authorizedApps.has(app))throw Error('production import disabled');
 if(authorizedApps.get(app)?.config!==JSON.stringify(importOidcConfig(process.env)))throw Error('production import configuration changed');
}
export function productionImportFirestore(app:App):Firestore{
 requireProductionImportApp(app);
 return authorizedApps.get(app)!.db;
}
export function productionImportIdentityAllowed(identity:{aud?:unknown;iss?:unknown;firebase?:{sign_in_provider?:unknown}}){
 return identity.aud===productionImportProject&&identity.iss==='https://securetoken.google.com/'+productionImportProject&&
  (identity.firebase?.sign_in_provider==='google.com'||identity.firebase?.sign_in_provider==='password');
}
