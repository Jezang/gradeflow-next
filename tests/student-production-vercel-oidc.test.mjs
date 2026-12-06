import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createProductionSubjectTokenSupplier,
  productionVercelOidcConfig,
  validateVercelSubjectToken,
} from '../lib/student-production-vercel-oidc.ts';

const env={
  VERCEL:'1',
  VERCEL_ENV:'production',
  PRODUCTION_FIREBASE_AUTH_MODE:'oidc',
  PRODUCTION_WIF_PROJECT_NUMBER:'123456789012',
  PRODUCTION_WIF_POOL_ID:'gradeflow-production',
  PRODUCTION_WIF_PROVIDER_ID:'vercel-production',
  PRODUCTION_WIF_SERVICE_ACCOUNT_EMAIL:'gradeflow-production@gradeflow-next.iam.gserviceaccount.com',
  PRODUCTION_VERCEL_OIDC_ISSUER:'https://oidc.vercel.com/gradeflow',
  PRODUCTION_VERCEL_OIDC_AUDIENCE:'https://vercel.com/gradeflow',
  PRODUCTION_VERCEL_OIDC_SUBJECT:'owner:gradeflow:project:gradeflow-next:environment:production',
};
const config=productionVercelOidcConfig(env,'gradeflow-next');
const now=1_800_000_000_000;

function token(overrides={}) {
  const claims={
    iss:config.issuer,
    aud:config.vercelAudience,
    sub:config.subject,
    environment:'production',
    iat:Math.floor(now/1000),
    nbf:Math.floor(now/1000),
    exp:Math.floor(now/1000)+600,
    ...overrides,
  };
  const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  return b64({alg:'RS256',kid:'synthetic-kid'})+'.'+b64(claims)+'.synthetic-signature';
}

test('Production OIDC config pins the project, Vercel production environment and impersonated identity',()=>{
  assert.equal(config.serviceAccountId,env.PRODUCTION_WIF_SERVICE_ACCOUNT_EMAIL);
  assert.equal(config.audience,'//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/gradeflow-production/providers/vercel-production');
  for(const [changedEnv,project] of [
    [{...env,VERCEL_ENV:'preview'},'gradeflow-next'],
    [{...env,VERCEL_ENV:'development'},'gradeflow-next'],
    [{...env,VERCEL:'0'},'gradeflow-next'],
    [{...env,PRODUCTION_FIREBASE_AUTH_MODE:'certificate'},'gradeflow-next'],
    [{...env,PRODUCTION_WIF_SERVICE_ACCOUNT_EMAIL:'runtime@radeflow-next-staging.iam.gserviceaccount.com'},'gradeflow-next'],
    [{...env,PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON:'synthetic-must-not-fallback'},'gradeflow-next'],
    [{...env,STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON:'synthetic-key'},'gradeflow-next'],
    [{...env,GOOGLE_APPLICATION_CREDENTIALS:'/tmp/key.json'},'gradeflow-next'],
    [env,'radeflow-next-staging'],
    [{...env,PRODUCTION_VERCEL_OIDC_SUBJECT:'owner:gradeflow:project:other:environment:production'},'gradeflow-next'],
    [{...env,PRODUCTION_VERCEL_OIDC_ISSUER:'https://oidc.vercel.com/other'},'gradeflow-next'],
  ]) assert.throws(()=>productionVercelOidcConfig(changedEnv,project),/Invalid Production Vercel OIDC configuration/);
});

test('subject token precheck accepts exact production claims and rejects other or stale identities',()=>{
  assert.equal(validateVercelSubjectToken(token(),config,now),token());
  for(const bad of [
    token({environment:'preview',sub:'owner:gradeflow:project:gradeflow-next:environment:preview'}),
    token({environment:'development',sub:'owner:gradeflow:project:gradeflow-next:environment:development'}),
    token({iss:'https://oidc.vercel.com/attacker'}),
    token({aud:'https://vercel.com/other'}),
    token({sub:'owner:gradeflow:project:other:environment:production'}),
    token({exp:Math.floor(now/1000)+10}),
    token({exp:Math.floor(now/1000)-1}),
    token({iat:Math.floor(now/1000)+120}),
    token({nbf:Math.floor(now/1000)+120}),
    token({nbf:'malformed'}),
    token({exp:Math.floor(now/1000)+4000}),
    'not-a-jwt',
  ]) assert.throws(()=>validateVercelSubjectToken(bad,config,now));
});

test('subject token supplier retrieves and validates a fresh token on each refresh request',async()=>{
  let index=0;
  const tokens=[token(),token({iat:Math.floor(now/1000)+1,nbf:Math.floor(now/1000)+1,exp:Math.floor(now/1000)+601})];
  const supplier=createProductionSubjectTokenSupplier(async()=>tokens[index++],config,()=>now);
  assert.equal(await supplier(),tokens[0]);
  assert.equal(await supplier(),tokens[1]);
  assert.equal(index,2);
  const expired=createProductionSubjectTokenSupplier(async()=>token({exp:Math.floor(now/1000)+10}),config,()=>now);
  await assert.rejects(expired(),/claims rejected/);
});
