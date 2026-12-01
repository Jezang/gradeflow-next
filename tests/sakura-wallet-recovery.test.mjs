import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {openWalletEmulator,applyWalletDemo,sampleQr,requestWalletScore,reviewWalletScore} from '../scripts/sakura-wallet-emulator.mjs';
import {exportWalletSnapshot,restoreWalletSnapshot} from '../scripts/sakura-wallet-recovery.mjs';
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
