import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serializeImportMarker,parseImportMarker,importBrowserMode} from '../lib/v1-score-import-marker.ts';
import {productionImportEnabled,productionImportRequestAllowed,readDedicatedImportCredential,productionImportIdentityAllowed,requireProductionImportApp,productionImportPrincipal} from '../lib/v1-score-import-production.ts';
import {importJournalCollections,commitServerImportEmulator} from '../lib/v1-score-import-server-emulator.ts';
import {handleProductionImport} from '../lib/v1-score-import-auth-emulator.ts';
const enabled={NODE_ENV:'production',VERCEL:'1',VERCEL_ENV:'production',NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'production',NEXT_PUBLIC_V1_SCORE_IMPORT_PRODUCTION_ENABLED:'true',V1_SCORE_IMPORT_PRODUCTION_ENABLED:'true',V1_SCORE_IMPORT_PRODUCTION_RELEASE_APPROVED:'true',V1_SCORE_IMPORT_PRODUCTION_BACKUP_READY:'true',V1_SCORE_IMPORT_PROJECT_ID:'gradeflow-next',V1_SCORE_IMPORT_SERVICE_ACCOUNT:productionImportPrincipal};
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
test('dedicated credential parser rejects portal account and other project; fixture only',()=>{
 const p={type:'service_account',project_id:'gradeflow-next',client_email:productionImportPrincipal,private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC NOT A KEY'};
 assert.equal(readDedicatedImportCredential(JSON.stringify(p)).clientEmail,productionImportPrincipal);
 for(const v of [undefined,'{}',JSON.stringify({...p,client_email:'gradeflow-production@gradeflow-next.iam.gserviceaccount.com'}),JSON.stringify({...p,project_id:'demo-gradeflow'}),JSON.stringify({...p,private_key:'invalid'})])assert.throws(()=>readDedicatedImportCredential(v),/credential unavailable/);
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
