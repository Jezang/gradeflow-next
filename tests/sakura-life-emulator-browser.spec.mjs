import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {openWalletEmulator,authorizedLifeRehearsalOperation} from '../scripts/sakura-wallet-emulator.mjs';

// Browser-only test fixture. All requests are intercepted; no public or Next.js route.
const origin='http://sakura-rehearsal.invalid';
const modules=['sakura-life-ui-controller.mjs','sakura-life-ui-adapter.mjs','sakura-village-session.mjs'];
const html=`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sakura Life Emulator Test</title><style>
*{box-sizing:border-box}body{margin:0;padding:12px;background:#fff1f6;color:#4c3a4b;font:16px system-ui}main{max-width:640px;margin:auto;display:grid;gap:12px}section{padding:14px;border:1px solid #eac4d5;border-radius:18px;background:#fff}button{max-width:100%;padding:10px;margin:4px;border:1px solid #b8cdbb;border-radius:12px;background:#eaf6e9;color:#38483b}output{display:block;overflow-wrap:anywhere}
</style><main><h1>Sakura Life · Emulator</h1><output id="status"></output>
<section><h2>บ้านและโปรไฟล์</h2><output id="life"></output><button id="load">โหลดข้อมูล</button><button id="pet">เลือกกระต่าย</button><button id="plant">ปลูกซากุระ</button><button id="animal">ตัวละครหมี</button></section>
<section><h2>หมู่บ้าน</h2><output id="village"></output><button id="visit">เยี่ยมบ้านเพื่อน</button><button id="heart">ส่งหัวใจ</button><button id="gift">ดูของขวัญ</button><button id="claim">รับของขวัญ</button></section></main>
<script type="module">
import {createLifeController} from '/sakura-life-ui-controller.mjs';
import {createVillageSession} from '/sakura-village-session.mjs';
const by=id=>document.getElementById(id);
const operation=action=>window.rehearsalOperation(action);
const controller=createLifeController(()=>operation,s=>{
 by('status').textContent=s.status;
 by('life').textContent=s.life&&s.profile?[s.life.home.pet,s.life.garden.plots[0]?.seed??'-',s.profile.animal].join(' / '):'';
});
const village=createVillageSession(operation);
const show=()=>{const s=village.snapshot();by('village').textContent=s.peer?s.peer.home.pet+' / '+(s.peer.hearted?'hearted':'not-hearted'):s.gift?s.gift.item+' / '+s.gift.claimable:''};
const wire=(id,fn)=>by(id).addEventListener('click',async()=>{try{await fn();show()}catch{by('status').textContent='denied';show()}});
wire('load',()=>controller.reload());wire('pet',()=>controller.home({kind:'pet',pet:'rabbit'}));wire('plant',()=>controller.garden({kind:'plant',plot:0,seed:'sakura'}));wire('animal',()=>controller.animal('bear'));
wire('visit',()=>village.visit('demo-2'));wire('heart',()=>village.heart());wire('gift',()=>village.giftRead());wire('claim',()=>village.claim());
await controller.open('fixed-fixture');document.body.dataset.ready='true';
</script>`;

test('browser Life/Profile/Village uses bound local emulator service only',async({page})=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8);
 const conn=openWalletEmulator(project),db=conn.db,course='teachingAssignments/demo-wallet-course';
 const blocked=[];
 try{
  const batch=db.batch();
  for(const [path,data] of [['portalConfig/student',{enabled:false}],['sakuraLifeConfig/rehearsal',{enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false}],[course,{teacherUid:'teacher-fixture',active:true}],['profiles/teacher-fixture',{role:'teacher',active:true}]])batch.set(db.doc(path),data);
  for(const sid of ['demo-1','demo-2']){
   const uid='uid-'+sid;
   for(const [path,data] of [[course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],['studentPortalOwners/'+sid,{uid,studentId:sid}]])batch.set(db.doc(path),data);
  }
  await batch.commit();
  const verifier={async verifyIdToken(token,revoked){expect(revoked).toBe(true);if(token==='teacher-fixture')return {uid:token,email_verified:true};if(!['uid-demo-1','uid-demo-2'].includes(token))throw Error('Invalid fixture');return {uid:token,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100}}};
  const call=(token,sid,action)=>authorizedLifeRehearsalOperation(db,verifier,token,sid,action);
  // Actor and student are fixed in the trusted Node test, never supplied by page payload.
  await page.exposeBinding('rehearsalOperation',({frame},action)=>{
   if(frame!==page.mainFrame()||new URL(frame.url()).origin!==origin)throw Error('Untrusted frame');
   return call('uid-demo-1','demo-1',action);
  });
  await page.context().route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(req.method()==='GET'&&url.origin===origin){
    if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    const file=url.pathname.slice(1);
    if(modules.includes(file))return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../scripts/'+file,import.meta.url),'utf8')});
    if(url.pathname==='/favicon.ico')return route.fulfill({status:204});
   }
   blocked.push(req.method()+' '+url.origin);return route.abort();
  });
  await page.setViewportSize({width:320,height:700});
  await page.goto(origin+'/');await expect(page.locator('body')).toHaveAttribute('data-ready','true');
  await expect(page.locator('#life')).toHaveText('cat / - / cat');
  await page.locator('#pet').click();await expect(page.locator('#life')).toHaveText('rabbit / - / cat');
  await page.locator('#plant').click();await expect(page.locator('#life')).toHaveText('rabbit / sakura / cat');
  await page.locator('#animal').click();await expect(page.locator('#life')).toHaveText('rabbit / sakura / bear');
  await page.reload();await expect(page.locator('body')).toHaveAttribute('data-ready','true');
  await expect(page.locator('#life')).toHaveText('rabbit / sakura / bear');
  await page.locator('#visit').click();await expect(page.locator('#status')).toHaveText('denied');
  await call('uid-demo-2','demo-2',{kind:'life-sharing',revision:0,enabled:true});
  await page.locator('#visit').click();await expect(page.locator('#village')).toHaveText('cat / not-hearted');
  await page.locator('#heart').click();await expect(page.locator('#village')).toHaveText('');
  await page.locator('#visit').click();await expect(page.locator('#village')).toHaveText('cat / hearted');
  await call('uid-demo-2','demo-2',{kind:'life-sharing',revision:1,enabled:false});
  await page.locator('#visit').click();await expect(page.locator('#village')).toHaveText('');
  await call('teacher-fixture','demo-1',{kind:'life-gift-control',item:'mushroom-chair'});
  await page.locator('#gift').click();await expect(page.locator('#village')).toHaveText('mushroom-chair / true');
  await page.locator('#claim').click();await expect(page.locator('#village')).toHaveText('mushroom-chair / false');
  const wallet=(await db.doc('sakuraWalletRehearsal/demo-1').get()).data();
  expect(wallet.balance).toBe(0);expect(wallet.owned).toEqual(['mushroom-chair']);
  expect((await db.doc('portalConfig/student').get()).get('enabled')).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  expect(blocked).toEqual([]);
 }finally{await conn.close()}
});

test('teacher browser manager loads policy, handles stale revisions and controls free gifts',async({page})=>{
 const project='demo-gf-wallet-'+randomUUID().slice(0,8),conn=openWalletEmulator(project),db=conn.db,course='teachingAssignments/demo-wallet-course';
 const config={enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false};
 const denied=[];
 const teacherHtml=`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Teacher Village Rehearsal</title>
 <style>*{box-sizing:border-box}body{margin:0;padding:12px;background:#fff1f6;color:#4c3a4b;font:16px system-ui}main{max-width:600px;margin:auto}section{display:grid;gap:12px;padding:12px;background:white;border-radius:16px}button,select{max-width:100%;min-height:44px;font:inherit}output{overflow-wrap:anywhere}</style>
 <main><h1>Teacher Village Manager</h1><section><output id="status" role="status">loading</output><output id="policy"></output><label>เทศกาล<select id="festival"><option value="sakura">Sakura</option><option value="christmas">Christmas</option><option value="magic">Magic</option></select></label><label><input id="visits" type="checkbox"> อนุญาตเยี่ยมบ้าน</label><button id="save">บันทึกนโยบาย</button><button id="reload">โหลดนโยบายใหม่</button><label>ของขวัญ<select id="gift"><option value="">ปิดการแจก</option><option value="mushroom-chair">เก้าอี้เห็ด</option></select></label><button id="gift-save">บันทึกของขวัญ</button></section></main>
 <script type="module">
 import {createVillageSession} from '/sakura-village-session.mjs';
 const v=createVillageSession(action=>window.teacherOperation(action)),by=id=>document.getElementById(id);
 let busy=false;
 const render=()=>{const s=v.snapshot();by('policy').textContent=s.policy?[s.policy.revision,s.policy.festival??'-',s.policy.visitsEnabled,s.gift?.item??'-'].join(' / '):'';if(s.policy){by('festival').value=s.policy.festival??'sakura';by('visits').checked=s.policy.visitsEnabled;by('gift').value=s.gift?.item??'';}by('save').disabled=busy||!s.policy;by('gift-save').disabled=busy||!s.policy;by('reload').disabled=busy;};
 const run=async task=>{if(busy)return;busy=true;by('status').textContent='saving';render();try{await task();by('status').textContent='saved'}catch{by('status').textContent='reload-required'}finally{busy=false;render()}};
 by('reload').onclick=()=>run(()=>v.teacherRead());
 by('save').onclick=()=>{const festival=by('festival').value,visits=by('visits').checked;return run(()=>v.teacherControl(festival,visits))};
 by('gift-save').onclick=()=>{const item=by('gift').value||null;return run(()=>v.giftControl(item))};
 await run(()=>v.teacherRead());document.body.dataset.ready='true';
 </script>`;
 try{
  const batch=db.batch();
  for(const [path,data] of [['portalConfig/student',{enabled:false}],['sakuraLifeConfig/rehearsal',config],[course,{teacherUid:'teacher-fixture',active:true}],['profiles/teacher-fixture',{role:'teacher',active:true}],['profiles/unassigned-teacher',{role:'teacher',active:true}],[course+'/roster/demo-1',{studentId:'demo-1',active:true}],['students/demo-1',{active:true}],['studentPortalBindings/student-fixture',{uid:'student-fixture',studentId:'demo-1',active:true,credentialVersion:'v1',minAuthTime:0}],['studentPortalOwners/demo-1',{uid:'student-fixture',studentId:'demo-1'}]])batch.set(db.doc(path),data);
  await batch.commit();
  const verifier={async verifyIdToken(token,revoked){expect(revoked).toBe(true);if(['teacher-fixture','unassigned-teacher'].includes(token))return {uid:token,email_verified:true};if(token!=='student-fixture')throw Error('Invalid fixture');return {uid:token,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100}}};
  const call=(token,action)=>authorizedLifeRehearsalOperation(db,verifier,token,'demo-1',action);
  await expect(call('student-fixture',{kind:'village-teacher-read'})).rejects.toThrow();
  await expect(call('unassigned-teacher',{kind:'village-teacher-read'})).rejects.toThrow();
  await page.exposeBinding('teacherOperation',({frame},action)=>{
   if(frame!==page.mainFrame()||new URL(frame.url()).origin!==origin)throw Error('Untrusted frame');
   return call('teacher-fixture',action);
  });
  await page.context().route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(req.method()==='GET'&&url.origin===origin){
    if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:teacherHtml});
    if(url.pathname==='/sakura-village-session.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../scripts/sakura-village-session.mjs',import.meta.url),'utf8')});
    if(url.pathname==='/favicon.ico')return route.fulfill({status:204});
   }
   denied.push(req.method()+' '+url.origin);return route.abort();
  });
  await page.setViewportSize({width:320,height:700});
  await page.goto(origin+'/');await expect(page.locator('body')).toHaveAttribute('data-ready','true');
  await expect(page.locator('#policy')).toHaveText('0 / - / true / -');
  await page.locator('#festival').selectOption('magic');
  await page.locator('#visits').uncheck();
  await page.locator('#save').click();await expect(page.locator('#policy')).toHaveText('1 / magic / false / -');
  expect((await call('student-fixture',{kind:'village-read'})).visitsEnabled).toBe(false);
  await call('teacher-fixture',{kind:'village-control',revision:1,festival:'christmas',visitsEnabled:true});
  await page.locator('#save').click();await expect(page.locator('#status')).toHaveText('reload-required');
  await expect(page.locator('#policy')).toHaveText('');await expect(page.locator('#save')).toBeDisabled();
  await page.locator('#reload').click();await expect(page.locator('#policy')).toHaveText('2 / christmas / true / -');
  await page.locator('#gift').selectOption('mushroom-chair');await page.locator('#gift-save').click();
  await expect(page.locator('#policy')).toHaveText('2 / christmas / true / mushroom-chair');
  expect(await call('student-fixture',{kind:'life-gift-read'})).toEqual({item:'mushroom-chair',claimable:true});
  await page.locator('#gift').selectOption('');await page.locator('#gift-save').click();
  await expect(page.locator('#policy')).toHaveText('2 / christmas / true / -');
  expect(await call('student-fixture',{kind:'life-gift-read'})).toEqual({item:null,claimable:false});
  await db.doc('sakuraLifeConfig/rehearsal').set({...config,enabled:false});
  await page.locator('#reload').click();await expect(page.locator('#status')).toHaveText('reload-required');await expect(page.locator('#save')).toBeDisabled();
  expect((await db.doc('sakuraWalletRehearsal/demo-1').get()).exists).toBe(false);
  expect((await db.doc('portalConfig/student').get()).get('enabled')).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  expect(denied).toEqual([]);
 }finally{await conn.close()}
});
