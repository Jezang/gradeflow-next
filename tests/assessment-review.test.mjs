import {savedAssessmentSgsPlan} from '../lib/assessment-sgs-review.ts';
import {presetToStored,presetFromStored,presetWritePlan} from '../lib/assessment-preset.ts';
import {assessmentToStored,assessmentFromStored,assessmentWritePlan,bulkAssessmentDrafts} from '../lib/assessment-persistence.ts';
import test from 'node:test';import assert from 'node:assert/strict';import {assessmentRosterKey,blankAssessment,assessmentValues,assessmentReview,CHARACTER_FIELDS,ASSESS_HEADERS,ENGLISH_SELECTION,defaultAssessmentSelection,validateSelection} from '../lib/assessment-review.ts';import {academicPreview} from '../lib/academic-bridge.ts';
test('unassessed stays null, explicit zero stays zero and manual overall never inferred',()=>{const d=blankAssessment();assert.equal(CHARACTER_FIELDS.length,8);assert.deepEqual(assessmentValues(d),Array(17).fill(null));d.character[0]='0';d.character[1]='3';assert.equal(assessmentValues(d)[0],0);assert.equal(assessmentValues(d)[13],null);assert.equal(assessmentValues(d)[14],null)});
test('invalid evaluation and impossible attendance rejected',()=>{assert.throws(()=>assessmentValues({...blankAssessment(),readingOverall:'4'}));assert.throws(()=>assessmentValues({...blankAssessment(),planned:'10',attended:'11'}));assert.throws(()=>assessmentValues({...blankAssessment(),planned:'-1'}));assert.equal(assessmentValues({...blankAssessment(),planned:'20',attended:'0'})[16],0)});
test('export preserves scores, blanks and student ID, not official form',()=>{const scope={course:'demo',term:'2/2569',subject:'TEST',room:'demo'},scores=[30,20,30,20].map(weight=>({weight,earned:weight,possible:weight,complete:true}));const data=academicPreview({scope,rows:[{id:'00001',name:'Synthetic',scores,percent:100}],bonusEnabled:false,bonuses:{},policy:{mode:'exact',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'});const table=assessmentReview(scope,data,{'00001':{...blankAssessment(),readingOverall:'2'}});assert.equal(table[5][0],'00001');assert.deepEqual(table[5].slice(0,data.rows[0].cells.length),data.rows[0].cells);assert.deepEqual(table[4].slice(-17),ASSESS_HEADERS);assert.equal(table[5].at(-3),2);assert.equal(table[5].at(-1),null)});

test('English preset masks excluded fields without deleting their draft values; other subjects retain all options',()=>{const d=blankAssessment();d.character.fill('3');d.reading.fill('2');d.character[1]='0';const a=assessmentValues(d,ENGLISH_SELECTION);assert.deepEqual(a.slice(0,8),[null,0,null,3,3,null,null,null]);assert.deepEqual(a.slice(8,13),[null,2,null,2,2]);assert.equal(d.character[0],'3');assert.equal(assessmentValues(d,defaultAssessmentSelection())[0],3);assert.equal(validateSelection({character:[2,2],reading:[5]}),false);assert.throws(()=>assessmentValues(d,{character:[9],reading:[1]}))});

test('English PP.5 export keeps fixed columns, selected zeros, unselected blanks and manual summaries across the full roster',()=>{
 const scope={course:'demo',term:'2/2569',subject:'English',room:'demo'};
 const scores=[30,20,30,20].map(weight=>({weight,earned:weight,possible:weight,complete:true}));
 const data=academicPreview({scope,rows:[{id:'00001',name:'Synthetic One',scores,percent:100},{id:'00002',name:'Synthetic Two',scores,percent:100}],bonusEnabled:false,bonuses:{},policy:{mode:'exact',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'});
 const d=blankAssessment();d.character.fill('3');d.reading.fill('2');d.character[1]='0';d.reading[3]='0';d.characterOverall='1';d.readingOverall='0';d.planned='20';d.attended='18';
 const table=assessmentReview(scope,data,{'00001':d},ENGLISH_SELECTION);
 assert.match(table[3][1],/คุณลักษณะข้อ 2,4,5/);assert.match(table[3][1],/อ่านคิดเขียนข้อ 2,4,5/);
 assert.deepEqual(table[4].slice(-17),ASSESS_HEADERS);
 const first=table.slice(5).find(row=>row[0]==='00001'),second=table.slice(5).find(row=>row[0]==='00002');
 assert.ok(first);assert.ok(second);assert.equal(first.length,table[4].length);assert.equal(second.length,table[4].length);
 assert.deepEqual(first.slice(-17),[null,0,null,3,3,null,null,null,null,2,null,0,2,1,0,20,18]);
 assert.deepEqual(second.slice(-17),Array(17).fill(null));
 for(const row of [first,second])assert.deepEqual(row.slice(0,-17),data.rows.find(r=>r.cells[0]===row[0]).cells);
 assert.deepEqual(assessmentReview(scope,data,{'00001':d},defaultAssessmentSelection()).slice(5).find(row=>row[0]==='00001').slice(-17,-9),[3,0,3,3,3,3,3,3]);
});

test('persistent assessment preserves hidden criteria, zero and incomplete drafts',()=>{
 const d=blankAssessment();d.character[0]='3';d.character[1]='0';d.reading[3]='2';d.planned='20';d.attended='0';
 const stored=assessmentToStored(d);assert.deepEqual(stored.character,[3,0,null,null,null,null,null,null]);assert.equal(stored.reading[3],2);assert.equal(stored.attended,0);
 assert.deepEqual(assessmentFromStored(stored),d);assert.equal(assessmentWritePlan(null,0,blankAssessment()).kind,'unchanged');
 const create=assessmentWritePlan(null,0,d);assert.equal(create.kind,'create');assert.equal(create.revision,1);
 const old={revision:1,values:stored};assert.equal(assessmentWritePlan(old,1,d).kind,'unchanged');
 const next={...d,readingOverall:'3'};const update=assessmentWritePlan(old,1,next);assert.equal(update.kind,'update');assert.equal(update.revision,2);assert.deepEqual(update.before,stored);assert.equal(update.values.readingOverall,3);
 assert.throws(()=>assessmentWritePlan(old,0,next));assert.throws(()=>assessmentWritePlan(null,1,next));assert.throws(()=>assessmentWritePlan(old,1,{...next,attended:'21'}));assert.throws(()=>assessmentFromStored({...stored,character:[4,...stored.character.slice(1)]}));assert.throws(()=>assessmentFromStored({...stored,reading:[null]}));
});

test('bulk assessment edits only selected students and topics, preserving zero and hidden levels',()=>{
 const d=blankAssessment();d.character[0]='2';d.character[1]='0';d.reading[1]='1';
 const input={drafts:{'00001':d},roster:['00001','00002','00003'],ids:['00001','00002'],kind:'character',topics:[2,4,5],level:'3',overwrite:false};
 const p=bulkAssessmentDrafts(input);assert.equal(p.changed,5);assert.equal(p.skipped,1);
 assert.deepEqual(p.drafts['00001'].character,['2','0','','3','3','','','']);assert.equal(p.drafts['00001'].reading[1],'1');assert.equal(p.drafts['00003'],undefined);assert.equal(d.character[3],'');
 const zero=bulkAssessmentDrafts({...input,ids:['00002'],kind:'reading',level:'0'});assert.equal(zero.drafts['00002'].reading[1],'0');
 const overwrite=bulkAssessmentDrafts({...input,overwrite:true});assert.equal(overwrite.drafts['00001'].character[1],'3');
 for(const bad of [{ids:[]},{ids:['00001','00001']},{ids:['00004']},{topics:[2,2]},{topics:[9]},{level:''},{kind:'reading',topics:[6]}])assert.throws(()=>bulkAssessmentDrafts({...input,...bad}));
});

test('course assessment preset round trips English items 2, 4, 5 and rejects invalid or stale changes',()=>{
 const selection={character:[2,4,5],reading:[2,4,5]},stored=presetToStored(selection);
 assert.deepEqual(stored,{characterMask:26,readingMask:26});assert.deepEqual(presetFromStored(stored),selection);
 assert.deepEqual(presetFromStored(presetToStored({character:[],reading:[]})),{character:[],reading:[]});
 assert.equal(presetWritePlan(null,0,selection).kind,'create');
 const old={revision:1,values:stored};assert.equal(presetWritePlan(old,1,{character:[5,2,4],reading:[4,5,2]}).kind,'unchanged');
 const update=presetWritePlan(old,1,{character:[1,8],reading:[5]});assert.equal(update.revision,2);assert.deepEqual(update.before,stored);assert.deepEqual(update.values,{characterMask:129,readingMask:16});
 for(const bad of [{character:[2,2],reading:[]},{character:[9],reading:[]},{character:[],reading:[6]},{character:[],reading:[1.5]}])assert.throws(()=>presetToStored(bad));
 for(const bad of [{characterMask:256,readingMask:26},{characterMask:26,readingMask:32},{characterMask:-1,readingMask:0},{characterMask:26.5,readingMask:0}])assert.throws(()=>presetFromStored(bad));
 assert.throws(()=>presetWritePlan(old,0,selection));
});

test('SGS saved assessment review keeps zero, skips blanks and excludes unselected criteria',()=>{
 const scope={course:'course-demo',term:'2/2569',room:'M2-2',subject:'ENG'},d=blankAssessment();
 d.character[0]='3';d.character[1]='0';d.character[3]='2';d.reading[4]='3';d.characterOverall='3';d.planned='20';
 const input={scope,roster:['00002','00001','00003'],ids:['00001','00002'],selection:{character:[5,2,4],reading:[5]},saved:{'00001':{revision:2,draft:d},'00002':{revision:0,draft:blankAssessment()}},createdAt:'2026-12-01T03:00:00Z'};
 const plan=savedAssessmentSgsPlan(input);
 assert.deepEqual(plan.cells,[{id:'00001',field:'character2',level:0,revision:2},{id:'00001',field:'character4',level:2,revision:2},{id:'00001',field:'reading5',level:3,revision:2}]);
 assert.equal(plan.blank,5);assert.equal(plan.students,1);const packet=JSON.parse(plan.json);assert.equal(packet.kind,'saved-gradeflow-review-only');assert.deepEqual(packet.scope,scope);assert.deepEqual(packet.selection,{character:[2,4,5],reading:[5]});
 assert.throws(()=>savedAssessmentSgsPlan({...input,ids:['00003']}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,ids:['00001','00001']}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,roster:['00001','00001']}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,selection:{character:[1],reading:[5]}}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,selection:{character:[],reading:[]}}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,saved:{...input.saved,'00001':{revision:0,draft:d}}}));
 assert.throws(()=>savedAssessmentSgsPlan({...input,createdAt:'invalid'}));
});

test('assessment draft identity survives score changes and roster reordering but isolates course and roster changes',()=>{
 const scope={course:'course-demo',term:'2/2569',room:'M2-2',subject:'ENG'};
 const row=(id,earned)=>({id,name:'Synthetic '+id,scores:[30,20,30,20].map(weight=>({weight,earned:weight*earned,possible:weight,complete:true})),percent:100*earned});
 const preview=(rows,s=scope)=>academicPreview({scope:s,rows,bonusEnabled:false,bonuses:{},policy:{mode:'exact',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'});
 const initial=preview([row('00001',.8),row('00002',.9)]);
 const changed=preview([row('00002',.7),row('00001',.8)]);
 const key=assessmentRosterKey(scope,initial);
 assert.equal(assessmentRosterKey(scope,changed),key);
 assert.notDeepEqual(initial.table,changed.table);
 for(const s of [{...scope,course:'different'},{...scope,term:'1/2569'},{...scope,room:'M2-4'},{...scope,subject:'THAI'}])assert.notEqual(assessmentRosterKey(s,preview([row('00001',.8),row('00002',.9)],s)),key);
 assert.notEqual(assessmentRosterKey(scope,preview([row('00001',.8)])),key);
 assert.notEqual(assessmentRosterKey(scope,preview([row('00001',.8),row('00003',.9)])),key);
 assert.throws(()=>assessmentRosterKey(scope,{...initial,rows:[initial.rows[0],initial.rows[0]]}));
 const draft=blankAssessment();draft.character[1]='0';draft.reading[3]='3';
 const out=assessmentReview(scope,changed,{'00001':draft},ENGLISH_SELECTION);
 const result=out.slice(5).find(r=>r[0]==='00001');
 assert.deepEqual(result.slice(0,changed.rows[1].cells.length),changed.rows[1].cells);
 assert.equal(result.slice(-17)[1],0);assert.equal(result.slice(-17)[11],3);
});

test('SGS rehearsal stays offline and rejects non-demo scope and cross-mode input', async () => {
 const {readFile} = await import('node:fs/promises');
 const extension = new URL('../extensions/sgs-rehearsal/', import.meta.url);
 const manifest = JSON.parse(await readFile(new URL('manifest.json', extension), 'utf8'));
 for (const field of ['permissions', 'host_permissions', 'optional_permissions', 'optional_host_permissions']) {
  assert.deepEqual(manifest[field] ?? [], []);
 }
 for (const field of ['content_scripts', 'background', 'externally_connectable']) {
  assert.equal(Object.hasOwn(manifest, field), false);
 }
 assert.match(manifest.content_security_policy.extension_pages, /(?:^|;)\s*connect-src 'none'(?:;|$)/);
 const {demoPacket, assessmentPacket, parsePacket} = await import(new URL('core.mjs', extension));
 const packet = demoPacket();
 assert.throws(() => parsePacket(JSON.stringify({...packet, scope:{...packet.scope, room:'ACTUAL'}})));
 assert.throws(() => parsePacket(JSON.stringify(assessmentPacket()), 'score'));
});

test('SGS rehearsal preserves zero, skips repeats and leaves every row unchanged on conflict', async () => {
 const {demoPacket, mockRows, rehearse} = await import('../extensions/sgs-rehearsal/core.mjs');
 const raw = JSON.stringify(demoPacket());
 const rows = mockRows();
 const selection = ['00003-beforeMid', '00002-midExam'];
 const first = rehearse(raw, rows, selection);
 assert.equal(first.rows.find(row => row.id === '00002').values.midExam, 0);
 assert.equal(rows.find(row => row.id === '00002').values.midExam, null);
 const repeat = rehearse(raw, first.rows, selection);
 assert.equal(repeat.filled, 0);
 assert.equal(repeat.already, 2);
 rows.find(row => row.id === '00002').values.midExam = 4;
 const before = structuredClone(rows);
 assert.throws(() => rehearse(raw, rows, selection));
 assert.deepEqual(rows, before);
});
