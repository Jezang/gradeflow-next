import assert from 'node:assert/strict';
import test from 'node:test';
import {deleteApp,initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {GoogleAuth,OAuth2Client} from 'google-auth-library';
import {createStagingOidcClients,createStudentCloudClients,stagingOidcConfig} from '../lib/student-staging-oidc.ts';

for(const name of ['FIREBASE_AUTH_EMULATOR_HOST','FIRESTORE_EMULATOR_HOST']){
 assert.match(process.env[name]??'',/^127\.0\.0\.1:\d+$/);
}

const staging='radeflow-next-staging';
const config={
 VERCEL:'1',VERCEL_ENV:'preview',STAGING_FIREBASE_AUTH_MODE:'oidc',
 STAGING_WIF_POOL_ID:'test-pool',STAGING_WIF_PROVIDER_ID:'test-provider',
 STAGING_WIF_SERVICE_ACCOUNT_EMAIL:'synthetic-runtime@radeflow-next-staging.iam.gserviceaccount.com',
};

test('Keyless configuration cannot target Production or accept a certificate fallback',async()=>{
 const cfg=stagingOidcConfig(config,staging);
 assert.equal(cfg.serviceAccountId,config.STAGING_WIF_SERVICE_ACCOUNT_EMAIL);
 assert.equal(cfg.audience,'//iam.googleapis.com/projects/560345656632/locations/global/workloadIdentityPools/test-pool/providers/test-provider');
 for(const [env,project] of [
  [config,'gradeflow-next'],[config,'another-project'],
  [{...config,VERCEL_ENV:'production'},staging],[{...config,VERCEL:'0'},staging],
  [{...config,STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON:'fixture'},staging],
  [{...config,PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON:'fixture'},staging],
  [{...config,STAGING_WIF_POOL_ID:'../production'},staging],
  [{...config,STAGING_WIF_SERVICE_ACCOUNT_EMAIL:'synthetic-runtime@gradeflow-next.iam.gserviceaccount.com'},staging],
 ]) assert.throws(()=>stagingOidcConfig(env,project),/Invalid Staging OIDC configuration/);

 let calls=0;
 const {db}=createStagingOidcClients(staging,config,async()=>{
  calls++;
  throw Error('Offline test must not exchange tokens');
 });
 await db.terminate();
 assert.equal(calls,0);
});

test('Auth token supplier and local Firestore Emulator operations use their respective test credentials',async()=>{
 const projectId='demo-gradeflow';
 const fixtureToken='emulator-only-access-token';
 const authClient=new OAuth2Client();
 authClient.setCredentials({access_token:fixtureToken,expiry_date:Date.now()+600_000});
 const googleAuth=new GoogleAuth({projectId,authClient});
 const {credential,db}=createStudentCloudClients(projectId,googleAuth);
 const app=initializeApp({projectId,credential},'keyless-emulator');
 try{
  const token=await credential.getAccessToken();
  assert.equal(token.access_token,fixtureToken);
  assert.ok(token.expires_in>0&&token.expires_in<=600);

  const auth=getAuth(app);
  const uid='keyless-fixture-'+process.pid;
  await auth.createUser({uid,email:'keyless-fixture-'+process.pid+'@example.com',emailVerified:true});
  assert.equal((await auth.getUser(uid)).emailVerified,true);

  // The Firestore Emulator accepts valid Firebase/OAuth JWTs or its local
  // emulator-only owner token. The opaque fixture token above tests the
  // keyless token supplier, but is not a JWT and must not be sent to Firestore.
  authClient.setCredentials({access_token:'owner',expiry_date:Date.now()+600_000});
  const ref=db.doc('keylessEmulatorFixtures/'+uid);
  await ref.set({synthetic:true,score:16});
  const result=await db.runTransaction(async tx=>(await tx.get(ref)).data(),{readOnly:true});
  assert.deepEqual(result,{synthetic:true,score:16});
  await ref.delete();

  authClient.setCredentials({access_token:fixtureToken,expiry_date:Date.now()+600_000});
  await auth.deleteUser(uid);

  authClient.setCredentials({access_token:fixtureToken,expiry_date:undefined});
  await assert.rejects(credential.getAccessToken(),/Staging access token unavailable/);
 }finally{
  await db.terminate();
  await deleteApp(app);
 }
});
