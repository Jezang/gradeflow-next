// Dedicated V1.1 import federation. Configuration/claim checks are not
// signature verification; Google STS and WIF enforce cryptographic trust.
import {Firestore} from '@google-cloud/firestore';
import {ExternalAccountClient,GoogleAuth} from 'google-auth-library';
import type {Credential} from 'firebase-admin/app';
type Env=Record<string,string|undefined>;
const project='gradeflow-next',projectNumber='735094755594';
const principal='gradeflow-score-import@gradeflow-next.iam.gserviceaccount.com';
const cloudScope='https://www.googleapis.com/auth/cloud-platform';
export function importOidcConfig(env:Env){
 const issuer=env.V1_SCORE_IMPORT_OIDC_ISSUER,audience=env.V1_SCORE_IMPORT_OIDC_AUDIENCE;
 const ownerId=env.V1_SCORE_IMPORT_OIDC_OWNER_ID,projectId=env.V1_SCORE_IMPORT_OIDC_PROJECT_ID;
 const team=issuer?.match(/^https:\/\/oidc\.vercel\.com\/([a-z0-9-]+)$/)?.[1];
 if(env.NODE_ENV!=='production'||env.VERCEL!=='1'||env.VERCEL_ENV!=='production'||
    env.V1_SCORE_IMPORT_AUTH_MODE!=='oidc'||env.V1_SCORE_IMPORT_PROJECT_ID!==project||
    env.V1_SCORE_IMPORT_SERVICE_ACCOUNT!==principal||env.V1_SCORE_IMPORT_WIF_PROJECT_NUMBER!==projectNumber||
    env.V1_SCORE_IMPORT_WIF_POOL_ID!=='gradeflow-vercel-import'||env.V1_SCORE_IMPORT_WIF_PROVIDER_ID!=='production-runtime'||
    !issuer||!team||!audience||audience!=='https://vercel.com/'+team||
    !ownerId||!/^team_[A-Za-z0-9]{8,64}$/.test(ownerId)||!projectId||!/^prj_[A-Za-z0-9]{8,64}$/.test(projectId)||
    env.V1_SCORE_IMPORT_SERVICE_ACCOUNT_JSON!==undefined||env.GOOGLE_APPLICATION_CREDENTIALS!==undefined||
    env.FIRESTORE_EMULATOR_HOST!==undefined||env.FIREBASE_AUTH_EMULATOR_HOST!==undefined)throw Error('import OIDC configuration unavailable');
 return {issuer,audience,ownerId,projectId,subject:'owner:'+team+':project:'+project+':environment:production',
  wifAudience:'//iam.googleapis.com/projects/'+projectNumber+'/locations/global/workloadIdentityPools/gradeflow-vercel-import/providers/production-runtime'};
}
type Config=ReturnType<typeof importOidcConfig>;
export function validateImportSubjectToken(token:string,config:Config,nowMs=Date.now()){
 if(typeof token!=='string'||token.length>16384||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))throw Error('import OIDC token rejected');
 let c:Record<string,unknown>;
 try{const p=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));if(!p||typeof p!=='object'||Array.isArray(p))throw Error();c=p;}catch{throw Error('import OIDC token rejected');}
 const now=Math.floor(nowMs/1000),iat=c.iat,exp=c.exp,nbf=c.nbf;
 if(c.iss!==config.issuer||c.aud!==config.audience||c.sub!==config.subject||c.environment!=='production'||
    c.owner_id!==config.ownerId||c.project_id!==config.projectId||
    typeof iat!=='number'||!Number.isSafeInteger(iat)||iat>now+30||
    typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<=now+30||exp<=iat||exp-iat>3600||
    (nbf!==undefined&&(typeof nbf!=='number'||!Number.isSafeInteger(nbf)||nbf>now+30||nbf>=exp)))throw Error('import OIDC token rejected');
 return token;
}
export function importSubjectTokenSupplier(fetchToken:()=>Promise<string>,config:Config,clock=Date.now){
 return async()=>validateImportSubjectToken(await fetchToken(),config,clock());
}
export function createImportOidcClients(config:Config,fetchToken:()=>Promise<string>){
 const account=ExternalAccountClient.fromJSON({
  type:'external_account',audience:config.wifAudience,subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
  token_url:'https://sts.googleapis.com/v1/token',
  service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+principal+':generateAccessToken',
  service_account_impersonation:{token_lifetime_seconds:600},scopes:[cloudScope],
  subject_token_supplier:{getSubjectToken:importSubjectTokenSupplier(fetchToken,config)},
 });
 if(!account)throw Error('import OIDC client unavailable');
 const auth=new GoogleAuth({authClient:account,projectId:project,scopes:[cloudScope]});
 const credential:Credential={async getAccessToken(){
  const client=await auth.getClient(),{token}=await client.getAccessToken();
  const expires=client.credentials.expiry_date;
  const seconds=typeof expires==='number'?Math.floor((expires-Date.now())/1000):0;
  if(!token||!Number.isFinite(seconds)||seconds<=0)throw Error('import access token unavailable');
  return {access_token:token,expires_in:seconds};
 }};
 // Explicit shared external-account auth for both SDKs. No ADC or cert fallback.
 return {credential,db:new Firestore({projectId:project,auth,preferRest:true})};
}
