import test from 'node:test';import assert from 'node:assert/strict';import {ZIPGRADE_HEADERS,normalizeZipRoom,zipMetadata,previewZipGrade} from '../lib/zipgrade-import.ts';
const row=(room,external,score,name='Synthetic')=>['Demo Quiz',room,name,'','123456',external,score,'2.5','0','demo','demo','A'];
const file={headers:[...ZIPGRADE_HEADERS],rows:[row('M.3/2','1','2.5'),row('M.3/4','1','0'),row('M.3/2','2','0'),row('M.3/2','','1'),row('M.3/2','99','1')]};
const roster=[{id:'00001',no:1,name:'Synthetic One',score:null,submitted:false},{id:'00002',no:2,name:'Synthetic Two',score:1,submitted:true}];
const base={file,room:'ม.3/2',mode:'roll',roster,targetMax:5,decimals:2,confirmed:true,numberingReady:true};
test('actual export column layout, decimal maximum and room alias',()=>{assert.equal(normalizeZipRoom(' M.3/2 '),'3/2');assert.equal(zipMetadata(file).rawMax,2.5);const r=previewZipGrade(base);assert.deepEqual(r.results.map(x=>[x.state,x.proposed]),[['proposed',5],['conflict',0]]);assert.equal(r.outside,1);assert.equal(r.unmatched.length,2)});
test('no guessed matches or duplicate selection',()=>{assert.throws(()=>previewZipGrade({...base,confirmed:false}));assert.throws(()=>previewZipGrade({...base,numberingReady:false}));assert.throws(()=>previewZipGrade({...base,room:'3/9'}));assert.throws(()=>previewZipGrade({...base,roster:[roster[0],{...roster[1],no:1}]}));const r=previewZipGrade({...base,file:{...file,rows:[...file.rows,row('3/2','01','1')]}});assert.equal(r.results[0].state,'duplicate');assert.equal(previewZipGrade({...base,mode:'id'}).results[0].state,'missing')});
test('mixed maxima and quiz identity rejected',()=>{const invalid=[...file.rows[0]];invalid[7]='3';assert.throws(()=>zipMetadata({...file,rows:[...file.rows,invalid]}));});

import {zipReviewKey,buildZipReview} from '../lib/zipgrade-import.ts';
test('review export requires explicit selection and preserves zero without claiming a write',()=>{
 const p=previewZipGrade(base);
 const result=buildZipReview(p,['00001','00002'],'ม.3/2',5,true);
 assert.equal(result.writeStatus,'not-written');
 assert.deepEqual(result.entries.map(e=>[e.id,e.previous,e.proposed]),[['00001',null,5],['00002',1,0]]);
 assert.throws(()=>buildZipReview(p,['00001'],'3/2',5,false));
 assert.throws(()=>buildZipReview(p,['00001','00001'],'3/2',5,true));
 assert.throws(()=>buildZipReview(p,['99999'],'3/2',5,true));
 assert.throws(()=>buildZipReview(p,['00001'],'3/9',5,true));
});
test('review excludes same, missing and duplicated scores',()=>{
 const same=previewZipGrade({...base,roster:[{...roster[0],score:5,submitted:true},roster[1]]});
 assert.throws(()=>buildZipReview(same,['00001'],'3/2',5,true));
 const duplicate=previewZipGrade({...base,file:{...file,rows:[...file.rows,row('3/2','01','1')]}});
 assert.throws(()=>buildZipReview(duplicate,['00001'],'3/2',5,true));
 const missing=previewZipGrade({...base,mode:'id'});
 assert.throws(()=>buildZipReview(missing,['00001'],'3/2',5,true));
});
test('review identity changes on new scores, rounding or roster changes',()=>{
 const policy={mode:'nearest',decimals:2,threshold:0.5};
 const p=previewZipGrade(base),key=zipReviewKey(p,'3/2',5,'roll',policy);
 assert.equal(zipReviewKey(p,'ม.3/2',5,'roll',policy),key);
 assert.notEqual(zipReviewKey(p,'3/2',5,'roll',{...policy,mode:'down'}),key);
 const changed=previewZipGrade({...base,roster:[{...roster[0],score:2,submitted:true},roster[1]]});
 assert.notEqual(zipReviewKey(changed,'3/2',5,'roll',policy),key);
});
