import test from 'node:test';import assert from 'node:assert/strict';import {academicPreview,ACADEMIC_HEADERS,sgsClipboardPlan,sgsMockRows,sgsMockFill,SGS_MOCK_KEYS,sgsMockPaginatedFill,sgsMockEnglishCharacterFill,sgsNumberedSlotPlan,sgsStandardPlan,sgsScoreSnapshot,sgsReferenceFile,readSgsReferenceFile,sgsDeltaPlan} from '../lib/academic-bridge.ts';
const scores=[{weight:30,earned:28,possible:30,complete:true},{weight:20,earned:18,possible:20,complete:true},{weight:30,earned:20,possible:30,complete:true},{weight:20,earned:13.5,possible:20,complete:true}];
const base={scope:{course:'demo',term:'2/2569',subject:'TEST',room:'demo'},rows:[{id:'00001',name:'Synthetic',scores,percent:79.5}],bonusEnabled:true,bonuses:{'00001':{mid:'5',final:'1'}},policy:{mode:'nearest',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'};
test('standard four parts stay separate from actual applied bonus and final rounding',()=>{const p=academicPreview(base);assert.equal(p.ready,1);assert.deepEqual(p.rows[0].cells,['00001','Synthetic',28,18,4,50,20,13.5,1,34.5,79.5,84.5,85,'4','พร้อมตรวจทาน']);assert.deepEqual(p.table[4],ACADEMIC_HEADERS)});
test('missing data remains blank and IDs must be unique and five-digit',()=>{const r={...base.rows[0],percent:null,scores:scores.map((s,i)=>i===3?{...s,complete:false}:s)};const p=academicPreview({...base,rows:[r]});assert.equal(p.ready,0);assert.equal(p.rows[0].cells[7],null);assert.equal(p.rows[0].cells[13],null);assert.throws(()=>academicPreview({...base,rows:[r,r]}));assert.throws(()=>academicPreview({...base,rows:[{...r,id:'1'}]}))});

test('SGS clipboard matches the entire roster by ID and preserves order, zeros and bonus distinction',()=>{
 const zeroScores=scores.map(s=>({...s,earned:0}));
 const p=academicPreview({...base,rows:[base.rows[0],{id:'00002',name:'Synthetic Two',scores:zeroScores,percent:0}]});
 const plan=sgsClipboardPlan(p,'00002\r\n00001','midExam');
 assert.equal(plan.values,'0\n18');assert.equal(plan.keyed,'00002\t0\n00001\t18');
 assert.equal(sgsClipboardPlan(p,'00002\n00001','roundedTotal').values,'0\n85');
 assert.equal(sgsClipboardPlan(p,'00002\n00001','midTotal').values,'0\n50');
 for(const ids of ['00001','00001\n00001','00001\n00003','1\n2','00001\n\n00002'])assert.throws(()=>sgsClipboardPlan(p,ids,'midExam'));
 assert.throws(()=>sgsClipboardPlan(p,'00001\n00002','unknown'));
});
test('SGS clipboard refuses incomplete, nonnumeric, out-of-range or over-precise results',()=>{
 const r={...base.rows[0],percent:null,scores:scores.map((s,i)=>i===3?{...s,complete:false}:s)};
 assert.throws(()=>sgsClipboardPlan(academicPreview({...base,rows:[r]}),'00001','midExam'));
 for(const value of [null,21,NaN,1.123456789]){
  const p=academicPreview(base);p.rows[0].cells[3]=value;
  assert.throws(()=>sgsClipboardPlan(p,'00001','midExam'));
 }
});

test('synthetic SGS rehearsal matches shuffled IDs, preserves zero, supports selected fields and is idempotent',()=>{
 const target=sgsMockRows(),partial=sgsMockFill(target,['midExam']);
 assert.equal(partial.filled,3);assert.deepEqual(partial.rows.map(r=>r.values.midExam),['15','0','18']);
 assert.ok(partial.rows.every(r=>r.values.beforeMid===''));assert.ok(target.every(r=>r.values.midExam===''));
 const full=sgsMockFill(partial.rows,SGS_MOCK_KEYS);
 assert.equal(full.filled,9);assert.equal(full.unchanged,3);
 assert.deepEqual(full.rows[1].values,{beforeMid:'0',midExam:'0',afterMid:'0',finalExam:'0'});
 assert.equal(sgsMockFill(full.rows,SGS_MOCK_KEYS).filled,0);
});
test('synthetic SGS rehearsal blocks all writes for conflicts, duplicate and missing IDs',()=>{
 for(const scenario of ['conflict','duplicate','missing']){
  const target=sgsMockRows(scenario),before=JSON.stringify(target);
  assert.throws(()=>sgsMockFill(target,SGS_MOCK_KEYS));assert.equal(JSON.stringify(target),before);
 }
 assert.throws(()=>sgsMockFill(sgsMockRows(),[]));assert.throws(()=>sgsMockFill(sgsMockRows(),['midExam','midExam']));
});

test('SGS rehearsal verifies every page and matches IDs across pages before fill',()=>{
 const rows=sgsMockRows(),pages=[rows.slice(0,2),rows.slice(2)],before=JSON.stringify(pages);
 const result=sgsMockPaginatedFill(pages,2,SGS_MOCK_KEYS);
 assert.equal(result.filled,12);assert.deepEqual(result.pages.map(p=>p.map(r=>r.id)),[['00003','00002'],['00001']]);
 assert.equal(result.pages[1][0].values.midExam,'18');assert.equal(JSON.stringify(pages),before);
 assert.throws(()=>sgsMockPaginatedFill(pages,3,SGS_MOCK_KEYS));
 assert.throws(()=>sgsMockPaginatedFill([pages[0],pages[0]],2,SGS_MOCK_KEYS));
 assert.throws(()=>sgsMockPaginatedFill([pages[0],[]],2,SGS_MOCK_KEYS));
});
test('SGS English character rehearsal touches only 2,4,5 and preserves null, zero and existing other columns',()=>{
 const row=id=>({id,values:['3','','1','','','2','3','1','2','3']});
 const target=[row('00002'),row('00001')],source=[{id:'00001',levels:[3,null,2]},{id:'00002',levels:[0,2,1]}];
 const before=JSON.stringify(target),result=sgsMockEnglishCharacterFill(target,source);
 assert.equal(result.filled,5);assert.equal(result.skipped,1);
 assert.deepEqual(result.rows[0].values,['3','0','1','2','1','2','3','1','2','3']);
 assert.deepEqual(result.rows[1].values,['3','3','1','','2','2','3','1','2','3']);
 assert.equal(JSON.stringify(target),before);assert.equal(sgsMockEnglishCharacterFill(result.rows,source).filled,0);
 assert.throws(()=>sgsMockEnglishCharacterFill(target,[source[0],source[0]]));
 assert.throws(()=>sgsMockEnglishCharacterFill(target,[source[0],{id:'00003',levels:[1,2,3]}]));
 assert.throws(()=>sgsMockEnglishCharacterFill(target,[source[0],{id:'00002',levels:[4,2,3]}]));
 assert.throws(()=>sgsMockEnglishCharacterFill(result.rows,[source[0],{id:'00002',levels:[1,2,1]}]));
});

const slotFixture=()=>({sourceIds:['00001','00002'],assignments:[{id:'work-a',max:10,scores:{'00001':8,'00002':0}},{id:'work-b',max:10,scores:{'00001':null,'00002':6}}],slots:[{number:1,max:10},{number:2,max:10},{number:3,max:0}],mapping:[{slot:2,assignmentId:'work-a'},{slot:1,assignmentId:'work-b'}],target:[{id:'00002',values:{1:'',2:'',3:'preserve'}},{id:'00001',values:{1:'7',2:'',3:''}}]});
test('SGS numbered assignment slots match explicit mappings, preserve blanks, zero and unrelated columns',()=>{
 const f=slotFixture(),before=JSON.stringify(f),p=sgsNumberedSlotPlan(f);
 assert.equal(p.filled,3);assert.equal(p.missing,1);assert.deepEqual(p.rows,[{id:'00002',values:{1:'6',2:'0',3:'preserve'}},{id:'00001',values:{1:'7',2:'8',3:''}}]);
 assert.equal(JSON.stringify(f),before);
 assert.equal(sgsNumberedSlotPlan({...f,target:p.rows}).unchanged,3);
});
test('SGS numbered slots reject disabled fields, mismatched maxima, duplicates, missing source data and conflicts',()=>{
 const f=slotFixture();
 for(const mapping of [[{slot:3,assignmentId:'work-a'}],[{slot:1,assignmentId:'unknown'}],[{slot:1,assignmentId:'work-a'},{slot:2,assignmentId:'work-a'}],[{slot:1,assignmentId:'work-a'},{slot:1,assignmentId:'work-b'}]])assert.throws(()=>sgsNumberedSlotPlan({...f,mapping}));
 assert.throws(()=>sgsNumberedSlotPlan({...f,slots:[{number:1,max:5},{number:2,max:10}]}));
 assert.throws(()=>sgsNumberedSlotPlan({...f,target:[f.target[0],f.target[0]]}));
 for(const score of [11,-1,NaN,1.123456789])assert.throws(()=>sgsNumberedSlotPlan({...f,assignments:[{...f.assignments[0],scores:{'00001':score,'00002':0}},f.assignments[1]]}));
 assert.throws(()=>sgsNumberedSlotPlan({...f,assignments:[{...f.assignments[0],scores:{'00001':8}},f.assignments[1]]}));
 assert.throws(()=>sgsNumberedSlotPlan({...f,target:[{...f.target[0],values:{1:'',2:'9',3:''}},f.target[1]]}));
 assert.throws(()=>sgsNumberedSlotPlan({...f,target:[{...f.target[0],values:{1:''}},f.target[1]]}));
 assert.deepEqual(f.target[0].values,{1:'',2:'',3:'preserve'});
});

test('standard SGS preparation defaults to four components and supports each half independently',()=>{
 const full=academicPreview(base);
 assert.deepEqual(sgsStandardPlan(full,'00001','all').fields.map(f=>f.max),[30,20,30,20]);
 assert.equal(sgsStandardPlan(full,'00001','all').keyed,'00001\t28\t18\t20\t13.5');
 const first=academicPreview({...base,rows:[{...base.rows[0],percent:null,scores:scores.map((s,i)=>i>=2?{...s,complete:false}:s)}]});
 assert.equal(sgsStandardPlan(first,'00001','mid').keyed,'00001\t28\t18');
 assert.throws(()=>sgsStandardPlan(first,'00001','all'));assert.throws(()=>sgsStandardPlan(first,'00001','final'));
 const second=academicPreview({...base,rows:[{...base.rows[0],percent:null,scores:scores.map((s,i)=>i<2?{...s,complete:false}:s)}]});
 assert.equal(sgsStandardPlan(second,'00001','final').keyed,'00001\t20\t13.5');
 assert.throws(()=>sgsStandardPlan(second,'00001','mid'));
 assert.throws(()=>sgsStandardPlan(full,'00002','all'));assert.throws(()=>sgsStandardPlan(full,'00001','invalid'));
 const invalid=academicPreview({...base,bonuses:{'00001':{mid:'invalid',final:'0'}}});
 assert.throws(()=>sgsStandardPlan(invalid,'00001','mid'));
 const zeros=academicPreview({...base,rows:[{...base.rows[0],percent:0,scores:scores.map(s=>({...s,earned:0}))}]});
 assert.equal(sgsStandardPlan(zeros,'00001','all').keyed,'00001\t0\t0\t0\t0');
});

test('SGS selected students retain destination order and never include unselected records',()=>{
 const rows=[base.rows[0],{...base.rows[0],id:'00002',name:'Synthetic Two'},{...base.rows[0],id:'00003',name:'Synthetic Three',percent:null,scores:scores.map(s=>({...s,complete:false}))}];
 const data=academicPreview({...base,rows});
 const ids='00002\n00003\n00001',plan=sgsStandardPlan(data,ids,'mid',['00001','00002']);
 assert.deepEqual(plan.rows.map(r=>r.id),['00002','00001']);
 assert.equal(plan.keyed,'00002\t28\t18\n00001\t28\t18');
 assert.throws(()=>sgsStandardPlan(data,ids,'mid'));
 for(const selected of [[],['00004'],['00001','00001'],['00003']])assert.throws(()=>sgsStandardPlan(data,ids,'mid',selected));
 assert.throws(()=>sgsStandardPlan(data,'00001\n00002','mid',['00001']));
 assert.throws(()=>sgsStandardPlan(data,'00001\n00001\n00002','mid',['00001']));
});

test('SGS custom field selection and changed-student filter preserve scope, order and explicit zero',()=>{
 const data=academicPreview({...base,rows:[base.rows[0],{...base.rows[0],id:'00002',name:'Synthetic Two',scores:scores.map((s,i)=>i===1?{...s,earned:0}:s)},{...base.rows[0],id:'00003',name:'Synthetic Three'}]});
 const ids='00003\n00002\n00001',prior='00001\t28\t18\t20\t13.5\n00002\t28\t18\t20\t13.5\n00003\t28\t18\t20\t13.5';
 const plan=sgsStandardPlan(data,ids,'all',undefined,['midExam'],prior);
 assert.deepEqual(plan.fields.map(f=>f.key),['midExam']);assert.equal(plan.keyed,'00002\t0');
 assert.equal(sgsStandardPlan(data,ids,'all',['00001'],['midExam'],prior).rows.length,0);
 assert.equal(sgsStandardPlan(data,ids,'all',undefined,['finalExam'],prior).keyed,'');
 assert.equal(sgsStandardPlan(data,ids,'all',undefined,['finalExam','beforeMid']).keyed,'00003\t28\t13.5\n00002\t28\t13.5\n00001\t28\t13.5');
 assert.equal(sgsStandardPlan(data,ids,'mid',undefined,['midExam'],prior.replace('00002\t28\t18','00002\t28\t')).keyed,'00002\t0');
 for(const fields of [[],['midExam','midExam'],['finalExam']])assert.throws(()=>sgsStandardPlan(data,ids,'mid',undefined,fields));
 for(const invalid of ['',prior.split('\n').slice(1).join('\n'),prior.replace('00003','00002'),prior.replace('00003','00004'),prior.replace('28\t18','31\t18'),prior.replace('28\t18','28\tfoo')])assert.throws(()=>sgsStandardPlan(data,ids,'all',undefined,['midExam'],invalid));
});
test('changed filter refuses to export a newly missing current score instead of treating it as zero',()=>{
 const data=academicPreview({...base,rows:[{...base.rows[0],percent:null,scores:scores.map((s,i)=>i===1?{...s,complete:false}:s)}]});
 assert.throws(()=>sgsStandardPlan(data,'00001','mid',undefined,['midExam'],'00001\t28\t18\t20\t13.5'));
});

test('SGS reusable snapshot distinguishes missing from zero and compares changed and unchanged selections',()=>{
 const data=academicPreview({...base,rows:[base.rows[0],{...base.rows[0],id:'00002',name:'Synthetic Two',scores:scores.map((s,i)=>i===1?{...s,earned:0}:s)},{...base.rows[0],id:'00003',name:'Synthetic Three'}]});
 const snapshot=sgsScoreSnapshot(data);
 assert.equal(snapshot,'00001\t28\t18\t20\t13.5\n00002\t28\t0\t20\t13.5\n00003\t28\t18\t20\t13.5');
 const prior=snapshot.replace('00002\t28\t0','00002\t28\t18'),ids='00003\n00002\n00001';
 const updated=sgsStandardPlan(data,ids,'mid',undefined,['beforeMid','midExam'],prior);
 assert.equal(updated.changedCount,1);assert.equal(updated.unchangedCount,2);
 assert.deepEqual(updated.rows[0].changed,[false,true]);assert.deepEqual(updated.rows[0].previous,[28,18]);
 const same=sgsStandardPlan(data,ids,'mid',undefined,['midExam'],prior,'unchanged');
 assert.deepEqual(same.rows.map(r=>r.id),['00003','00001']);assert.deepEqual(same.rows[0].changed,[false]);
 assert.equal(sgsStandardPlan(data,ids,'mid',undefined,['midExam'],snapshot).rows.length,0);
 assert.throws(()=>sgsStandardPlan(data,ids,'mid',undefined,['midExam'],undefined,'unchanged'));
 const incomplete=academicPreview({...base,rows:[{...base.rows[0],percent:null,scores:scores.map((s,i)=>i===3?{...s,complete:false}:s)}]});
 assert.equal(sgsScoreSnapshot(incomplete),'00001\t28\t18\t20\t');
});

test('SGS portable reference validates scope and roster and never represents an SGS receipt',()=>{
 const data=academicPreview(base),stamp='2026-12-01T03:00:00.000Z';
 const raw=sgsReferenceFile(base.scope,data,stamp),file=JSON.parse(raw);
 assert.equal(file.kind,'gradeflow-reference-only');assert.equal(file.scores,sgsScoreSnapshot(data));
 assert.deepEqual(readSgsReferenceFile(base.scope,data,raw),{scores:file.scores,createdAt:stamp});
 for(const key of ['course','term','room','subject'])assert.throws(()=>readSgsReferenceFile({...base.scope,[key]:'other'},data,raw));
 assert.throws(()=>readSgsReferenceFile(base.scope,data,JSON.stringify({...file,kind:'sgs-receipt'})));
 assert.throws(()=>readSgsReferenceFile(base.scope,data,JSON.stringify({...file,scores:'99999\t28\t18\t20\t13.5'})));
 assert.throws(()=>readSgsReferenceFile(base.scope,data,JSON.stringify({...file,createdAt:'invalid'})));
 assert.throws(()=>readSgsReferenceFile(base.scope,data,'not JSON'));
 assert.throws(()=>sgsReferenceFile(base.scope,data,'invalid'));
 const changed=academicPreview({...base,rows:[{...base.rows[0],scores:scores.map((s,i)=>i===1?{...s,earned:19}:s)}]});
 const loaded=readSgsReferenceFile(base.scope,changed,raw);
 assert.equal(sgsStandardPlan(changed,'00001','mid',undefined,['midExam'],loaded.scores).keyed,'00001\t19');
});

test('SGS delta emits only changed cells with exact field keys and previous values',()=>{
 const data=academicPreview({...base,rows:[base.rows[0],{...base.rows[0],id:'00002',name:'Synthetic Two',scores:scores.map((s,i)=>i===1?{...s,earned:0}:s)},{...base.rows[0],id:'00003',name:'Synthetic Three'}]});
 const ids='00003\n00002\n00001',prior='00001\t28\t18\t20\t13.5\n00002\t28\t18\t20\t13.5\n00003\t\t18\t20\t13.5';
 const p=sgsDeltaPlan(base.scope,data,ids,'mid',prior);
 assert.deepEqual(p.cells,[{id:'00003',field:'beforeMid',previous:null,next:28},{id:'00002',field:'midExam',previous:18,next:0}]);
 assert.equal(p.changedStudents,2);assert.equal(p.unchangedStudents,1);assert.equal(p.skippedCells,2);
 assert.equal(p.tsv,'00003\tbeforeMid\t\t28\n00002\tmidExam\t18\t0');
 assert.deepEqual(JSON.parse(p.json),{schema:'gradeflow-sgs-delta-v1',kind:'reference-review-only',scope:base.scope,cells:p.cells});
 assert.deepEqual(sgsDeltaPlan(base.scope,data,ids,'mid',prior,['00002'],['beforeMid']).cells,[]);
 assert.deepEqual(sgsDeltaPlan(base.scope,data,ids,'mid',sgsScoreSnapshot(data)).cells,[]);
 assert.throws(()=>sgsDeltaPlan(base.scope,data,'00002','mid',prior,['00002']));
 assert.throws(()=>sgsDeltaPlan(base.scope,data,ids,'mid','invalid'));
 const incomplete=academicPreview({...base,rows:[{...base.rows[0],percent:null,scores:scores.map((s,i)=>i===1?{...s,complete:false}:s)}]});
 assert.throws(()=>sgsDeltaPlan(base.scope,incomplete,'00001','mid',sgsScoreSnapshot(academicPreview(base))));
});

test('browser rehearsal requires no external permissions and supports selected cells safely',async()=>{
 const {readFile}=await import('node:fs/promises');
 const manifest=JSON.parse(await readFile(new URL('../extensions/sgs-rehearsal/manifest.json',import.meta.url),'utf8'));
 assert.equal(manifest.manifest_version,3);assert.deepEqual(manifest.permissions,[]);assert.deepEqual(manifest.host_permissions,[]);assert.equal(manifest.content_scripts,undefined);assert.equal(manifest.background,undefined);
 const {mockRows,demoPacket,parsePacket,rehearse}=await import('../extensions/sgs-rehearsal/core.mjs');
 const packet=demoPacket(),raw=JSON.stringify(packet),rows=mockRows(),before=JSON.stringify(rows);
 const keys=packet.cells.map(c=>c.id+'-'+c.field);
 assert.equal(parsePacket(raw).length,3);
 const one=rehearse(raw,rows,[keys[1]]);assert.equal(one.filled,1);assert.equal(one.rows[1].values.midExam,0);assert.equal(one.rows[0].values.beforeMid,null);
 assert.equal(JSON.stringify(rows),before);
 const all=rehearse(raw,one.rows,keys);assert.equal(all.filled,2);assert.equal(all.already,1);assert.equal(rehearse(raw,all.rows,keys).filled,0);
 const conflict=mockRows();conflict[2].values.midExam=16;const snapshot=JSON.stringify(conflict);
 assert.throws(()=>rehearse(raw,conflict,keys));assert.equal(JSON.stringify(conflict),snapshot);
 assert.throws(()=>rehearse(raw,[rows[0],rows[0],rows[2]],keys));
 assert.throws(()=>rehearse(raw,rows,[]));assert.throws(()=>rehearse(raw,rows,[keys[0],keys[0]]));
 for(const invalid of [{...packet,scope:{...packet.scope,course:'real-course'}},{...packet,cells:[packet.cells[0],packet.cells[0]]},{...packet,cells:[{...packet.cells[0],next:31}]},{...packet,cells:[{...packet.cells[0],next:null}]},{...packet,cells:[{...packet.cells[0],field:'__proto__'}]},{...packet,cells:[{...packet.cells[0],id:'99999'}]}])assert.throws(()=>parsePacket(JSON.stringify(invalid)));
});

test('English browser assessment rehearsal validates integer levels and preserves unselected criteria',async()=>{
 const {mockRows,assessmentPacket,parsePacket,rehearse,demoPacket,ASSESS_FIELDS}=await import('../extensions/sgs-rehearsal/core.mjs');
 assert.deepEqual(Object.keys(ASSESS_FIELDS),['character2','character4','character5','reading2','reading4','reading5']);
 const p=assessmentPacket(),raw=JSON.stringify(p),rows=mockRows('assessment'),before=JSON.stringify(rows),keys=p.cells.map(c=>c.id+'-'+c.field);
 const selected=rehearse(raw,rows,keys.filter(k=>k.includes('character')),'assessment');
 assert.equal(selected.filled,3);assert.equal(selected.rows[1].values.character5,0);assert.equal(selected.rows[2].values.reading2,1);
 assert.ok(selected.rows.every(r=>r.values.character1===3&&r.values.reading1===2));
 const result=rehearse(raw,selected.rows,keys,'assessment');assert.equal(result.filled,3);assert.equal(result.already,3);
 assert.equal(rehearse(raw,result.rows,keys,'assessment').filled,0);assert.equal(JSON.stringify(rows),before);
 const conflict=mockRows('assessment');conflict[2].values.reading2=2;const snapshot=JSON.stringify(conflict);
 assert.throws(()=>rehearse(raw,conflict,keys,'assessment'));assert.equal(JSON.stringify(conflict),snapshot);
 assert.throws(()=>parsePacket(raw));assert.throws(()=>parsePacket(JSON.stringify(demoPacket()),'assessment'));
 for(const cell of [{...p.cells[0],field:'character1'},{...p.cells[0],field:'reading3'},{...p.cells[0],next:4},{...p.cells[0],next:1.5},{...p.cells[0],next:null},{...p.cells[0],previous:1.5}])assert.throws(()=>parsePacket(JSON.stringify({...p,cells:[cell]}),'assessment'));
});
