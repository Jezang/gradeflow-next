import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serializeImportMarker,parseImportMarker,importBrowserMode} from '../lib/v1-score-import-marker.ts';
import {productionImportEnabled,productionImportRequestAllowed,productionImportIdentityAllowed,requireProductionImportApp,productionImportPrincipal} from '../lib/v1-score-import-production.ts';
import {importJournalCollections,commitServerImportEmulator} from '../lib/v1-score-import-server-emulator.ts';
import {handleProductionImport} from '../lib/v1-score-import-auth-emulator.ts';
const enabled={NODE_ENV:'production',VERCEL:'1',VERCEL_ENV:'production',NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'production',NEXT_PUBLIC_V1_SCORE_IMPORT_PRODUCTION_ENABLED:'true',V1_SCORE_IMPORT_PRODUCTION_ENABLED:'true',V1_SCORE_IMPORT_PRODUCTION_RELEASE_APPROVED:'true',V1_SCORE_IMPORT_PRODUCTION_BACKUP_READY:'true',V1_SCORE_IMPORT_PROJECT_ID:'gradeflow-next',V1_SCORE_IMPORT_SERVICE_ACCOUNT:productionImportPrincipal,V1_SCORE_IMPORT_AUTH_MODE:'oidc'};
const origin='https://gradeflow-next.vercel.app';
const request=(url=origin+'/api/score-import',headers={host:'gradeflow-next.vercel.app',origin},method='POST')=>new Request(url,{method,headers});
test('production gate defaults off; every flag, identity and hosted target is mandatory',()=>{
 assert.equal(productionImportEnabled({}),false);
 assert.equal(productionImportEnabled(enabled),true);
 for(const k of Object.keys(enabled)){assert.equal(productionImportEnabled({...enabled,[k]:undefined}),false,k);assert.equal(productionImportEnabled({...enabled,[k]:'wrong'}),false,k);}
 for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])assert.equal(productionImportEnabled({...enabled,[k]:'127.0.0.1:8080'}),false);
});
test('production requests require exact HTTPS host, origin, path and POST',()=>{
 assert.equal(productionImportRequestAllowed(request()),true);
 for(const r of [request('https://preview.example.test/api/score-import'),request(origin+'/api/score-import?x=1'),request(origin+'/other'),request(undefined,{host:'gradeflow-next.vercel.app'}),request(undefined,{host:'other',origin}),request(undefined,{host:'gradeflow-next.vercel.app',origin:'https://other.test'}),request(undefined,undefined,'GET')])assert.equal(productionImportRequestAllowed(r),false);
});
test('production gate rejects dedicated JSON even if every release flag is set',()=>{
 assert.equal(productionImportEnabled({...enabled,V1_SCORE_IMPORT_SERVICE_ACCOUNT_JSON:'SYNTHETIC'}),false);
});
test('production identity requires exact issuer/audience and existing teacher login providers',()=>{
 const p={aud:'gradeflow-next',iss:'https://securetoken.google.com/gradeflow-next',firebase:{sign_in_provider:'google.com'}};
 assert.equal(productionImportIdentityAllowed(p),true);
 assert.equal(productionImportIdentityAllowed({...p,firebase:{sign_in_provider:'password'}}),true);
 for(const v of [{...p,aud:'demo-gradeflow'},{...p,iss:'https://example.test'},{...p,firebase:{sign_in_provider:'custom'}},{...p,firebase:{sign_in_provider:'anonymous'}}])assert.equal(productionImportIdentityAllowed(v),false);
});
test('production transaction and handler reject unregistered app before any SDK access',async()=>{
 const fake={name:'gradeflow-v1-import-production',options:{projectId:'gradeflow-next'}};
 assert.throws(()=>requireProductionImportApp(fake),/disabled/);
 assert.equal((await handleProductionImport(fake,request())).status,503);
 await assert.rejects(commitServerImportEmulator(fake,'SYN-actor',{},'gradeflow-next',true),/disabled/);
});
test('production and synthetic journal namespaces never overlap',()=>{
 const prod=importJournalCollections('gradeflow-next'),demo=importJournalCollections('demo-gradeflow');
 assert.deepEqual(prod,{pending:'v1ImportPending',cancelled:'v1ImportCancelled',reconciled:'v1ImportReconciled'});
 assert.deepEqual(demo,{pending:'v1SyntheticImportPending',cancelled:'v1SyntheticImportCancelled',reconciled:'v1SyntheticImportReconciled'});
 assert.deepEqual(importJournalCollections('demo-gradeflow-import'),demo);
});

test('browser stores only exact scope marker, not scores, student IDs or prior revisions',()=>{
 const p={courseId:'SYN-course',workId:'SYN-work',roomId:'SYN-room',subjectId:'SYN-subject',termId:'SYN-term',maxScore:20,operationId:'12345678-1234-1234-1234-123456789abc',rows:[{id:'SYN-PRIVATE-STUDENT',score:17,expected:{score:12}}],allowUpdates:true};
 const raw=serializeImportMarker('SYN-actor',p),entry=JSON.parse(raw);
 assert.equal(raw.includes('SYN-PRIVATE-STUDENT'),false);assert.equal(raw.includes('rows'),false);assert.equal(raw.includes('expected'),false);
 assert.deepEqual(parseImportMarker(raw,'SYN-actor'),entry.marker);
 assert.throws(()=>parseImportMarker(raw,'SYN-other'),/invalid marker/);
 assert.throws(()=>parseImportMarker(JSON.stringify({...entry,marker:{...entry.marker,rows:p.rows}}),'SYN-actor'),/invalid marker/);
 assert.throws(()=>parseImportMarker(JSON.stringify({version:1,uid:'SYN-actor',payload:p}),'SYN-actor'),/invalid marker/);
 assert.equal(parseImportMarker(null,'SYN-actor'),null);
});
test('browser production flag defaults off and cannot enable emulator or preview',()=>{
 assert.equal(importBrowserMode('production',undefined,undefined),null);
 assert.equal(importBrowserMode('production','true',undefined),null);
 assert.equal(importBrowserMode('preview','true','true'),null);
 assert.equal(importBrowserMode('emulator','true',undefined),'emulator');
 assert.equal(importBrowserMode('production',undefined,'true'),'production');
});

import {importOidcConfig,validateImportSubjectToken,importSubjectTokenSupplier} from '../lib/v1-score-import-oidc.ts';
const federation={...enabled,V1_SCORE_IMPORT_WIF_PROJECT_NUMBER:'735094755594',V1_SCORE_IMPORT_WIF_POOL_ID:'gradeflow-vercel-import',V1_SCORE_IMPORT_WIF_PROVIDER_ID:'production-runtime',V1_SCORE_IMPORT_OIDC_ISSUER:'https://oidc.vercel.com/synthetic-team',V1_SCORE_IMPORT_OIDC_AUDIENCE:'https://vercel.com/synthetic-team',V1_SCORE_IMPORT_OIDC_OWNER_ID:'team_SYNTHETIC123',V1_SCORE_IMPORT_OIDC_PROJECT_ID:'prj_SYNTHETIC123'};
test('import federation requires dedicated pool, principal, exact hosted mode and no fallback',()=>{
 const config=importOidcConfig(federation);
 assert.equal(config.subject,'owner:synthetic-team:project:gradeflow-next:environment:production');
 assert.match(config.wifAudience,/gradeflow-vercel-import\/providers\/production-runtime$/);
 for(const patch of [{VERCEL_ENV:'preview'},{V1_SCORE_IMPORT_WIF_POOL_ID:'gradeflow-github'},{V1_SCORE_IMPORT_WIF_PROJECT_NUMBER:'123456789'},{V1_SCORE_IMPORT_SERVICE_ACCOUNT:'gradeflow-production@gradeflow-next.iam.gserviceaccount.com'},{V1_SCORE_IMPORT_OIDC_AUDIENCE:'https://vercel.com/other'},{V1_SCORE_IMPORT_OIDC_PROJECT_ID:undefined},{V1_SCORE_IMPORT_OIDC_OWNER_ID:undefined},{GOOGLE_APPLICATION_CREDENTIALS:'/tmp/key'},{V1_SCORE_IMPORT_SERVICE_ACCOUNT_JSON:'SYNTHETIC'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'}])assert.throws(()=>importOidcConfig({...federation,...patch}),/configuration unavailable/);
 // Existing V1 portal credential is independent and never read by this adapter.
 assert.deepEqual(importOidcConfig({...federation,PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON:'SYNTHETIC PORTAL'}),config);
});
const now=1700000000000,config=importOidcConfig(federation);
const claims={iss:config.issuer,aud:config.audience,sub:config.subject,environment:'production',owner_id:config.ownerId,project_id:config.projectId,iat:now/1000-5,exp:now/1000+600};
const jwt=c=>'e30.'+Buffer.from(JSON.stringify(c)).toString('base64url')+'.SYNTHETIC';
test('OIDC claim precheck rejects wrong IDs, environment, issuer, audience, subject and lifetime',()=>{
 assert.equal(validateImportSubjectToken(jwt(claims),config,now),jwt(claims));
 for(const patch of [{owner_id:'team_OTHER'},{project_id:'prj_OTHER'},{environment:'preview'},{iss:'https://oidc.vercel.com/other'},{aud:'wrong'},{sub:config.subject.replace('production','preview')},{exp:now/1000+20},{exp:now/1000+7200},{iat:now/1000+31},{nbf:now/1000+31}])assert.throws(()=>validateImportSubjectToken(jwt({...claims,...patch}),config,now),/token rejected/);
 for(const token of ['invalid','a.b.c',jwt(null),'x'.repeat(16385)])assert.throws(()=>validateImportSubjectToken(token,config,now),/token rejected/);
});
test('subject supplier fetches fresh token for every refresh; no network exchange',async()=>{
 let calls=0;
 const supplier=importSubjectTokenSupplier(async()=>jwt({...claims,iat:claims.iat+calls++}),config,()=>now);
 assert.notEqual(await supplier(),await supplier());assert.equal(calls,2);
 const wrong=importSubjectTokenSupplier(async()=>jwt({...claims,project_id:'prj_OTHER'}),config,()=>now);
 await assert.rejects(wrong(),/token rejected/);
});
