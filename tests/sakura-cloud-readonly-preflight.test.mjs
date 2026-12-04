import assert from 'node:assert/strict';
import test from 'node:test';
import {firebaseConfig} from '../lib/firebase-config.ts';
import {cloudPreflightPlan,verifyCloudStaging} from '../scripts/sakura-cloud-readonly-preflight.mjs';
const config={projectId:'gradeflow-staging-test',apiKey:'AIza'+'a'.repeat(35),authDomain:'gradeflow-staging-test.firebaseapp.com',appId:'1:1234567:web:abcdef'};
const env={GRADEFLOW_STAGING_CLOUD_READONLY:'true',GRADEFLOW_VERIFIED_STAGING_PROJECT_ID:config.projectId,NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:config.projectId,NEXT_PUBLIC_STAGING_FIREBASE_API_KEY:config.apiKey,NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN:config.authDomain,NEXT_PUBLIC_STAGING_FIREBASE_APP_ID:config.appId};
const project={projectId:config.projectId,projectNumber:'1234567',state:'ACTIVE'};
const gate={name:'projects/'+config.projectId+'/databases/(default)/documents/portalConfig/student',fields:{enabled:{booleanValue:false}}};
test('preflight rejects invalid target before requesting anything',async()=>{
 for(const patch of [{VERCEL:'1'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},{FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},{GRADEFLOW_STAGING_CLOUD_READONLY:undefined},{GRADEFLOW_VERIFIED_STAGING_PROJECT_ID:'other-project'},{NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:firebaseConfig.projectId},{NEXT_PUBLIC_STAGING_FIREBASE_API_KEY:undefined},{NEXT_PUBLIC_STAGING_FIREBASE_APP_ID:firebaseConfig.appId}]){
  let calls=0;
  await assert.rejects(verifyCloudStaging({...env,...patch},async()=>{calls++;return project}));
  assert.equal(calls,0);
 }
});
test('probe reads only selected project, registered web config, and masked portal gate',async()=>{
 const calls=[],responses=[project,config,gate],plan=cloudPreflightPlan(env);
 const result=await verifyCloudStaging(env,async url=>{calls.push(url);return responses.shift()});
 assert.deepEqual(calls,[plan.projectUrl,plan.configUrl,plan.gateUrl]);
 assert.equal(new URL(calls[0]).hostname,'firebase.googleapis.com');
 assert.equal(new URL(calls[1]).hostname,'firebase.googleapis.com');
 assert.equal(new URL(calls[2]).hostname,'firestore.googleapis.com');
 assert.equal(new URL(calls[2]).searchParams.get('mask.fieldPaths'),'enabled');
 assert.deepEqual(result,{projectVerified:true,webAppVerified:true,portalClosed:true,operation:'GET only',deploymentAuthorized:false});
 assert.equal(JSON.stringify(result).includes(config.apiKey),false);
});
test('probe stops on identity mismatch, mismatched registered app, missing or open gate',async()=>{
 for(const [responses,count] of [
  [[{...project,state:'DELETED'}],1],[[{...project,projectId:'other-project'}],1],[[{...project,projectNumber:'999'}],1],
  [[project,{...config,apiKey:'different'}],2],[[project,{...config,appId:'different'}],2],[[project,config,null],3],
  [[project,config,{...gate,fields:{enabled:{booleanValue:true}}}],3],[[project,config,{...gate,fields:{enabled:{stringValue:'false'}}}],3],[[project,config,{...gate,name:'other'}],3]
 ]){
  let calls=0;
  await assert.rejects(verifyCloudStaging(env,async()=>responses[calls++]));
  assert.equal(calls,count);
 }
 await assert.rejects(verifyCloudStaging(env,async()=>{throw Error('Denied')}));
});
