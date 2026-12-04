import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {openWalletEmulator,applyWalletDemo,sampleQr,requestWalletScore,reviewWalletScore} from '../scripts/sakura-wallet-emulator.mjs';
import {Timestamp} from 'firebase-admin/firestore';
import {exportLifeSnapshot,restoreLifeSnapshot,exportWalletSnapshot,restoreWalletSnapshot} from '../scripts/sakura-wallet-recovery.mjs';
import {traceRecoveryOperation,traceRecoveryTransactions} from './sakura-recovery-transaction-trace.mjs';
const open=()=>openWalletEmulator('demo-gf-wallet-'+randomUUID().slice(0,8));
const qr={kind:'attendance',token:sampleQr,at:1000};
function alter(snapshot,fn){
 const copy=JSON.parse(JSON.stringify(snapshot));fn(copy.payload);
 copy.sha256=createHash('sha256').update(JSON.stringify(copy.payload)).digest('hex');return copy;
}
test('wallet restore preserves ledger, costumes, requests and reservations without double credit',async()=>{
 const source=open(),target=open(),conflict=open();
 try{
  const a=source.db,b=target.db,c=conflict.db;
  for(const sid of ['demo-1','demo-2','demo-3'])await applyWalletDemo(a,sid,sid,qr);
  await requestWalletScore(a,'demo-1','demo-1','recover-001','before',1);
  await reviewWalletScore(a,'demo-teacher','demo-1','recover-001','approved','Synthetic review');
  await requestWalletScore(a,'demo-2','demo-2','recover-002','after',1);
  await requestWalletScore(a,'demo-3','demo-3','recover-003','after',1);
  await reviewWalletScore(a,'demo-teacher','demo-3','recover-003','rejected','Synthetic rejection');
  await applyWalletDemo(a,'demo-3','demo-3',{kind:'costume',item:'sakura-frame'});
  const snapshots=await Promise.all(['demo-1','demo-2','demo-3'].map(sid=>exportWalletSnapshot(a,sid)));
  for(const snapshot of snapshots){
   const sid=snapshot.payload.student,serialized=JSON.parse(JSON.stringify(snapshot));
   const restored=await restoreWalletSnapshot(b,sid,serialized);
   assert.equal(restored.replayed,false);
   assert.deepEqual(await exportWalletSnapshot(b,sid),snapshot);
   assert.equal((await restoreWalletSnapshot(b,sid,serialized)).replayed,true);
   assert.equal((await applyWalletDemo(b,sid,sid,qr)).replayed,true);
  }
  assert.equal((await b.doc('sakuraWalletRehearsal/demo-1').get()).get('balance'),0);
  assert.equal((await b.doc('sakuraWalletRehearsal/demo-2').get()).get('reserved'),5);
  await assert.rejects(applyWalletDemo(b,'demo-2','demo-2',{kind:'costume',item:'sakura-frame'}));
  assert.equal((await reviewWalletScore(b,'demo-teacher','demo-1','recover-001','approved','Synthetic review')).replayed,true);
  assert.equal((await applyWalletDemo(b,'demo-3','demo-3',{kind:'costume',item:'sakura-frame'})).replayed,true);
  await reviewWalletScore(b,'demo-teacher','demo-2','recover-002','rejected','After recovery');
  await assert.rejects(restoreWalletSnapshot(b,'demo-2',snapshots[1]));
  assert.equal((await b.doc('sakuraWalletRehearsal/demo-2').get()).get('reserved'),0);
  await assert.rejects(restoreWalletSnapshot(c,'demo-2',snapshots[0]));
  await assert.rejects(restoreWalletSnapshot(c,'demo-1',{...snapshots[0],sha256:'bad'}));
  await assert.rejects(restoreWalletSnapshot(c,'demo-1',alter(snapshots[0],p=>p.wallet.balance=99)));
  await assert.rejects(restoreWalletSnapshot(c,'demo-1',alter(snapshots[0],p=>p.events.pop())));
  await assert.rejects(restoreWalletSnapshot(c,'demo-1',alter(snapshots[0],p=>p.requests[0].data.writeStatus='written')));
  assert.equal((await c.doc('sakuraWalletRehearsal/demo-1').get()).exists,false);
  await applyWalletDemo(c,'demo-1','demo-1',qr);
  await assert.rejects(restoreWalletSnapshot(c,'demo-1',snapshots[0]));
  assert.equal((await c.doc('sakuraWalletRehearsal/demo-1').get()).get('balance'),5);
 }finally{await Promise.all([source.close(),target.close(),conflict.close()])}
});

// Keep the original concurrent regression; add a sequential control using independent synthetic fixtures.
for(const mode of ['concurrent','sequential','concurrent-repeat-2','concurrent-repeat-3'])test('v2 life bundle restores house, pet, garden, avatar and wallet atomically without restoring consent'+(mode==='concurrent'?'':' ('+mode+' control)'),async t=>{
 const step=async(label,fn)=>{
  const start=performance.now();
  try{const value=await traceRecoveryOperation(mode,label,fn);t.diagnostic(mode+' '+label+' resolved in '+Math.round(performance.now()-start)+'ms');return value}
  catch(error){t.diagnostic(mode+' '+label+' rejected in '+Math.round(performance.now()-start)+'ms; code='+String(error?.code??'domain'));throw error}
 };
 // Infrastructure errors must never satisfy an expected domain rejection.
 const rejectsDomain=(label,fn,message)=>assert.rejects(()=>step(label,fn),error=>error instanceof Error&&error.code===undefined&&error.message===message);
 const source=open(),target=open(),conflict=open(),sid='demo-1';
 try{
  const a=traceRecoveryTransactions(source.db),b=traceRecoveryTransactions(target.db),c=traceRecoveryTransactions(conflict.db);
  const wallet=db=>db.doc('sakuraWalletRehearsal/'+sid),life=db=>db.doc('sakuraLifeRehearsal/'+sid),profile=db=>db.doc('sakuraProfileRehearsal/'+sid);
  const audit={updatedBy:'fixture-student',updatedAt:Timestamp.fromMillis(1000)};
  const home={shape:'witch',theme:'magic',slots:['bed','desk','snowman','plant',null,null],pet:'rabbit',full:80,clean:60,happy:100,rest:60};
  const garden={plots:[{seed:'sakura',growth:2},null,null],collection:['lavender']};
  await step('seed attendance',()=>applyWalletDemo(a,sid,sid,qr));
  await step('seed house',()=>applyWalletDemo(a,sid,sid,{kind:'house',item:'witch'}));
  await life(a).set({revision:4,home,garden,shared:true,...audit});
  await profile(a).set({revision:2,animal:'rabbit',slots:{outfit:'starter-matcha'},...audit});
  const snap=await step('export source',()=>exportLifeSnapshot(a,sid));
  assert.equal(snap.payload.version,2);
  assert.equal(snap.payload.life.shared,false);
  assert.equal((await life(a).get()).get('shared'),true);
  await rejectsDomain('wrong scope',()=>restoreLifeSnapshot(c,'demo-2',snap),'Invalid life snapshot scope');
  await rejectsDomain('bad hash',()=>restoreLifeSnapshot(c,sid,{...snap,sha256:'invalid'}),'Snapshot integrity mismatch');
  await rejectsDomain('unowned home',()=>restoreLifeSnapshot(c,sid,alter(snap,p=>p.life.home.shape='castle')),'Invalid or unowned home');
  await rejectsDomain('invalid garden',()=>restoreLifeSnapshot(c,sid,alter(snap,p=>p.life.garden.plots[0].growth=9)),'Invalid garden');
  await rejectsDomain('shared consent',()=>restoreLifeSnapshot(c,sid,alter(snap,p=>p.life.shared=true)),'Unexpected or nonprivate snapshot data');
  await rejectsDomain('unowned avatar',()=>restoreLifeSnapshot(c,sid,alter(snap,p=>p.profile.slots.frame='champion-royal')),'Invalid profile ownership or slot');
  await rejectsDomain('invalid wallet',()=>restoreLifeSnapshot(c,sid,alter(snap,p=>p.wallet.balance=100)),'Ledger mismatch');
  assert.equal((await life(c).get()).exists,false);
  assert.equal((await wallet(c).get()).exists,false);
  await profile(c).set({revision:1,animal:'cat',slots:{},...audit});
  await rejectsDomain('destination conflict',()=>restoreLifeSnapshot(c,sid,snap),'Destination not empty or differs');
  assert.equal((await wallet(c).get()).exists,false);
  assert.equal((await life(c).get()).exists,false);
  const first=()=>step('restore A',()=>restoreLifeSnapshot(b,sid,snap));
  const second=()=>step('restore B',()=>restoreLifeSnapshot(b,sid,JSON.parse(JSON.stringify(snap))));
  let results;
  if(mode.startsWith('concurrent')){
   const settled=await Promise.allSettled([first(),second()]);
   const failures=settled.filter(x=>x.status==='rejected').map(x=>x.reason);
   if(failures.length)throw new AggregateError(failures,'Concurrent restore failed: '+failures.map(e=>String(e?.code??'domain')+' '+e.message).join('; '));
   results=settled.map(x=>x.value);
  }else results=[await first(),await second()];
  assert.equal(results.filter(x=>!x.replayed).length,1);
  assert.deepEqual(await step('export restored destination',()=>exportLifeSnapshot(b,sid)),snap);
  assert.deepEqual((await life(b).get()).get('home'),home);
  assert.deepEqual((await life(b).get()).get('garden'),garden);
  assert.equal((await life(b).get()).get('shared'),false);
  assert.equal((await profile(b).get()).get('animal'),'rabbit');
  assert.equal((await wallet(b).get()).get('balance'),0);
  assert.equal((await step('attendance replay',()=>applyWalletDemo(b,sid,sid,qr))).replayed,true);
  assert.equal((await step('house replay',()=>applyWalletDemo(b,sid,sid,{kind:'house',item:'witch'}))).replayed,true);
  assert.equal((await wallet(b).collection('events').get()).size,2);
  await life(b).update({shared:true});
  await rejectsDomain('changed consent',()=>restoreLifeSnapshot(b,sid,snap),'Destination not empty or differs');
  assert.equal((await life(b).get()).get('shared'),true);
  const freeSid='demo-2',free=a.doc('sakuraLifeRehearsal/'+freeSid);
  await free.set({revision:1,home:{...home,shape:'treehouse'},garden,shared:false,...audit});
  const freeSnap=await step('export free bundle',()=>exportLifeSnapshot(a,freeSid));
  assert.equal(freeSnap.payload.wallet,null);
  assert.equal((await step('restore free bundle',()=>restoreLifeSnapshot(b,freeSid,freeSnap))).documents,1);
  assert.deepEqual(await step('export restored free bundle',()=>exportLifeSnapshot(b,freeSid)),freeSnap);
  assert.equal((await b.doc('sakuraWalletRehearsal/'+freeSid).get()).exists,false);
 }finally{await Promise.all([source.close(),target.close(),conflict.close()])}
});
