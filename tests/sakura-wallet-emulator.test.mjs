import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc} from 'firebase/firestore';
import {openWalletEmulator,applyWalletDemo,sampleQr,requestWalletScore,reviewWalletScore,authorizedWalletOperation,authorizedLifeRehearsalOperation} from '../scripts/sakura-wallet-emulator.mjs';
test('wallet emulator persists atomic credits and debits, rejects replays and denies client access',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8);
 const host=process.env.FIRESTORE_EMULATOR_HOST||'';
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(host);
 assert.ok(m&&Number(m[2])>=1&&Number(m[2])<=65535);
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:m[1],port:Number(m[2]),rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{path=**} { allow read, write: if false; } } }"}});
 let connection;
 try{
  connection=openWalletEmulator(project);
  const db=connection.db,act=(student,action,actor=student)=>applyWalletDemo(db,actor,student,action);
  const qr={kind:'attendance',token:sampleQr,at:1000};
  await assert.rejects(act('demo-1',qr,'demo-2'));
  await assert.rejects(act('demo-1',{...qr,at:3000}));
  const results=await Promise.all([act('demo-1',qr),act('demo-1',qr)]);
  assert.equal(results.filter(r=>!r.replayed).length,1);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-1').get()).data().balance,5);
  const attempts=await Promise.allSettled([act('demo-1',{kind:'costume',item:'mint-hoodie'}),act('demo-1',{kind:'costume',item:'sakura-frame'})]);
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
  const wallet=db.doc('sakuraWalletRehearsal/demo-1'),stored=(await wallet.get()).data();
  assert.ok([1,3].includes(stored.balance));assert.equal(stored.owned.length,1);
  assert.equal((await wallet.collection('events').get()).size,2);
  assert.equal((await act('demo-1',qr)).replayed,true);
  assert.equal((await act('demo-1',{kind:'costume',item:stored.owned[0]})).replayed,true);
  assert.deepEqual((await wallet.get()).data(),stored);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-2').get()).exists,false);
  for(const context of [env.unauthenticatedContext(),env.authenticatedContext('demo-1'),env.authenticatedContext('demo-2'),env.authenticatedContext('demo-teacher',{admin:true})]){
   const client=context.firestore(),ref=doc(client,'sakuraWalletRehearsal','demo-1');
   await assertFails(getDoc(ref));await assertFails(setDoc(ref,{balance:999,owned:[]}));
  }
  await connection.close();connection=null;
  connection=openWalletEmulator(project);
  assert.deepEqual((await connection.db.doc('sakuraWalletRehearsal/demo-1').get()).data(),stored);
 }finally{if(connection)await connection.close();await env.cleanup()}
});
test('wallet rehearsal rejects non-demo projects',()=>assert.throws(()=>openWalletEmulator('production')));

test('score reservations and teacher review are atomic, replay-safe and separate from real grades',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8);
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 assert.ok(m&&Number(m[2])>=1&&Number(m[2])<=65535);
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:m[1],port:Number(m[2]),rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{path=**} { allow read, write: if false; } } }"}});
 const connection=openWalletEmulator(project);
 const db=connection.db,student='demo-1',id='request-001',teacher='demo-teacher';
 const wallet=db.doc('sakuraWalletRehearsal/'+student);
 const read=async()=> (await wallet.get()).data();
 try{
  await applyWalletDemo(db,student,student,{kind:'attendance',token:sampleQr,at:1000});
  await assert.rejects(requestWalletScore(db,'demo-2',student,id,'before',1));
  await assert.rejects(requestWalletScore(db,student,student,id,'before',2));
  const results=await Promise.all([requestWalletScore(db,student,student,id,'before',1),requestWalletScore(db,student,student,id,'before',1)]);
  assert.equal(results.filter(r=>!r.replayed).length,1);
  assert.equal((await read()).reserved,5);assert.equal((await read()).balance,5);
  await assert.rejects(requestWalletScore(db,student,student,'request-002','after',1));
  await assert.rejects(requestWalletScore(db,student,student,id,'after',1));
  await assert.rejects(applyWalletDemo(db,student,student,{kind:'costume',item:'sakura-frame'}));
  await assert.rejects(reviewWalletScore(db,student,student,id,'approved','OK'));
  await assert.rejects(reviewWalletScore(db,teacher,student,id,'approved',' '));
  await assert.rejects(reviewWalletScore(db,teacher,'demo-2',id,'approved','OK'));
  const reviews=await Promise.all([reviewWalletScore(db,teacher,student,id,'approved','OK'),reviewWalletScore(db,teacher,student,id,'approved','OK')]);
  assert.equal(reviews.filter(r=>!r.replayed).length,1);
  assert.equal((await read()).balance,0);assert.equal((await read()).reserved,0);
  assert.deepEqual((await read()).approved,{before:1,after:0});
  await assert.rejects(reviewWalletScore(db,teacher,student,id,'rejected','Changed'));
  const saved=(await wallet.collection('requests').doc(id).get()).data();
  assert.equal(saved.writeStatus,'not-written');assert.equal(saved.reviewer,teacher);
  assert.ok(saved.createdAt.toMillis()<=saved.reviewedAt.toMillis());
  const client=env.authenticatedContext(student).firestore(),privateRequest=doc(client,'sakuraWalletRehearsal',student,'requests',id);
  await assertFails(getDoc(privateRequest));await assertFails(setDoc(privateRequest,{status:'approved'}));
  assert.equal((await wallet.collection('events').get()).size,3);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-2').get()).exists,false);
  await applyWalletDemo(db,'demo-2','demo-2',{kind:'attendance',token:sampleQr,at:1000});
  await requestWalletScore(db,'demo-2','demo-2',id,'after',1);
  await reviewWalletScore(db,teacher,'demo-2',id,'rejected','Not approved');
  const second=db.doc('sakuraWalletRehearsal/demo-2');
  assert.equal((await second.get()).data().balance,5);assert.equal((await second.get()).data().reserved,0);
  await applyWalletDemo(db,'demo-2','demo-2',{kind:'costume',item:'sakura-frame'});
  assert.equal((await second.get()).data().balance,3);
  assert.deepEqual((await second.get()).data().approved,{before:0,after:0});
 }finally{await connection.close();await env.cleanup()}
});

test('verified session and assigned teacher scope gate every wallet operation including replay',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),connection=openWalletEmulator(project),db=connection.db;
 const sid='demo-1',uid='fixture-student',tid='fixture-teacher',course='teachingAssignments/demo-wallet-course';
 const token={uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100};
 const identities={student:token,old:{...token,auth_time:1},stale:{...token,gradeflowStudentSession:'v0'},google:{...token,firebase:{sign_in_provider:'google.com'}},teacher:{uid:tid,email_verified:true},other:{uid:'other-teacher',email_verified:true}};
 const calls=[];
 const verifier={async verifyIdToken(t,revoked){calls.push(revoked);if(!identities[t])throw Error('Invalid or revoked token');return identities[t]}};
 const act=(t,s,a)=>authorizedWalletOperation(db,verifier,t,s,a);
 const qr={kind:'attendance',token:sampleQr,at:1000},request={kind:'request',id:'request-auth-1',category:'before',points:1},review={kind:'review',id:request.id,decision:'approved',reason:'Reviewed'};
 try{
  const batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:true}],
   [course,{teacherUid:tid,active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],
   ['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:50}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],
   ['profiles/'+tid,{role:'teacher',active:true}],
   ['profiles/other-teacher',{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  for(const t of ['revoked','old','stale','google','teacher'])await assert.rejects(act(t,sid,qr));
  await assert.rejects(act('student','demo-2',qr));
  await act('student',sid,qr);
  await act('student',sid,request);
  await assert.rejects(act('student',sid,review));
  await assert.rejects(act('other',sid,review));
  await db.doc('profiles/'+tid).update({active:false});
  await assert.rejects(act('teacher',sid,review));
  await db.doc('profiles/'+tid).update({active:true});
  await act('teacher',sid,review);
  const wallet=db.doc('sakuraWalletRehearsal/'+sid);
  assert.equal((await wallet.get()).data().balance,0);
  assert.equal((await wallet.collection('requests').doc(request.id).get()).data().reviewer,tid);
  assert.equal((await wallet.collection('events').get()).docs.filter(d=>d.get('actor')===uid).length,2);
  await db.doc('portalConfig/student').update({enabled:false});
  await assert.rejects(act('teacher',sid,review));
  await assert.rejects(act('student',sid,qr));
  await db.doc('portalConfig/student').update({enabled:true});
  await db.doc('studentPortalBindings/'+uid).update({active:false});
  await assert.rejects(act('student',sid,qr));
  await db.doc(course+'/roster/'+sid).update({active:false});
  await assert.rejects(act('teacher',sid,review));
  assert.ok(calls.length>0&&calls.every(v=>v===true));
  assert.equal((await wallet.collection('events').get()).size,3);
 }finally{await connection.close()}
});

test('synthetic profile persists owned slots and rejects stale revision, cross-student and client writes',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),sid='demo-1',uid='profile-student',teacher='profile-teacher';
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 assert.ok(m&&Number(m[2])>=1&&Number(m[2])<=65535);
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:m[1],port:Number(m[2]),rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{path=**} { allow read, write: if false; } } }"}});
 let conn;
 try{
  conn=openWalletEmulator(project);
  let db=conn.db;
  const course='teachingAssignments/demo-wallet-course';
  const batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:true}],[course,{teacherUid:teacher,active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],['profiles/'+teacher,{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  const identities={student:{uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100},teacher:{uid:teacher,email_verified:true},other:{uid:'other-profile-student',firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100}};
  const verifier={async verifyIdToken(t,checkRevoked){assert.equal(checkRevoked,true);if(!identities[t])throw Error('Invalid token');return identities[t]}};
  const act=(action,token='student',student=sid)=>authorizedWalletOperation(db,verifier,token,student,action);
  const read=()=>act({kind:'profile-read'});
  const initial=await read();
  assert.equal(initial.revision,0);assert.equal(initial.config.animal,'cat');
  const profile=()=>db.doc('sakuraProfileRehearsal/'+sid),wallet=()=>db.doc('sakuraWalletRehearsal/'+sid);
  assert.equal((await profile().get()).exists,false);
  await assert.rejects(act({kind:'profile-read'},'teacher'));
  await assert.rejects(act({kind:'profile-read'},'other'));
  await assert.rejects(act({kind:'profile-read'},'student','demo-2'));
  await assert.rejects(act({kind:'profile-equip',item:'sakura-frame',revision:0}));
  await assert.rejects(act({kind:'profile-animal',animal:'dragon',revision:0}));
  await assert.rejects(act({kind:'profile-animal',animal:'rabbit'}));
  assert.equal((await profile().get()).exists,false);
  await act({kind:'attendance',token:sampleQr,at:1000});
  await act({kind:'costume',item:'sakura-frame'});
  const savedWallet=(await wallet().get()).data(),eventCount=(await wallet().collection('events').get()).size;
  const free=await act({kind:'profile-equip',item:'starter-matcha',revision:0});
  assert.equal(free.config.outfit,'mint');assert.equal(free.revision,1);
  const frame=await act({kind:'profile-equip',item:'sakura-frame',revision:1});
  assert.equal(frame.config.frame,'rose');assert.equal(frame.config.outfit,'mint');assert.equal(frame.revision,2);
  assert.deepEqual(await act({kind:'profile-equip',item:'sakura-frame',revision:2}),frame);
  const attempts=await Promise.allSettled(['rabbit','panda'].map(animal=>act({kind:'profile-animal',animal,revision:2})));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const chosen=await read();assert.equal(chosen.revision,3);
  assert.ok(['rabbit','panda'].includes(chosen.config.animal));assert.equal(chosen.config.frame,'rose');
  await assert.rejects(act({kind:'profile-reset',revision:2}));
  assert.equal((await profile().get()).get('updatedBy'),uid);
  const client=env.authenticatedContext(uid).firestore(),direct=doc(client,'sakuraProfileRehearsal',sid);
  await assertFails(getDoc(direct));await assertFails(setDoc(direct,{revision:999,animal:'cat',slots:{frame:'champion-royal'}}));
  await conn.close();conn=null;
  conn=openWalletEmulator(project);db=conn.db;
  assert.deepEqual(await read(),chosen);
  const reset=await act({kind:'profile-reset',revision:3});
  assert.equal(reset.config.animal,'cat');assert.equal(reset.config.frame,'none');assert.equal(reset.revision,4);
  assert.deepEqual((await wallet().get()).data(),savedWallet);
  assert.equal((await wallet().collection('events').get()).size,eventCount);
  await db.doc('portalConfig/student').update({enabled:false});
  await assert.rejects(read());await assert.rejects(act({kind:'profile-animal',animal:'rabbit',revision:4}));
  assert.equal((await profile().get()).get('revision'),4);
 }finally{if(conn)await conn.close();await env.cleanup()}
});

test('private Sakura Life starter home garden and sharing consent persist with revision and isolation',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),sid='demo-1',uid='life-student';
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 assert.ok(m&&Number(m[2])>=1&&Number(m[2])<=65535);
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:m[1],port:Number(m[2]),rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{path=**} { allow read, write: if false; } } }"}});
 let conn;
 try{
  conn=openWalletEmulator(project);let db=conn.db;
  const course='teachingAssignments/demo-wallet-course',batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:true}],[course,{teacherUid:'life-teacher',active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],['profiles/life-teacher',{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  const identities={student:{uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100},teacher:{uid:'life-teacher',email_verified:true}};
  const verifier={async verifyIdToken(t,checkRevoked){assert.equal(checkRevoked,true);if(!identities[t])throw Error('Invalid token');return identities[t]}};
  const act=(action,token='student',student=sid)=>authorizedWalletOperation(db,verifier,token,student,action);
  const read=()=>act({kind:'life-read'});
  const home=(revision,change)=>act({kind:'life-home',revision,change});
  const garden=(revision,change)=>act({kind:'life-garden',revision,change});
  const initial=await read();assert.equal(initial.revision,0);assert.equal(initial.shared,false);
  assert.equal(initial.home.shape,'cottage');assert.deepEqual(initial.garden.plots,[null,null,null]);
  await assert.rejects(act({kind:'life-read'},'teacher'));await assert.rejects(act({kind:'life-read'},'student','demo-2'));
  await assert.rejects(home(0,{kind:'shape',shape:'castle'}));
  await assert.rejects(home(0,{kind:'place',slot:2,item:'mushroom-chair'}));
  await assert.rejects(garden(0,{kind:'harvest',plot:0}));
  assert.equal((await db.doc('sakuraLifeRehearsal/'+sid).get()).exists,false);
  await home(0,{kind:'shape',shape:'treehouse'});
  await home(1,{kind:'place',slot:2,item:'snowman'});
  await home(2,{kind:'pet',pet:'rabbit'});
  await home(3,{kind:'care',care:'feed'});
  await garden(4,{kind:'plant',plot:0,seed:'sakura'});
  for(let revision=5;revision<8;revision++)await garden(revision,{kind:'water',plot:0});
  await garden(8,{kind:'harvest',plot:0});
  await act({kind:'life-sharing',revision:9,enabled:true});
  const attempts=await Promise.allSettled([home(10,{kind:'theme',theme:'magic'}),home(10,{kind:'theme',theme:'mint'})]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const saved=await read();assert.equal(saved.revision,11);assert.equal(saved.shared,true);
  assert.equal(saved.home.pet,'rabbit');assert.equal(saved.home.full,80);
  assert.equal(saved.home.slots[2],'snowman');assert.deepEqual(saved.garden.collection,['sakura']);
  const client=env.authenticatedContext(uid).firestore(),direct=doc(client,'sakuraLifeRehearsal',sid);
  await assertFails(getDoc(direct));await assertFails(setDoc(direct,{revision:999,shared:true}));
  await conn.close();conn=null;conn=openWalletEmulator(project);db=conn.db;
  assert.deepEqual(await read(),saved);
  await assert.rejects(act({kind:'life-sharing',revision:10,enabled:false}));
  const closed=await act({kind:'life-sharing',revision:11,enabled:false});
  assert.equal(closed.shared,false);assert.equal(closed.revision,12);
  assert.equal((await db.doc('sakuraWalletRehearsal/'+sid).get()).exists,false);
  await db.doc('portalConfig/student').update({enabled:false});
  await assert.rejects(read());await assert.rejects(home(12,{kind:'reset'}));
 }finally{if(conn)await conn.close();await env.cleanup()}
});

test('owned Sakura furniture and house persist with teacher gift authorization, reserved balance and recovery ledger',async t=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),sid='demo-1',uid='owned-student',tid='owned-teacher';
 let conn=openWalletEmulator(project),target=openWalletEmulator('demo-gf-wallet-'+randomUUID().slice(0,8));
 let db=conn.db;
 try{
  const course='teachingAssignments/demo-wallet-course',batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:true}],[course,{teacherUid:tid,active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],['profiles/'+tid,{role:'teacher',active:true}],
   ['profiles/other-teacher',{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  const identities={student:{uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100},teacher:{uid:tid,email_verified:true},other:{uid:'other-teacher',email_verified:true}};
  const verifier={async verifyIdToken(t,revoked){assert.equal(revoked,true);if(!identities[t])throw Error('Invalid token');return identities[t]}};
  let operation=0;
  const trace=async(label,fn)=>{
   const started=performance.now();
   try{return await fn()}
   catch(error){t.diagnostic(label+' rejected after '+Math.round(performance.now()-started)+'ms; code='+String(error?.code??'none'));throw error}
   finally{t.diagnostic(label+' settled in '+Math.round(performance.now()-started)+'ms')}
  };
  const act=(action,token='student',student=sid)=>trace('operation-'+(++operation)+'-'+action.kind,()=>authorizedWalletOperation(db,verifier,token,student,action));
  const pair=async(label,action)=>{
   const settled=await Promise.allSettled([act(action),act(action)]);
   const failures=settled.filter(x=>x.status==='rejected');
   if(failures.length)throw new AggregateError(failures.map(x=>x.reason),label+' concurrent operations failed');
   return settled.map(x=>x.value);
  };
  const control={kind:'life-gift-control',item:'mushroom-chair'},claim={kind:'life-gift-claim',item:'mushroom-chair'},house={kind:'house',item:'witch'};
  const wallet=()=>db.doc('sakuraWalletRehearsal/'+sid);
  await assert.rejects(act(control));await assert.rejects(act(control,'other'));
  await assert.rejects(act(claim));await assert.rejects(act(house));
  await act({kind:'attendance',token:sampleQr,at:1000});
  await act({kind:'request',id:'owned-request-1',category:'before',points:1});
  await assert.rejects(act(house));await assert.rejects(act({kind:'furniture',item:'moon-lamp'}));
  await act(control,'teacher');await assert.rejects(act(claim,'teacher'));
  await assert.rejects(act(claim,'student','demo-2'));
  const gifts=await pair('gift-claim',claim);
  assert.equal(gifts.filter(x=>!x.replayed).length,1);
  assert.equal((await wallet().get()).get('balance'),5);assert.equal((await wallet().get()).get('reserved'),5);
  await act({kind:'life-gift-control',item:null},'teacher');
  assert.equal((await act(claim)).replayed,true);
  await assert.rejects(act({kind:'furniture',item:'mushroom-chair'}));
  await act({kind:'review',id:'owned-request-1',decision:'rejected',reason:'Synthetic rejection'},'teacher');
  const houses=await pair('house-purchase',house);
  assert.equal(houses.filter(x=>!x.replayed).length,1);
  assert.equal((await wallet().get()).get('balance'),0);
  assert.deepEqual((await wallet().get()).get('owned').sort(),['mushroom-chair','witch']);
  await act({kind:'life-home',revision:0,change:{kind:'shape',shape:'witch'}});
  const saved=await act({kind:'life-home',revision:1,change:{kind:'place',slot:2,item:'mushroom-chair'}});
  assert.equal(saved.home.shape,'witch');assert.equal(saved.home.slots[2],'mushroom-chair');
  await assert.rejects(act({kind:'life-home',revision:2,change:{kind:'place',slot:3,item:'moon-lamp'}}));
  assert.equal((await wallet().collection('events').get()).size,5);
  await conn.close();conn=null;conn=openWalletEmulator(project);db=conn.db;
  assert.deepEqual(await act({kind:'life-read'}),saved);
  const {exportWalletSnapshot,restoreWalletSnapshot}=await import('../scripts/sakura-wallet-recovery.mjs');
  const snapshot=await trace('wallet-export',()=>exportWalletSnapshot(db,sid));
  assert.equal((await trace('wallet-restore',()=>restoreWalletSnapshot(target.db,sid,JSON.parse(JSON.stringify(snapshot))))).replayed,false);
  assert.deepEqual(await trace('target-export',()=>exportWalletSnapshot(target.db,sid)),snapshot);
  assert.equal((await trace('wallet-replay',()=>restoreWalletSnapshot(target.db,sid,snapshot))).replayed,true);
  await db.doc('portalConfig/student').update({enabled:false});
  await assert.rejects(act(claim));await assert.rejects(act(house));await assert.rejects(act(control,'teacher'));
 }finally{if(conn)await conn.close();await target.close()}
});

test('persistent village restricts peer visits to opted-in active classmates and teacher policy',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 assert.ok(m&&Number(m[2])>=1&&Number(m[2])<=65535);
 const env=await initializeTestEnvironment({projectId:project,firestore:{host:m[1],port:Number(m[2]),rules:"rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{path=**} { allow read, write: if false; } } }"}});
 let conn;
 try{
  conn=openWalletEmulator(project);let db=conn.db;
  const course='teachingAssignments/demo-wallet-course',policy='sakuraVillageRehearsal/demo-wallet-course',batch=db.batch();
  batch.set(db.doc('portalConfig/student'),{enabled:true});
  batch.set(db.doc(course),{teacherUid:'village-teacher',active:true});
  for(const [id,uid] of [['demo-1','villager-1'],['demo-2','villager-2']]){
   for(const [path,data] of [
    [course+'/roster/'+id,{studentId:id,active:true}],['students/'+id,{active:true}],
    ['studentPortalBindings/'+uid,{uid,studentId:id,active:true,credentialVersion:'v1',minAuthTime:0}],
    ['studentPortalOwners/'+id,{uid,studentId:id}]
   ])batch.set(db.doc(path),data);
  }
  batch.set(db.doc('profiles/village-teacher'),{role:'teacher',active:true});
  batch.set(db.doc('profiles/other-teacher'),{role:'teacher',active:true});await batch.commit();
  const identity=uid=>({uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100});
  const identities={a:identity('villager-1'),b:identity('villager-2'),teacher:{uid:'village-teacher',email_verified:true},other:{uid:'other-teacher',email_verified:true}};
  const verifier={async verifyIdToken(t,revoked){assert.equal(revoked,true);if(!identities[t])throw Error('Invalid token');return identities[t]}};
  const act=(action,token='a',id='demo-1')=>authorizedWalletOperation(db,verifier,token,id,action);
  const visit={kind:'village-visit',owner:'demo-2'},heart={kind:'village-heart',owner:'demo-2'},control=(revision,festival,visitsEnabled)=>({kind:'village-control',revision,festival,visitsEnabled});
  const owner=(action)=>act(action,'b','demo-2');
  assert.deepEqual(await act({kind:'village-read'}),{revision:0,festival:null,visitsEnabled:true});
  await assert.rejects(act(visit));await assert.rejects(act(heart));
  await assert.rejects(act({...visit,owner:'demo-3'}));await assert.rejects(act({...visit,owner:'demo-1'}));
  await assert.rejects(act(visit,'b'));await assert.rejects(act(visit,'teacher'));
  await assert.rejects(act(control(0,'christmas',false)));await assert.rejects(act(control(0,'christmas',false),'other'));
  await owner({kind:'life-home',revision:0,change:{kind:'shape',shape:'treehouse'}});
  await owner({kind:'life-home',revision:1,change:{kind:'pet',pet:'rabbit'}});
  await owner({kind:'life-sharing',revision:2,enabled:true});
  const shown=await act(visit);
  assert.deepEqual(shown,{home:{shape:'treehouse',theme:'sakura',slots:['bed','desk',null,'plant',null,null],pet:'rabbit'},hearted:false});
  await assert.rejects(act({kind:'life-read'},'a','demo-2'));
  const sent=await Promise.all([act(heart),act(heart)]);
  assert.equal(sent.filter(x=>!x.replayed).length,1);
  assert.equal((await act(visit)).hearted,true);
  assert.equal((await db.doc(policy).collection('hearts').get()).size,1);
  assert.equal((await db.doc(policy).collection('hearts').doc('demo-1_demo-2').get()).get('actor'),'villager-1');
  const client=env.authenticatedContext('villager-1').firestore();
  for(const ref of [doc(client,'sakuraLifeRehearsal','demo-2'),doc(client,'sakuraVillageRehearsal','demo-wallet-course','hearts','demo-1_demo-2')]){
   await assertFails(getDoc(ref));await assertFails(setDoc(ref,{fake:true}));
  }
  assert.deepEqual(await act(control(0,'christmas',false),'teacher'),{revision:1,festival:'christmas',visitsEnabled:false});
  await assert.rejects(act(visit));await assert.rejects(act(heart));
  await assert.rejects(act(control(0,null,true),'teacher'));
  await conn.close();conn=null;conn=openWalletEmulator(project);db=conn.db;
  assert.deepEqual(await act({kind:'village-read'}),{revision:1,festival:'christmas',visitsEnabled:false});
  await act(control(1,null,true),'teacher');assert.equal((await act(visit)).hearted,true);
  await owner({kind:'life-sharing',revision:3,enabled:false});
  await assert.rejects(act(visit));await assert.rejects(act(heart));
  await owner({kind:'life-sharing',revision:4,enabled:true});
  await db.doc(course+'/roster/demo-2').update({active:false});await assert.rejects(act(visit));await assert.rejects(act(heart));
  await db.doc(course+'/roster/demo-2').update({active:true});
  await db.doc('students/demo-2').update({active:false});await assert.rejects(act(visit));
  await db.doc('students/demo-2').update({active:true});
  assert.equal((await act(heart)).replayed,true);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-1').get()).exists,false);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-2').get()).exists,false);
  await db.doc('portalConfig/student').update({enabled:false});
  for(const action of [visit,heart,{kind:'village-read'}])await assert.rejects(act(action));
  await assert.rejects(act(control(2,'magic',true),'teacher'));
 }finally{if(conn)await conn.close();await env.cleanup()}
});

test('dedicated life rehearsal works only with portal closed, explicit local gate and verified scope',async()=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),sid='demo-1',uid='dedicated-student',tid='dedicated-teacher';
 const conn=openWalletEmulator(project),db=conn.db;
 try{
  const course='teachingAssignments/demo-wallet-course',batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:false}],[course,{teacherUid:tid,active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],['profiles/'+tid,{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  const config=db.doc('sakuraLifeConfig/rehearsal'),portal=db.doc('portalConfig/student');
  const valid={enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false};
  const identity={uid,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100};
  const identities={student:identity,stale:{...identity,gradeflowStudentSession:'v0'},teacher:{uid:tid,email_verified:true}};
  const verifier={async verifyIdToken(t,revoked){assert.equal(revoked,true);if(!Object.hasOwn(identities,t))throw Error('Invalid token');return identities[t]}};
  const act=(action,token='student',student=sid)=>authorizedLifeRehearsalOperation(db,verifier,token,student,action);
  const read={kind:'life-read'};
  await assert.rejects(act(read));
  for(const patch of [{enabled:false},{mode:'cloud'},{realScoreWrites:true},{sgsEnabled:true},{extra:true}]){
   await config.set({...valid,...patch});await assert.rejects(act(read));
  }
  for(const key of Object.keys(valid)){const incomplete={...valid};delete incomplete[key];await config.set(incomplete);await assert.rejects(act(read))}
  await config.set(valid);
  assert.equal((await act(read)).revision,0);
  await assert.rejects(authorizedWalletOperation(db,verifier,'student',sid,read));
  await assert.rejects(act(read,'teacher'));await assert.rejects(act(read,'stale'));await assert.rejects(act(read,'revoked'));await assert.rejects(act(read,'student','demo-2'));
  for(const kind of ['request','review','attendance','costume','furniture','house','sgs','score-write'])await assert.rejects(act({kind}));
  const saved=await act({kind:'life-home',revision:0,change:{kind:'pet',pet:'rabbit'}});
  assert.equal(saved.home.pet,'rabbit');assert.equal(saved.revision,1);
  await assert.rejects(act({kind:'life-garden',revision:0,change:{kind:'plant',plot:0,seed:'sakura'}}));
  assert.equal((await act({kind:'profile-read'})).revision,0);
  await assert.rejects(act({kind:'village-control',revision:0,festival:'magic',visitsEnabled:false}));
  assert.equal((await act({kind:'village-control',revision:0,festival:'magic',visitsEnabled:false},'teacher')).visitsEnabled,false);
  await portal.set({enabled:true});await assert.rejects(act(read));
  await portal.set({enabled:false});
  await config.set({...valid,enabled:false});await assert.rejects(act(read));
  await config.set(valid);assert.deepEqual(await act(read),saved);
  assert.equal((await db.doc('sakuraWalletRehearsal/'+sid).get()).exists,false);
  assert.equal((await portal.get()).get('enabled'),false);
 }finally{await conn.close()}
});

test('local UI adapter binds dedicated emulator operations to one verified actor and revision stream',async()=>{
 const {createRehearsalUiAdapter:create}=await import('../scripts/sakura-life-ui-adapter.mjs');
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),conn=openWalletEmulator(project),db=conn.db;
 const sid='demo-1',uid='adapter-student',tid='adapter-teacher',course='teachingAssignments/demo-wallet-course';
 const valid={enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false};
 let ui,other,teacher;
 try{
  const batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:false}],['sakuraLifeConfig/rehearsal',valid],
   [course,{teacherUid:tid,active:true}],[course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   [course+'/roster/demo-2',{studentId:'demo-2',active:true}],['students/demo-2',{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],['profiles/'+tid,{role:'teacher',active:true}],
   ['studentPortalBindings/other-student',{uid:'other-student',studentId:'demo-2',active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/demo-2',{uid:'other-student',studentId:'demo-2'}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  const studentIdentity=id=>({uid:id,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100});
  const identities={student:studentIdentity(uid),other:studentIdentity('other-student'),teacher:{uid:tid,email_verified:true}};
  const verifier={async verifyIdToken(token,revoked){assert.equal(revoked,true);if(!Object.hasOwn(identities,token))throw Error('Invalid token');return identities[token]}};
  const bind=(token,student)=>create(action=>authorizedLifeRehearsalOperation(db,verifier,token,student,action));
  ui=bind('student',sid);other=bind('other','demo-2');teacher=bind('teacher',sid);
  for(const scope of ['life','profile','village'])await ui.load(scope);
  assert.equal(ui.snapshot().life.revision,0);
  await ui.home({kind:'pet',pet:'rabbit'});
  await ui.garden({kind:'plant',plot:0,seed:'sakura'});
  await ui.animal('bear');
  assert.equal(ui.snapshot().life.revision,2);
  assert.equal(ui.snapshot().profile.revision,1);
  assert.equal(ui.snapshot().village.revision,0);
  await ui.sharing(true);
  await other.load('life');assert.equal(other.snapshot().life.home.pet,'cat');assert.equal(other.snapshot().life.revision,0);
  await other.load('profile');assert.equal(other.snapshot().profile.animal,'cat');
  await assert.rejects(ui.villageControl('magic',false));
  assert.equal(ui.snapshot().life,null);
  await assert.rejects(teacher.load('life'));
  // Teacher mutation needs a read revision; dedicated service village-read is student scoped.
  // Obtain policy through the verified student path; no teacher UI bypass is introduced.
  const policy=(await ui.load('village')).state;
  await authorizedLifeRehearsalOperation(db,verifier,'teacher',sid,{kind:'village-control',revision:policy.revision,festival:'magic',visitsEnabled:false});
  await ui.load('village');assert.equal(ui.snapshot().village.festival,'magic');assert.equal(ui.snapshot().village.visitsEnabled,false);
  await ui.load('life');
  const second=bind('student',sid);
  try{
   await second.load('life');
   await ui.home({kind:'theme',theme:'mint'});
   await assert.rejects(second.home({kind:'theme',theme:'magic'}),/Stale life revision/);
   assert.equal(second.snapshot().life,null);
   await second.load('life');assert.equal(second.snapshot().life.home.theme,'mint');
  }finally{second.close()}
  await db.doc('sakuraLifeConfig/rehearsal').set({...valid,enabled:false});
  await assert.rejects(ui.load('life'));assert.equal(ui.snapshot().life,null);
  await db.doc('sakuraLifeConfig/rehearsal').set(valid);
  ui.close();await assert.rejects(ui.load('life'));
  const reopened=bind('student',sid);
  try{await reopened.load('life');assert.equal(reopened.snapshot().life.home.pet,'rabbit');assert.equal(reopened.snapshot().life.garden.plots[0].seed,'sakura');assert.equal(reopened.snapshot().life.shared,true)}finally{reopened.close()}
  assert.equal((await db.doc('sakuraWalletRehearsal/'+sid).get()).exists,false);
  assert.equal((await db.doc('portalConfig/student').get()).get('enabled'),false);
 }finally{ui?.close();other?.close();teacher?.close();await conn.close()}
});

test('dedicated village manager reads policy, protects consent and grants one free gift without spending',async()=>{
 const {createVillageSession:create}=await import('../scripts/sakura-village-session.mjs');
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),conn=openWalletEmulator(project),db=conn.db,course='teachingAssignments/demo-wallet-course';
 const valid={enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false};
 const batch=db.batch();
 batch.set(db.doc('portalConfig/student'),{enabled:false});
 batch.set(db.doc('sakuraLifeConfig/rehearsal'),valid);
 batch.set(db.doc(course),{teacherUid:'teacher-1',active:true});
 batch.set(db.doc('profiles/teacher-1'),{role:'teacher',active:true});
 batch.set(db.doc('profiles/teacher-2'),{role:'teacher',active:true});
 for(const sid of ['demo-1','demo-2']){
  const uid='uid-'+sid;
  for(const [path,data] of [[course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],['studentPortalOwners/'+sid,{uid,studentId:sid}]])batch.set(db.doc(path),data);
 }
 const verifier={async verifyIdToken(token,revoked){assert.equal(revoked,true);if(['teacher-1','teacher-2'].includes(token))return {uid:token,email_verified:true};if(!['uid-demo-1','uid-demo-2'].includes(token))throw Error('Invalid token');return {uid:token,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100}}};
 const bind=(token,sid)=>action=>authorizedLifeRehearsalOperation(db,verifier,token,sid,action);
 const owner=bind('uid-demo-2','demo-2'),student=create(bind('uid-demo-1','demo-1')),teacher=create(bind('teacher-1','demo-1')),outsider=create(bind('teacher-2','demo-1'));
 try{
  await batch.commit();
  await assert.rejects(student.teacherRead());await assert.rejects(outsider.teacherRead());await assert.rejects(teacher.giftRead());
  await teacher.teacherRead();assert.equal(teacher.snapshot().policy.revision,0);
  await teacher.teacherControl('magic',true);
  await student.studentRead();assert.equal(student.snapshot().policy.festival,'magic');
  await assert.rejects(student.visit('demo-2'));
  await owner({kind:'life-sharing',revision:0,enabled:true});
  await student.visit('demo-2');assert.deepEqual(Object.keys(student.snapshot().peer.home).sort(),['pet','shape','slots','theme']);
  await student.heart();await student.visit('demo-2');assert.equal(student.snapshot().peer.hearted,true);
  assert.throws(()=>student.heart());
  await owner({kind:'life-sharing',revision:1,enabled:false});
  await assert.rejects(student.visit('demo-2'));assert.equal(student.snapshot().peer,null);
  const inventory=()=>bind('uid-demo-1','demo-1')({kind:'life-inventory-read'});
  const initialInventory=await inventory();
  assert.deepEqual(Object.keys(initialInventory).sort(),['costumes','furniture','houses']);
  assert.ok(initialInventory.costumes.includes('starter-matcha'));
  assert.ok(!initialInventory.costumes.includes('magic-academy'));
  assert.ok(!initialInventory.furniture.includes('mushroom-chair'));
  await assert.rejects(bind('teacher-1','demo-1')({kind:'life-inventory-read'}));
  await assert.rejects(bind('uid-demo-2','demo-1')({kind:'life-inventory-read'}));
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-1').get()).exists,false);
  await teacher.giftControl('mushroom-chair');
  await student.giftRead();assert.equal(student.snapshot().gift.claimable,true);
  await student.claim();assert.equal(student.snapshot().gift.claimable,false);assert.throws(()=>student.claim());
  assert.ok((await inventory()).furniture.includes('mushroom-chair'));
  assert.ok(!(await bind('uid-demo-2','demo-2')({kind:'life-inventory-read'})).furniture.includes('mushroom-chair'));
  await student.giftRead();assert.equal(student.snapshot().gift.claimable,false);
  const w=(await db.doc('sakuraWalletRehearsal/demo-1').get()).data();assert.equal(w.balance,0);assert.deepEqual(w.owned,['mushroom-chair']);
  assert.equal((await db.doc('sakuraWalletRehearsal/demo-1').collection('events').get()).size,1);
  await teacher.teacherRead();await teacher.teacherControl('christmas',false);
  await owner({kind:'life-sharing',revision:2,enabled:true});
  await assert.rejects(student.visit('demo-2'));
  await teacher.giftControl(null);await student.giftRead();assert.equal(student.snapshot().gift.item,null);
  assert.deepEqual((await db.doc('sakuraWalletRehearsal/demo-1').get()).data(),w);
  await db.doc('sakuraLifeConfig/rehearsal').set({...valid,enabled:false});
  await assert.rejects(teacher.teacherRead());assert.equal(teacher.snapshot().policy,null);
  assert.equal((await db.doc('portalConfig/student').get()).get('enabled'),false);
 }finally{student.close();teacher.close();outsider.close();await conn.close()}
});
