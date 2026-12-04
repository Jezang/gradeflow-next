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

import {validateExamDraft,reviewExamDraft,examWindow} from '../lib/teacher-exam-draft.ts';
const teacherDraft={title:'Synthetic Midterm',room:'DEMO',period:'midterm',opensAt:60000,closesAt:3660000,durationMinutes:30,targetMax:20,shuffleQuestions:true,shuffleOptions:true,questions:[{id:'q1',prompt:'Choose',options:['A','B','C','D'],correct:0,points:2}]};
test('teacher exam draft validates schedule and scoring but never publishes',()=>{
 assert.deepEqual(validateExamDraft(teacherDraft),[]);
 const review=reviewExamDraft(teacherDraft);assert.equal(review.rawMax,2);assert.equal(review.writeStatus,'not-published');
 review.exam.questions[0].points=9;assert.equal(teacherDraft.questions[0].points,2);
 assert.equal(examWindow(teacherDraft,59999),'scheduled');assert.equal(examWindow(teacherDraft,60000),'open');assert.equal(examWindow(teacherDraft,3660000),'closed');
});
test('teacher exam draft rejects reversed windows, excessive duration, bad keys and duplicate questions',()=>{
 const q=teacherDraft.questions[0];
 for(const draft of [{...teacherDraft,closesAt:0},{...teacherDraft,durationMinutes:61},{...teacherDraft,targetMax:0},{...teacherDraft,questions:[{...q,correct:4}]},{...teacherDraft,questions:[{...q,options:['A','a','B','C']}]},{...teacherDraft,questions:[q,q]},{...teacherDraft,questions:[]}]){
  assert.ok(validateExamDraft(draft).length>0);assert.throws(()=>reviewExamDraft(draft));
 }
});

import {buildSyntheticExamForm,gradeSyntheticForm} from '../lib/exam-randomizer.ts';
test('randomized forms retain correct option mapping without leaking answer keys',()=>{
 const d={...teacherDraft,questions:[...teacherDraft.questions,{id:'q2',prompt:'Second question',options:['One','Two','Three','Four'],correct:2,points:3}]};
 for(const seed of [1,2,10,123456,4294967295]){
  const {form,key}=buildSyntheticExamForm(d,seed,60000);
  assert.deepEqual(buildSyntheticExamForm(d,seed,60000),{form,key});
  assert.ok(!JSON.stringify(form).includes('correct'));
  for(const q of form.questions){const original=d.questions.find(v=>v.prompt===q.prompt),k=key.answers.find(v=>v.id===q.id);assert.equal(q.options.find(v=>v.id===k.correctOptionId).text,original.options[original.correct]);}
  assert.equal(gradeSyntheticForm(key,key.answers.map(q=>({id:q.id,optionId:q.correctOptionId}))).scaled,20);
  assert.equal(gradeSyntheticForm(key,[]).scaled,0);
  assert.throws(()=>gradeSyntheticForm(key,[{id:'q-1',optionId:'bad'}]));
  assert.throws(()=>gradeSyntheticForm(key,[{id:'q-1',optionId:'o-1'},{id:'q-1',optionId:'o-1'}]));
 }
 assert.throws(()=>buildSyntheticExamForm(d,0,60000));assert.throws(()=>buildSyntheticExamForm(d,1,d.closesAt));
 assert.equal(buildSyntheticExamForm(d,1,d.closesAt-1000).form.deadline,d.closesAt);
 const fixed=buildSyntheticExamForm({...d,shuffleQuestions:false,shuffleOptions:false},1,60000).form;
 assert.deepEqual(fixed.questions.map(q=>q.prompt),d.questions.map(q=>q.prompt));
 assert.deepEqual(fixed.questions[1].options.map(o=>o.text),d.questions[1].options);
});

import {readLabDraft,encodeLabDraft,summarizeLabDraft} from '../lib/exam-lab-draft.ts';
test('local lab restores choices including option zero and never extends deadline',()=>{
 let session=startExamRehearsal(1000,180);
 session=recordExamSignal(session,{kind:'hidden',at:2000});
 session=recordExamSignal(session,{kind:'visible',at:3000});
 const raw=encodeLabDraft({session,answers:{0:0,2:1},acknowledged:1});
 const d=readLabDraft(raw,4000);
 assert.deepEqual(d.answers,{0:0,2:1});assert.equal(d.session.deadline,181000);assert.equal(d.session.hiddenCount,1);assert.equal(d.acknowledged,1);
 assert.equal(summarizeLabDraft(d).answered,2);assert.equal(readLabDraft(raw,181000).session.status,'expired');
});
test('local lab rejects wrong version, deadline, invalid options and timestamps',()=>{
 const raw=encodeLabDraft({session:startExamRehearsal(1000,180),answers:{},acknowledged:0});
 for(const edit of [d=>d.version=2,d=>d.session.deadline+=1000,d=>d.answers={3:0},d=>d.answers={0:4},d=>d.session.lastAt=5000]){
  const d=JSON.parse(raw);edit(d);assert.throws(()=>readLabDraft(JSON.stringify(d),4000));
 }
});

import {demoMonitorRows,monitorSummary,filterMonitor,reviewSignals,simulateMonitorStep} from '../lib/exam-monitor-demo.ts';
test('synthetic monitor counts distinct students, sorts and filters neutral review cues',()=>{
 const rows=demoMonitorRows();
 assert.deepEqual(monitorSummary(rows),{total:5,'not-started':1,running:2,submitted:1,expired:1,review:2});
 assert.deepEqual(filterMonitor([...rows].reverse(),'review').map(r=>r.no),[2,5]);
 assert.deepEqual(filterMonitor(rows,'running','2').map(r=>r.no),[2]);
 assert.equal(filterMonitor(rows,'submitted','2').length,0);
 assert.equal(reviewSignals(rows[1]),1);
});
test('synthetic monitor advances demo progress without modifying original rows or final attempts',()=>{
 const rows=demoMonitorRows(),before=structuredClone(rows);
 const next=simulateMonitorStep(rows);
 assert.deepEqual(rows,before);
 assert.equal(next[0].answered,16);assert.equal(next[3].status,'running');
 assert.equal(next[2],rows[2]);assert.equal(next[4],rows[4]);
 const later=simulateMonitorStep(next);assert.equal(later[0].status,'submitted');
 assert.equal(monitorSummary(later).review,2);
});

import {buildResultReview,planResultReview,demoResultAttempts} from '../lib/exam-result-demo.ts';
import {DEFAULT_ROUNDING} from '../lib/score-rounding.ts';
test('result center preserves real zero, leaves missing attempts ungraded and groups shuffled questions',()=>{
 const r=buildResultReview(DEFAULT_ROUNDING);
 assert.deepEqual(r.rows.map(x=>x.score),[20,5,0,null,null]);assert.equal(r.submitted,3);
 assert.equal(r.average,25/3);
 assert.deepEqual(r.items.map(q=>[q.correct,q.incorrect,q.blank,q.denominator]),[[1,2,0,3],[2,1,0,3],[1,1,1,3]]);
 assert.equal(buildResultReview(DEFAULT_ROUNDING,[]).average,null);
 const a=demoResultAttempts();assert.throws(()=>buildResultReview(DEFAULT_ROUNDING,[a[0],a[0]]));
});
test('exam score plan requires matching period and explicit selection, includes zero but not missing attempts',()=>{
 const r=buildResultReview(DEFAULT_ROUNDING);
 assert.deepEqual(planResultReview(r,['demo-3'],'midterm',true).rows,[{id:'demo-3',score:0}]);
 for(const [ids,period,confirmed] of [[['demo-1'],'final',true],[['demo-1'],'midterm',false],[['demo-4'],'midterm',true],[['demo-5'],'midterm',true],[['demo-1','demo-1'],'midterm',true]])assert.throws(()=>planResultReview(r,ids,period,confirmed));
});
