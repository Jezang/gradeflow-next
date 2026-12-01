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
