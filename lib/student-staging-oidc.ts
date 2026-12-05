import {Firestore} from '@google-cloud/firestore';
import type {Credential} from 'firebase-admin/app';
import {ExternalAccountClient,GoogleAuth} from 'google-auth-library';

const stagingProject='radeflow-next-staging';
const stagingProjectNumber='560345656632';
const cloudScope='https://www.googleapis.com/auth/cloud-platform';
const wifId=/^[a-z0-9-]{4,32}$/;

export function stagingOidcConfig(env:NodeJS.ProcessEnv,projectId:string){
 const pool=env.STAGING_WIF_POOL_ID,provider=env.STAGING_WIF_PROVIDER_ID;
 const serviceAccountId=env.STAGING_WIF_SERVICE_ACCOUNT_EMAIL;
 if(projectId!==stagingProject||env.STAGING_FIREBASE_AUTH_MODE!=='oidc'||
    env.VERCEL!=='1'||env.VERCEL_ENV!=='preview'||!pool||!provider||
    !wifId.test(pool)||!wifId.test(provider)||
    !serviceAccountId||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]@radeflow-next-staging\.iam\.gserviceaccount\.com$/.test(serviceAccountId)||
    env.STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON||env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON){
  throw Error('Invalid Staging OIDC configuration');
 }
 return {
  audience:'//iam.googleapis.com/projects/'+stagingProjectNumber+'/locations/global/workloadIdentityPools/'+pool+'/providers/'+provider,
  serviceAccountId,
 };
}

// Firebase Auth and the Firestore client share the same explicit credential.
// The token supplier is called on demand, within the Function request context.
export function createStudentCloudClients(projectId:string,authClient:GoogleAuth){
 const credential:Credential={
  async getAccessToken(){
   const client=await authClient.getClient();
   const {token}=await client.getAccessToken();
   const expiry=client.credentials.expiry_date;
   const expiresIn=typeof expiry==='number'?Math.floor((expiry-Date.now())/1000):0;
   if(!token||!Number.isFinite(expiresIn)||expiresIn<=0)throw Error('Staging access token unavailable');
   return {access_token:token,expires_in:expiresIn};
  },
 };
 return {credential,db:new Firestore({projectId,auth:authClient,preferRest:true})};
}

export function createStagingOidcClients(projectId:string,env:NodeJS.ProcessEnv,subjectToken:()=>Promise<string>){
 const {audience,serviceAccountId}=stagingOidcConfig(env,projectId);
 const account=ExternalAccountClient.fromJSON({
  type:'external_account',
  audience,
  subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
  token_url:'https://sts.googleapis.com/v1/token',
  service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+serviceAccountId+':generateAccessToken',
  service_account_impersonation:{token_lifetime_seconds:600},
  scopes:[cloudScope],
  subject_token_supplier:{getSubjectToken:subjectToken},
 });
 if(!account)throw Error('Staging federation client unavailable');
 return {...createStudentCloudClients(projectId,new GoogleAuth({authClient:account,projectId,scopes:[cloudScope]})),serviceAccountId};
}
