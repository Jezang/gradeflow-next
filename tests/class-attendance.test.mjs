import test from 'node:test';import assert from 'node:assert/strict';
import {classSessionKey,attendanceSummary,attendanceMeritPreview,validAttendance} from '../lib/class-attendance.ts';
test('date/period scope is deterministic and invalid dates fail',()=>{assert.equal(classSessionKey('2026-12-01','3'),'2026-12-01_3');for(const [d,p] of [['2026-02-30','1'],['2026-12-01','0'],['2026-12-01','13'],['2026-12-01','01']])assert.equal(classSessionKey(d,p),null)});
test('unmarked is not absent and duplicate roster IDs are counted once',()=>{assert.deepEqual(attendanceSummary(['a','a','b','c','d'],new Map([['a','present'],['b','leave'],['c','late'],['out','absent']])),{present:1,late:1,leave:1,absent:0,unmarked:1});assert.equal(validAttendance('constructor'),false)});
test('merit preview bounded; leave is not awarded by attendance rule',()=>{assert.equal(attendanceMeritPreview('present',5,2),5);assert.equal(attendanceMeritPreview('late',5,2),2);assert.equal(attendanceMeritPreview('leave',5,2),0);assert.equal(attendanceMeritPreview('late',2,5),null);assert.equal(attendanceMeritPreview('present',101,2),null)});

import {demoAttendanceHistory,DEMO_COURSE,summarizeAttendanceHistory} from '../lib/attendance-history-demo.ts';
test('attendance history distinguishes unmarked from absent and previews merit without awards',()=>{
 const {roster,sessions}=demoAttendanceHistory(),before=structuredClone(sessions);
 const h=summarizeAttendanceHistory(DEMO_COURSE,roster,sessions,5,2);
 assert.equal(h.writeStatus,'not-written');assert.equal(h.sessionCount,3);assert.equal(h.meritTotal,24);
 assert.deepEqual(h.rows.map(r=>[r.present,r.late,r.leave,r.absent,r.unmarked,r.merit]),[[2,1,0,0,0,12],[1,1,0,1,0,7],[1,0,1,0,1,5]]);
 assert.deepEqual(sessions,before);
});
test('attendance history rejects duplicate sessions, cross-course marks and unknown students',()=>{
 const {roster,sessions}=demoAttendanceHistory();
 for(const rows of [[...sessions,sessions[0]],[{...sessions[0],course:'other'}],[{...sessions[0],marks:[{id:'unknown',status:'present'}]}],[{...sessions[0],marks:[sessions[0].marks[0],sessions[0].marks[0]]}]])assert.throws(()=>summarizeAttendanceHistory(DEMO_COURSE,roster,rows,5,2));
 assert.throws(()=>summarizeAttendanceHistory(DEMO_COURSE,roster,sessions,2,5));
});

import {DEMO_ROOM,demoQr,checkIn,previewWallet,previewExchange} from '../lib/qr-merit-rehearsal.ts';
const qrSession={room:DEMO_ROOM,date:'2026-12-01',period:'2',nonce:'demo-nonce-01',opensAt:1000,lateAt:2000,closesAt:3000};
test('QR rehearsal binds token and student to the session and rejects duplicate and expired scans',()=>{
 const token=demoQr(qrSession), first=checkIn(qrSession,token,'demo-1',1000,[]);
 assert.equal(first[0].status,'present');
 for(const [s,t,id,at] of [[qrSession,token,'demo-1',1500],[qrSession,token,'unknown',1500],[qrSession,token,'demo-2',999],[qrSession,token,'demo-2',3000],[{...qrSession,period:'3'},token,'demo-2',1500],[{...qrSession,nonce:'new-nonce-02'},token,'demo-2',1500]])assert.throws(()=>checkIn(s,t,id,at,first));
 const second=checkIn(qrSession,token,'demo-2',2000,first);
 assert.equal(second[1].status,'late');assert.equal(first.length,1);
});
test('wallet is isolated by student and exchange is a proposal only',()=>{
 const token=demoQr(qrSession), a=checkIn(qrSession,token,'demo-1',1000,[]);
 const marks=checkIn(qrSession,token,'demo-2',2000,a);
 const wallet=previewWallet('demo-1',marks,5,2);
 assert.equal(wallet.balance,5);assert.equal(previewWallet('demo-2',marks,5,2).balance,2);
 assert.throws(()=>previewWallet('demo-1',[...marks,marks[0]],5,2));
 assert.deepEqual(previewExchange(5,1,5,2,1),{status:'pending-teacher-review',cost:5,max:1,writeStatus:'not-written'});
 assert.equal(previewExchange(5,2,5,2,1).status,'ineligible');
 assert.throws(()=>previewExchange(5,0,5,2,1));
 assert.equal(wallet.balance,5);
});

import {newMeritState,requestMerit,decideMerit,walletSummary,updateMeritPolicy,TEACHER} from '../lib/merit-approval-rehearsal.ts';
test('teacher approval deducts demo petals once and respects per-student term and category caps',()=>{
 const empty=newMeritState(),pending=requestMerit(empty,'demo-1','before',1);
 assert.equal(walletSummary(pending,'demo-1').balance,12);
 assert.throws(()=>requestMerit(pending,'demo-1','after',1));
 assert.throws(()=>decideMerit(pending,'demo-request-1','approved','OK','demo-1'));
 assert.throws(()=>decideMerit(pending,'demo-request-1','approved',' ',TEACHER));
 const approved=decideMerit(pending,'demo-request-1','approved','ตรวจสอบแล้ว',TEACHER);
 assert.deepEqual(walletSummary(approved,'demo-1'),{balance:7,spent:5,before:1,after:0,total:1});
 assert.equal(walletSummary(approved,'demo-2').balance,7);
 assert.throws(()=>decideMerit(approved,'demo-request-1','approved','again',TEACHER));
 const second=requestMerit(approved,'demo-1','after',1),done=decideMerit(second,'demo-request-2','approved','OK',TEACHER);
 assert.throws(()=>requestMerit(done,'demo-1','after',1));
 assert.equal(empty.requests.length,0);assert.equal(pending.requests[0].status,'pending');
});
test('rejection preserves wallet and stale requests require re-review after policy change',()=>{
 const pending=requestMerit(newMeritState(),'demo-2','before',1);
 const changed=updateMeritPolicy(pending,{rate:6,cap:2,before:2,after:2},TEACHER);
 assert.throws(()=>decideMerit(changed,'demo-request-1','approved','OK',TEACHER));
 const rejected=decideMerit(changed,'demo-request-1','rejected','เกณฑ์เปลี่ยน',TEACHER);
 assert.equal(walletSummary(rejected,'demo-2').balance,7);
 assert.equal(rejected.requests[0].reviewer,TEACHER);
 assert.throws(()=>requestMerit(rejected,'unknown','before',1));
 assert.throws(()=>requestMerit(rejected,'demo-3','before',1));
 assert.throws(()=>updateMeritPolicy(rejected,{rate:0,cap:2,before:2,after:2},TEACHER));
 assert.throws(()=>updateMeritPolicy(rejected,rejected.policy,'demo-2'));
});

import {costumeSummary,purchaseCostume,equipCostume,resetCostume} from '../lib/merit-approval-rehearsal.ts';
test('costumes share score wallet, respect pending reservations, and equip only owned items',()=>{
 const empty=newMeritState(),pending=requestMerit(empty,'demo-1','before',2);
 assert.equal(costumeSummary(pending,'demo-1').available,2);
 assert.throws(()=>purchaseCostume(pending,'demo-1','magic-academy'));
 assert.throws(()=>equipCostume(empty,'demo-1','sakura-frame'));
 const bought=purchaseCostume(pending,'demo-1','sakura-frame');
 assert.equal(walletSummary(bought,'demo-1').balance,10);
 assert.throws(()=>purchaseCostume(bought,'demo-1','sakura-frame'));
 const done=decideMerit(bought,'demo-request-1','approved','OK',TEACHER);
 assert.equal(walletSummary(done,'demo-1').balance,0);
 const worn=equipCostume(done,'demo-1','sakura-frame');
 assert.equal(costumeSummary(worn,'demo-1').config.frame,'rose');
 assert.equal(costumeSummary(worn,'demo-2').config.frame,'none');
 assert.equal(costumeSummary(resetCostume(worn,'demo-1'),'demo-1').config.frame,'none');
 assert.equal(costumeSummary(resetCostume(worn,'demo-1'),'demo-1').owned.length,costumeSummary(empty,'demo-1').owned.length+1);
 assert.equal(walletSummary(empty,'demo-1').balance,12);
});
test('costume purchase reduces score eligibility and rejected request releases reserved petals',()=>{
 const bought=purchaseCostume(newMeritState(),'demo-1','magic-academy');
 assert.equal(costumeSummary(bought,'demo-1').available,4);
 assert.throws(()=>requestMerit(bought,'demo-1','before',1));
 const pending=requestMerit(newMeritState(),'demo-2','after',1);
 assert.equal(costumeSummary(pending,'demo-2').available,2);
 const rejected=decideMerit(pending,'demo-request-1','rejected','OK',TEACHER);
 assert.equal(costumeSummary(rejected,'demo-2').available,7);
 assert.throws(()=>purchaseCostume(rejected,'demo-2','unknown'));
 assert.throws(()=>purchaseCostume(rejected,'unknown','star-buddy'));
});

test('all students get six free outfits without spending or claiming, even with no available petals',()=>{
 const empty=newMeritState();
 for(const id of ['demo-1','demo-2','demo-3']){
  const start=costumeSummary(empty,id);
  assert.equal(start.owned.length,6);
  for(const item of ['starter-sakura','starter-matcha','starter-lavender','starter-school','christmas-cozy','halloween-pastel']){
   assert.ok(start.owned.includes(item));
   const worn=equipCostume(empty,id,item);
   assert.equal(walletSummary(worn,id).balance,walletSummary(empty,id).balance);
   assert.equal(worn.purchases.length,0);
   assert.throws(()=>purchaseCostume(empty,id,item));
  }
 }
 const pending=requestMerit(empty,'demo-3','before',1);
 assert.equal(costumeSummary(pending,'demo-3').available,0);
 const school=equipCostume(pending,'demo-3','starter-school');
 assert.equal(costumeSummary(school,'demo-3').config.outfit,'uniform');
 assert.equal(costumeSummary(school,'demo-1').config.outfit,'rose');
 assert.equal(costumeSummary(school,'demo-3').reserved,5);
 const approved=decideMerit(school,'demo-request-1','approved','OK',TEACHER);
 assert.equal(walletSummary(approved,'demo-3').balance,0);
 assert.equal(costumeSummary(equipCostume(approved,'demo-3','starter-matcha'),'demo-3').config.outfit,'mint');
});

test('seasonal collections offer free presets and premium rewards with shared balance and ownership',()=>{
 const empty=newMeritState(),free=equipCostume(empty,'demo-3','christmas-cozy');
 assert.equal(costumeSummary(free,'demo-3').config.pet,'cloud');
 assert.equal(walletSummary(free,'demo-3').balance,5);
 assert.equal(costumeSummary(equipCostume(free,'demo-3','halloween-pastel'),'demo-3').config.pet,'slime');
 assert.throws(()=>purchaseCostume(free,'demo-3','christmas-starlight'));
 assert.throws(()=>equipCostume(free,'demo-1','halloween-moon'));
 const paid=purchaseCostume(free,'demo-1','halloween-moon');
 const worn=equipCostume(paid,'demo-1','halloween-moon');
 assert.equal(walletSummary(worn,'demo-1').balance,6);
 assert.equal(costumeSummary(worn,'demo-1').config.hat,'wizard');
 assert.equal(costumeSummary(worn,'demo-2').owned.includes('halloween-moon'),false);
 const pending=requestMerit(empty,'demo-1','before',2);
 assert.throws(()=>purchaseCostume(pending,'demo-1','christmas-starlight'));
 assert.equal(costumeSummary(equipCostume(pending,'demo-1','christmas-cozy'),'demo-1').reserved,10);
});

import {chooseProfileAnimal,profilePreview} from '../lib/merit-approval-rehearsal.ts';
test('profile reflects owned outfits, free animal changes and isolates decorative share fields',()=>{
 const initial=newMeritState();
 const free=equipCostume(initial,'demo-1','starter-school');
 const changed=chooseProfileAnimal(free,'demo-1','rabbit');
 const p=profilePreview(changed,'demo-1');
 assert.equal(p.config.animal,'rabbit');assert.equal(p.config.outfit,'uniform');
 assert.equal(walletSummary(changed,'demo-1').balance,12);
 assert.equal(profilePreview(changed,'demo-2').config.animal,'cat');
 assert.deepEqual(Object.keys(p).sort(),['config','hasRoyalCostume','ownedCount','writeStatus']);
 assert.throws(()=>chooseProfileAnimal(changed,'demo-1','unknown'));
 assert.throws(()=>profilePreview(changed,'unknown'));
 assert.equal(p.hasRoyalCostume,false);
 const owned=purchaseCostume(changed,'demo-1','champion-royal');
 assert.equal(profilePreview(owned,'demo-1').hasRoyalCostume,true);
 assert.equal(profilePreview(owned,'demo-2').hasRoyalCostume,false);
 const dressed=equipCostume(owned,'demo-1','champion-royal');
 assert.equal(profilePreview(dressed,'demo-1').config.hat,'crown');
 assert.equal(profilePreview(dressed,'demo-1').config.animal,'rabbit');
 assert.equal(p.writeStatus,'not-written');
});

import {evaluateAchievements,demoChampionsShowcase} from '../lib/champions-showcase-rehearsal.ts';
test('champion badges reward synthetic verified effort without using petals, grades or purchases',()=>{
 assert.equal(demoChampionsShowcase('demo-1').earnedCount,3);
 assert.equal(demoChampionsShowcase('demo-2').earnedCount,2);
 assert.equal(demoChampionsShowcase('demo-3').earnedCount,1);
 assert.equal(evaluateAchievements({assigned:0,submitted:0,reflections:0,helping:0}).filter(x=>x.earned).length,0);
 assert.throws(()=>evaluateAchievements({assigned:1,submitted:2,reflections:0,helping:0}));
 assert.throws(()=>evaluateAchievements({assigned:3,submitted:3,reflections:-1,helping:0}));
 assert.throws(()=>demoChampionsShowcase('unknown'));
 const before=demoChampionsShowcase('demo-1'),state=purchaseCostume(newMeritState(),'demo-1','champion-royal');
 assert.equal(profilePreview(state,'demo-1').hasRoyalCostume,true);
 assert.deepEqual(demoChampionsShowcase('demo-1'),before);
 assert.equal(before.writeStatus,'not-written');
});

import {createDemoEvent,setDemoEventEnabled,claimDemoEvent,eventStatus} from '../lib/merit-approval-rehearsal.ts';
test('teacher event reward grants are date bounded, free, persistent within demo state and isolated by student',()=>{
 const empty=newMeritState(),input={title:'Christmas Gift',opens:'2026-12-01',closes:'2026-12-25',item:'christmas-starlight'};
 assert.throws(()=>createDemoEvent(empty,input,'demo-1'));
 assert.throws(()=>createDemoEvent(empty,{...input,opens:'2026-02-30'},TEACHER));
 assert.throws(()=>createDemoEvent(empty,{...input,closes:'2026-11-30'},TEACHER));
 assert.throws(()=>createDemoEvent(empty,{...input,item:'starter-sakura'},TEACHER));
 const created=createDemoEvent(empty,input,TEACHER),id=created.events[0].id;
 assert.equal(eventStatus(created.events[0],'2026-12-01'),'open');
 assert.throws(()=>claimDemoEvent(created,id,'demo-3','2026-11-30'));
 assert.throws(()=>claimDemoEvent(created,id,'demo-3','2026-12-26'));
 assert.throws(()=>claimDemoEvent(created,id,'unknown','2026-12-01'));
 const paused=setDemoEventEnabled(created,id,false,TEACHER);
 assert.throws(()=>claimDemoEvent(paused,id,'demo-3','2026-12-01'));
 assert.throws(()=>setDemoEventEnabled(paused,id,true,'demo-3'));
 const reopened=setDemoEventEnabled(paused,id,true,TEACHER);
 const pending=requestMerit(reopened,'demo-3','before',1);
 const granted=claimDemoEvent(pending,id,'demo-3','2026-12-25');
 assert.equal(walletSummary(granted,'demo-3').balance,5);
 assert.equal(costumeSummary(granted,'demo-3').reserved,5);
 assert.equal(granted.purchases.length,0);
 assert.throws(()=>claimDemoEvent(granted,id,'demo-3','2026-12-25'));
 assert.equal(costumeSummary(granted,'demo-2').owned.includes(input.item),false);
 assert.equal(costumeSummary(equipCostume(granted,'demo-3',input.item),'demo-3').config.hat,'beret');
 assert.equal(costumeSummary(setDemoEventEnabled(granted,id,false,TEACHER),'demo-3').owned.includes(input.item),true);
 assert.equal(empty.events.length,0);
});
test('same event item cannot be acquired twice through gifts and store purchases',()=>{
 const input={title:'Gift',opens:'2026-12-01',closes:'2026-12-25',item:'christmas-starlight'};
 const created=createDemoEvent(newMeritState(),input,TEACHER),id=created.events[0].id;
 const bought=purchaseCostume(created,'demo-1',input.item);
 assert.throws(()=>claimDemoEvent(bought,id,'demo-1','2026-12-01'));
 const gifted=claimDemoEvent(created,id,'demo-1','2026-12-01');
 assert.throws(()=>purchaseCostume(gifted,'demo-1',input.item));
 const another=createDemoEvent(gifted,input,TEACHER);
 assert.throws(()=>claimDemoEvent(another,another.events[1].id,'demo-1','2026-12-01'));
 assert.equal(walletSummary(gifted,'demo-1').balance,12);
});

import {DEMO_QR_SESSION} from '../lib/qr-merit-rehearsal.ts';
import {DEFAULT_MERIT_POLICY,attendanceCredit,recordMeritCheckin} from '../lib/merit-approval-rehearsal.ts';
test('unified wallet earns from validated attendance and spends the same credit only once',()=>{
 const empty=newMeritState(DEFAULT_MERIT_POLICY,'zero'),token=demoQr(DEMO_QR_SESSION);
 assert.equal(walletSummary(empty,'demo-1').balance,0);
 assert.throws(()=>requestMerit(empty,'demo-1','before',1));
 assert.throws(()=>recordMeritCheckin(empty,'wrong','demo-1',1000));
 assert.throws(()=>recordMeritCheckin(empty,token,'demo-1',3000));
 const earned=recordMeritCheckin(empty,token,'demo-1',1000);
 assert.equal(attendanceCredit(earned,'demo-1').balance,5);
 assert.equal(walletSummary(earned,'demo-1').balance,5);
 assert.equal(walletSummary(earned,'demo-2').balance,0);
 assert.throws(()=>recordMeritCheckin(earned,token,'demo-1',2000));
 const pending=requestMerit(earned,'demo-1','before',1);
 assert.equal(costumeSummary(pending,'demo-1').available,0);
 assert.throws(()=>purchaseCostume(pending,'demo-1','sakura-frame'));
 const approved=decideMerit(pending,'demo-request-1','approved','OK',TEACHER);
 assert.equal(walletSummary(approved,'demo-1').balance,0);
 assert.equal(attendanceCredit(approved,'demo-1').balance,5);
 assert.throws(()=>recordMeritCheckin(approved,token,'demo-1',1000));
 const late=recordMeritCheckin(approved,token,'demo-2',2000);
 assert.equal(walletSummary(late,'demo-2').balance,2);
 const bought=purchaseCostume(late,'demo-2','sakura-frame');
 assert.equal(walletSummary(bought,'demo-2').balance,0);
 assert.equal(walletSummary(bought,'demo-1').balance,0);
 assert.throws(()=>requestMerit(bought,'demo-2','before',1));
 assert.equal(empty.attendance.length,0);
});
