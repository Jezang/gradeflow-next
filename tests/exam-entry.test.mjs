import test from 'node:test';import assert from 'node:assert/strict';import {matchesExamPeriod,parseExamEntry,reviewExamEntries,sameExamPrevious} from '../lib/exam-entry.ts';
test('midterm/final remain separate, ambiguous titles never auto-select',()=>{assert.equal(matchesExamPeriod('สอบกลางภาค','midterm'),true);assert.equal(matchesExamPeriod('สอบปลายภาค','midterm'),false);assert.equal(matchesExamPeriod('Mid-term','midterm'),false);assert.equal(matchesExamPeriod('กลางภาค / ปลายภาค','final'),false);assert.equal(matchesExamPeriod('Final Exam','final'),true)});
test('blank leaves original untouched and zero is a real grade',()=>{assert.deepEqual(parseExamEntry('',20),{state:'blank'});assert.deepEqual(parseExamEntry('0',20),{state:'valid',score:0});for(const raw of ['21','-1','Infinity','1e1'])assert.equal(parseExamEntry(raw,20).state,'invalid')});
test('review refuses stale scores, recognizes same and allows explicit edit',()=>{const p={score:10,submitted:true,auditId:'v1',updatedAt:1};const current=new Map([['a',p],['b',null],['c',p]]);const r=reviewExamEntries([{id:'a',raw:'12',previous:p},{id:'b',raw:'0',previous:null},{id:'c',raw:'12',previous:{...p,auditId:'old'}}],current,20);assert.deepEqual(r.map(x=>x.state),['ready','ready','stale']);assert.equal(sameExamPrevious(null,p),false);assert.equal(reviewExamEntries([{id:'a',raw:'10',previous:p}],current,20)[0].state,'same');assert.throws(()=>reviewExamEntries([{id:'a',raw:'10',previous:p},{id:'a',raw:'12',previous:p}],current,20))});

import {startExamRehearsal,tickExam,recordExamSignal,enterExamFullscreen,submitExamRehearsal,summarizeExamSignals} from '../lib/online-exam-rehearsal.ts';
test('exam rehearsal logs visibility, fullscreen and connection transitions without declaring cheating',()=>{
 let s=startExamRehearsal(1000,60,true);
 for(const [kind,at] of [['hidden',2000],['hidden',2100],['visible',3000],['fullscreen-exit',4000],['fullscreen-exit',4100],['offline',5000],['online',6000]])s=recordExamSignal(s,{kind,at});
 assert.deepEqual(s.events.map(e=>e.kind),['hidden','visible','fullscreen-exit','offline','online']);
 assert.deepEqual(summarizeExamSignals(s),{visibility:1,fullscreen:1,connection:1,dropped:0,disposition:'teacher-review-only'});
 s=enterExamFullscreen(s,7000);assert.equal(s.fullscreen,true);
});
test('exam rehearsal uses fixed deadline, rejects stale signals and stops logging after completion',()=>{
 let s=startExamRehearsal(1000,5);
 s=recordExamSignal(s,{kind:'hidden',at:2000});s=recordExamSignal(s,{kind:'visible',at:1500});assert.equal(s.hidden,true);
 assert.equal(tickExam(s,6000).status,'expired');
 assert.equal(submitExamRehearsal(s,6000).status,'expired');
 s=submitExamRehearsal(s,3000);assert.equal(s.status,'submitted');
 assert.equal(recordExamSignal(s,{kind:'visible',at:4000}),s);
 assert.throws(()=>startExamRehearsal(0,0));
});
test('exam rehearsal bounds retained events and reports dropped events',()=>{
 let s=startExamRehearsal(0,3600);
 for(let i=1;i<=250;i++)s=recordExamSignal(s,{kind:i%2?'hidden':'visible',at:i});
 assert.equal(s.events.length,200);assert.equal(s.dropped,50);
});

test('return notice records observed duration and deduplicates lifecycle events',()=>{
 let s=startExamRehearsal(1000,60);
 s=recordExamSignal(s,{kind:'hidden',at:2000});
 s=recordExamSignal(s,{kind:'hidden',at:2100});
 s=recordExamSignal(s,{kind:'visible',at:4500});
 assert.deepEqual(s.lastReturn,{count:1,hiddenAt:2000,returnedAt:4500,durationMs:2500});
 s=recordExamSignal(s,{kind:'visible',at:4600});assert.equal(s.lastReturn.count,1);
 s=recordExamSignal(s,{kind:'hidden',at:5000});s=recordExamSignal(s,{kind:'visible',at:5000});
 assert.equal(s.lastReturn.count,2);assert.equal(s.lastReturn.durationMs,0);
 assert.equal(summarizeExamSignals(s).visibility,2);
});
