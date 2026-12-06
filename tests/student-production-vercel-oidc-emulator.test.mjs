import assert from 'node:assert/strict';
import test from 'node:test';
import {deleteApp,initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {productionVercelOidcConfig,validateVercelSubjectToken} from '../lib/student-production-vercel-oidc.ts';

for(const name of ['FIREBASE_AUTH_EMULATOR_HOST','FIRESTORE_EMULATOR_HOST']){
  assert.match(process.env[name]??'',/^127\.0\.0\.1:\d+$/);
}

test('OIDC policy precheck plus Auth Emulator use synthetic identity only',async()=>{
  const projectId='demo-gradeflow';
  const env={
    VERCEL:'1',VERCEL_ENV:'production',PRODUCTION_FIREBASE_AUTH_MODE:'oidc',
    PRODUCTION_WIF_PROJECT_NUMBER:'123456789012',PRODUCTION_WIF_POOL_ID:'fixture-pool',
    PRODUCTION_WIF_PROVIDER_ID:'fixture-provider',
    PRODUCTION_WIF_SERVICE_ACCOUNT_EMAIL:'gradeflow-production@gradeflow-next.iam.gserviceaccount.com',
    PRODUCTION_VERCEL_OIDC_ISSUER:'https://oidc.vercel.com/gradeflow',
    PRODUCTION_VERCEL_OIDC_AUDIENCE:'https://vercel.com/gradeflow',
    PRODUCTION_VERCEL_OIDC_SUBJECT:'owner:gradeflow:project:gradeflow-next:environment:production',
  };
  const oidcConfig=productionVercelOidcConfig(env,'gradeflow-next');
  const now=Date.now();
  const claims={
    iss:oidcConfig.issuer,aud:oidcConfig.vercelAudience,sub:oidcConfig.subject,
    environment:'production',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+600,
  };
  const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const fixture=b64({alg:'RS256',kid:'fixture'})+'.'+b64(claims)+'.fixture-signature';
  assert.equal(validateVercelSubjectToken(fixture,oidcConfig,now),fixture);

  const app=initializeApp({projectId},'oidc-synthetic-auth-emulator');
  const auth=getAuth(app);
  const uid='oidc-synthetic-'+process.pid;
  try{
    await auth.createUser({uid,email:uid+'@example.invalid',emailVerified:true});
    const saved=await auth.getUser(uid);
    assert.equal(saved.uid,uid);
    assert.equal(saved.emailVerified,true);
  }finally{
    await auth.deleteUser(uid).catch(()=>undefined);
    await deleteApp(app);
  }
});
