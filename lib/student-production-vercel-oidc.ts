import {Firestore} from '@google-cloud/firestore';
import type {Credential} from 'firebase-admin/app';
import {ExternalAccountClient,GoogleAuth} from 'google-auth-library';
import {createStudentCloudClients} from './student-staging-oidc.ts';

const productionProject='gradeflow-next';
const cloudScope='https://www.googleapis.com/auth/cloud-platform';
const identifier=/^[a-z0-9-]{4,32}$/;

export type ProductionVercelOidcConfig={
  audience:string;
  serviceAccountId:string;
  issuer:string;
  vercelAudience:string;
  subject:string;
};

/**
 * Experimental, Production-only Vercel federation configuration. The Google
 * Workload Identity Provider remains the cryptographic trust boundary and must
 * enforce matching issuer/audience/subject/environment/project conditions.
 */
export function productionVercelOidcConfig(env:NodeJS.ProcessEnv,projectId:string):ProductionVercelOidcConfig {
  const pool=env.PRODUCTION_WIF_POOL_ID;
  const provider=env.PRODUCTION_WIF_PROVIDER_ID;
  const projectNumber=env.PRODUCTION_WIF_PROJECT_NUMBER;
  const serviceAccountId=env.PRODUCTION_WIF_SERVICE_ACCOUNT_EMAIL;
  const issuer=env.PRODUCTION_VERCEL_OIDC_ISSUER;
  const vercelAudience=env.PRODUCTION_VERCEL_OIDC_AUDIENCE;
  const subject=env.PRODUCTION_VERCEL_OIDC_SUBJECT;
  const teamSlug=issuer?.match(/^https:\/\/oidc\.vercel\.com\/([a-z0-9-]+)$/)?.[1];
  const audienceTeam=vercelAudience?.match(/^https:\/\/vercel\.com\/([a-z0-9-]+)$/)?.[1];
  const subjectMatch=subject?.match(/^owner:([a-z0-9-]+):project:([a-z0-9_-]+):environment:production$/);
  if(projectId!==productionProject||env.PRODUCTION_FIREBASE_AUTH_MODE!=='oidc'||
     env.VERCEL!=='1'||env.VERCEL_ENV!=='production'||
     !pool||!identifier.test(pool)||!provider||!identifier.test(provider)||
     !projectNumber||!/^\d{6,15}$/.test(projectNumber)||
     !serviceAccountId||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]@gradeflow-next\.iam\.gserviceaccount\.com$/.test(serviceAccountId)||
     !issuer||!teamSlug||!vercelAudience||!audienceTeam||teamSlug!==audienceTeam||
     !subjectMatch||subjectMatch[1]!==teamSlug||
     env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON!==undefined||
     env.STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON!==undefined||
     env.GOOGLE_APPLICATION_CREDENTIALS!==undefined) {
    throw Error('Invalid Production Vercel OIDC configuration');
  }
  return {
    audience:'//iam.googleapis.com/projects/'+projectNumber+'/locations/global/workloadIdentityPools/'+pool+'/providers/'+provider,
    serviceAccountId,issuer,vercelAudience,subject,
  };
}

/**
 * Cheap claim precheck only. It does NOT authenticate a token. Google STS and
 * the configured WIF provider must validate its signature and trust conditions.
 * The exact checks here fail closed early for wrong environments and stale tokens.
 */
export function validateVercelSubjectToken(token:string,config:ProductionVercelOidcConfig,nowMs=Date.now()):string {
  const parts=token.split('.');
  if(parts.length!==3||parts.some(part=>!part))throw Error('Invalid Vercel OIDC token');
  let claims:Record<string,unknown>;
  try {
    claims=JSON.parse(Buffer.from(parts[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'));
  } catch {
    throw Error('Invalid Vercel OIDC token');
  }
  const now=Math.floor(nowMs/1000);
  const exp=claims.exp,iat=claims.iat,nbf=claims.nbf;
  if(claims.iss!==config.issuer||claims.aud!==config.vercelAudience||
     claims.sub!==config.subject||claims.environment!=='production'||
     typeof exp!=='number'||!Number.isFinite(exp)||exp<=now+30||
     typeof iat!=='number'||!Number.isFinite(iat)||iat>now+60||
     exp<=iat||exp-iat>3600||
     (typeof nbf==='number'&&(!Number.isFinite(nbf)||nbf>now+30))) {
    throw Error('Vercel OIDC token claims rejected');
  }
  return token;
}

export function createProductionSubjectTokenSupplier(fetchToken:()=>Promise<string>,config:ProductionVercelOidcConfig,clock:()=>number=Date.now){\n  return async()=>validateVercelSubjectToken(await fetchToken(),config,clock());\n}\n\nexport function createProductionVercelOidcClients(
  projectId:string,
  env:NodeJS.ProcessEnv,
  subjectToken:()=>Promise<string>,
) {
  const config=productionVercelOidcConfig(env,projectId);
  const account=ExternalAccountClient.fromJSON({
    type:'external_account',
    audience:config.audience,
    subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
    token_url:'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+config.serviceAccountId+':generateAccessToken',
    service_account_impersonation:{token_lifetime_seconds:600},
    scopes:[cloudScope],
    subject_token_supplier:{
      getSubjectToken:createProductionSubjectTokenSupplier(subjectToken,config),
    },
  });
  if(!account)throw Error('Production Vercel federation client unavailable');
  const auth=new GoogleAuth({authClient:account,projectId,scopes:[cloudScope]});
  const credential:Credential={
    async getAccessToken(){
      const client=await auth.getClient();
      const {token}=await client.getAccessToken();
      const expiry=client.credentials.expiry_date;
      const expiresIn=typeof expiry==='number'?Math.floor((expiry-Date.now())/1000):0;
      if(!token||!Number.isFinite(expiresIn)||expiresIn<=0)throw Error('Production federated access token unavailable');
      return {access_token:token,expires_in:expiresIn};
    },
  };
  return {credential,db:new Firestore({projectId,auth,preferRest:true}),serviceAccountId:config.serviceAccountId};
}
