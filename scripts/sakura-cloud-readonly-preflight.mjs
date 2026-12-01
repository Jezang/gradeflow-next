// Operator-only read-only staging check. Never run in a deployed function.
import {pathToFileURL} from 'node:url';
import {GoogleAuth} from 'google-auth-library';
import {selectFirebaseWebConfig} from '../lib/firebase-environment.ts';
export function cloudPreflightPlan(env){
 if(env.VERCEL==='1'||env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST||env.GRADEFLOW_STAGING_CLOUD_READONLY!=='true')throw Error('Explicit local cloud read-only opt-in required');
 const config=selectFirebaseWebConfig('preview',{projectId:env.NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID,apiKey:env.NEXT_PUBLIC_STAGING_FIREBASE_API_KEY,authDomain:env.NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN,appId:env.NEXT_PUBLIC_STAGING_FIREBASE_APP_ID});
 if(env.GRADEFLOW_VERIFIED_STAGING_PROJECT_ID!==config.projectId)throw Error('Independently selected staging project must match');
 const project='projects/'+config.projectId,app=encodeURIComponent(config.appId);
 return {config,projectUrl:'https://firebase.googleapis.com/v1beta1/'+project,configUrl:'https://firebase.googleapis.com/v1beta1/'+project+'/webApps/'+app+'/config',gateUrl:'https://firestore.googleapis.com/v1/'+project+'/databases/(default)/documents/portalConfig/student?mask.fieldPaths=enabled'};
}
export async function verifyCloudStaging(env,readJson){
 const plan=cloudPreflightPlan(env),config=plan.config;
 const project=await readJson(plan.projectUrl);
 if(project?.projectId!==config.projectId||project.state!=='ACTIVE'||String(project.projectNumber)!==config.appId.split(':')[1])throw Error('Firebase project identity or state mismatch');
 const web=await readJson(plan.configUrl);
 for(const field of ['projectId','appId','apiKey','authDomain'])if(web?.[field]!==config[field])throw Error('Registered web app configuration mismatch');
 const gate=await readJson(plan.gateUrl);
 if(gate?.name!=='projects/'+config.projectId+'/databases/(default)/documents/portalConfig/student'||gate.fields?.enabled?.booleanValue!==false)throw Error('Student Portal gate must be explicitly false');
 return {projectVerified:true,webAppVerified:true,portalClosed:true,operation:'GET only',deploymentAuthorized:false};
}
async function main(){
 cloudPreflightPlan(process.env); // Reject invalid targets before resolving credentials.
 const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']});
 const client=await auth.getClient();
 const result=await verifyCloudStaging(process.env,async url=>{
  const response=await client.request({url,method:'GET',timeout:15000,maxRedirects:0,retry:false});
  return response.data;
 });
 console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main().catch(()=>{console.error('Cloud preflight blocked. Verify local authorization, staging identity, registered web configuration and explicitly closed portal. No writes attempted.');process.exitCode=1});
}
