import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc} from 'firebase/firestore';
import {openWalletEmulator,applyWalletDemo,sampleQr,requestWalletScore,reviewWalletScore} from '../scripts/sakura-wallet-emulator.mjs';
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
