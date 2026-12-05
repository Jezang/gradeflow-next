import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,getDocs,collection,Timestamp} from 'firebase/firestore';
import {importZipGrade,writeStagingZipScores} from '../lib/zipgrade-staging-write.ts';
import {parseScoreXlsx,previewScoreFile} from '../lib/score-file-import.ts';
import {parseExamCsv} from '../lib/exam-import-preview.ts';
import {ZIPGRADE_HEADERS,previewZipGrade,buildScopedZipReview} from '../lib/zipgrade-import.ts';

test('ZipGrade CSV to actual emulator transaction: zero, audited edit, stale and unauthorized denial',async()=>{
 assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^(127\.0\.0\.1|localhost):\d+$/);
 const env=await initializeTestEnvironment({projectId:'demo-gradeflow',firestore:{rules:readFileSync('firestore.rules','utf8')}});
 const target={courseId:'zip_teacher__room__english__term',workId:'midterm',subject:'english',term:'term',room:'2/2',title:'สอบกลางภาค',period:'midterm',max:20};
 const path='teachingAssignments/'+target.courseId,work=path+'/work/'+target.workId;
 const prior={score:12,submitted:true,auditId:null,updatedAt:1700000000000};
 const a='00001',b='00002',absent='00003',inactive='00004';
 try{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore(),put=(p,data)=>setDoc(doc(db,p),data);
   for(const id of ['zip_teacher','zip_other'])await put('profiles/'+id,{role:'teacher',active:true});
   await put(path,{teacherUid:'zip_teacher',roomId:target.room,subjectId:target.subject,termId:target.term,active:true});
   await put(work,{title:target.title,maxScore:20,active:true});
   for(const id of [a,b,absent,inactive])await put(path+'/roster/'+id,{studentId:id,name:'Synthetic '+id,active:id!==inactive});
   await put(work+'/submissions/'+b,{studentId:b,score:12,submitted:true,updatedBy:'zip_teacher',updatedAt:Timestamp.fromMillis(prior.updatedAt)});
  });
  const db=env.authenticatedContext('zip_teacher').firestore();
  const other=env.authenticatedContext('zip_other').firestore();
  const row=(room,id,score)=>['Midterm',room,'Synthetic','','unused',id,score,'10','0','demo','demo','A'].join(',');
  const file=parseExamCsv([ZIPGRADE_HEADERS.join(','),row('2/2',a,'0'),row('2/2',b,'9'),row('2/4',absent,'8')].join('\n'));
  const roster=[{id:a,score:null,submitted:false},{id:b,score:12,submitted:true},{id:absent,score:null,submitted:false}];
  const preview=previewZipGrade({file,room:'2/2',mode:'id',roster,targetMax:20,decimals:2,confirmed:true,numberingReady:false});
  assert.equal(preview.results.find(r=>r.id===absent).state,'missing');
  const review=buildScopedZipReview(preview,[a,b],target,true);
  const entries=review.entries.map(r=>({id:r.id,score:r.proposed,previous:r.id===b?prior:null}));
  const write=(rows,t=target,client=db,actor='zip_teacher',mode='emulator',flag='true')=>writeStagingZipScores(client,actor,t,rows,mode,flag);
  await assert.rejects(write([entries[0]],target,db,'zip_teacher','production'));
  await assert.rejects(write([entries[0]],target,db,'zip_teacher','emulator','false'));
  await assert.rejects(write([entries[0]],{...target,room:'2/4'}));
  await assert.rejects(write([entries[0]],target,other,'zip_other'));
  await assert.rejects(write([entries[0],{...entries[0],id:inactive}]));
  await assert.rejects(write([entries[0],{...entries[1],previous:{...prior,score:11}}]));
  assert.equal((await getDoc(doc(db,work+'/submissions/'+b))).data().score,12);
  assert.equal((await getDocs(collection(db,work+'/submissions/'+b+'/history'))).size,0);
  assert.equal((await getDoc(doc(db,work+'/submissions/'+a))).exists(),false);
  await write(entries);
  assert.equal((await getDoc(doc(db,work+'/submissions/'+a))).data().score,0);
  const saved=(await getDoc(doc(db,work+'/submissions/'+b))).data();
  assert.equal(saved.score,18);assert.ok(saved.auditId);
  const history=await getDocs(collection(db,work+'/submissions/'+b+'/history'));
  assert.equal(history.size,1);assert.equal(history.docs[0].id,saved.auditId);
  assert.equal(history.docs[0].data().beforeScore,12);assert.equal(history.docs[0].data().afterScore,18);
  assert.equal((await getDoc(doc(db,work+'/submissions/'+absent))).exists(),false);
  await assert.rejects(write([entries[1]]));await assert.rejects(write([entries[0]]));
  assert.equal((await getDocs(collection(db,work+'/submissions/'+b+'/history'))).size,1);
  assert.equal((await getDoc(doc(db,work+'/submissions/'+b))).data().score,18);
  const final={...target,workId:'final',title:'สอบปลายภาค',period:'final'};
  const finalWork=path+'/work/final';
  await env.withSecurityRulesDisabled(async ctx=>{
   const fixtures=ctx.firestore();
   await setDoc(doc(fixtures,finalWork),{title:final.title,maxScore:20,active:true});
   for(const id of [a,b,absent]){
    await setDoc(doc(fixtures,finalWork+'/submissions/'+id),{studentId:id,score:12,submitted:true,updatedBy:'zip_teacher',updatedAt:Timestamp.fromMillis(prior.updatedAt)});
   }
  });
  const finalEntries=[a,b,absent].map(id=>({id,score:15,previous:prior}));
  await write(finalEntries,final);
  await assert.rejects(write(finalEntries,final));
  for(const {id} of finalEntries){
   assert.equal((await getDoc(doc(db,finalWork+'/submissions/'+id))).data().score,15);
   assert.equal((await getDocs(collection(db,finalWork+'/submissions/'+id+'/history'))).size,1);
  }

  // Generic XLSX score import for ordinary coursework, through actual Rules.
  const ordinary={...target,workId:'coursework',title:'คะแนนเก็บ',period:null};
  const ordinaryWork=path+'/work/'+ordinary.workId;
  await env.withSecurityRulesDisabled(async ctx=>{
   const fixtures=ctx.firestore();
   await setDoc(doc(fixtures,ordinaryWork),{title:ordinary.title,maxScore:20,active:true});
   await setDoc(doc(fixtures,ordinaryWork+'/submissions/'+b),{studentId:b,score:12,submitted:true,updatedBy:'zip_teacher',updatedAt:Timestamp.fromMillis(prior.updatedAt)});
  });
  const {default:{Workbook}}=await import('exceljs');
  const wb=new Workbook(),sheet=wb.addWorksheet('Scores');
  sheet.addRows([['No','Score'],[1,0],[2,18.5],[3,null],[999,12]]);
  const bytes=new Uint8Array(await wb.xlsx.writeBuffer());
  const generic=await parseScoreXlsx(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const genericPreview=previewScoreFile({file:generic,idCol:0,scoreCol:1,mode:'roll',roster:roster.map((r,i)=>({...r,no:i+1})),max:20,numberingReady:true,confirmed:true});
  assert.deepEqual(genericPreview.results.map(r=>r.state),['proposed','conflict','missing']);
  assert.equal(genericPreview.unmatched,1);
  const genericRows=genericPreview.results.filter(r=>['proposed','conflict'].includes(r.state)).map(r=>({id:r.id,score:r.proposed,previous:r.id===b?prior:null}));
  await assert.rejects(write(genericRows,ordinary,other,'zip_other'));
  await assert.rejects(write(genericRows,ordinary,db,'zip_teacher','production'));
  const genericReceipts=await importZipGrade(ordinary,genericRows,batch=>write(batch,ordinary),async()=>true);
  assert.ok(genericReceipts.every(r=>r.state==='saved'));
  assert.equal((await getDoc(doc(db,ordinaryWork+'/submissions/'+a))).data().score,0);
  assert.equal((await getDoc(doc(db,ordinaryWork+'/submissions/'+b))).data().score,18.5);
  assert.equal((await getDoc(doc(db,ordinaryWork+'/submissions/'+absent))).exists(),false);
  const ordinaryAudit=await getDocs(collection(db,ordinaryWork+'/submissions/'+b+'/history'));
  assert.equal(ordinaryAudit.size,1);
  assert.equal(ordinaryAudit.docs[0].data().beforeScore,12);
  assert.equal(ordinaryAudit.docs[0].data().afterScore,18.5);
  await assert.rejects(write(genericRows,ordinary));

  const bulkIds=['00011','00012','00013','00014','00015','00016','00017'];
  await env.withSecurityRulesDisabled(async ctx=>{
   const fixtures=ctx.firestore();
   for(const id of bulkIds){
    await setDoc(doc(fixtures,path+'/roster/'+id),{studentId:id,name:'Synthetic '+id,active:true});
   }
   await setDoc(doc(fixtures,finalWork+'/submissions/'+bulkIds[4]),{
    studentId:bulkIds[4],score:12,submitted:true,updatedBy:'zip_teacher',updatedAt:Timestamp.fromMillis(prior.updatedAt),
   });
  });
  const bulkRows=bulkIds.map(id=>({id,score:14,previous:null}));
  const synced=[];
  const receipts=await importZipGrade(final,bulkRows,batch=>write(batch,final),async id=>{
   synced.push(id);
   return true;
  });
  assert.deepEqual(receipts.map(row=>row.state),[
   'saved','saved','saved','blocked-or-unknown','blocked-or-unknown','blocked-or-unknown','not-attempted',
  ]);
  assert.deepEqual(synced,bulkIds.slice(0,3));
  for(const id of bulkIds.slice(0,3)){
   assert.equal((await getDoc(doc(db,finalWork+'/submissions/'+id))).data().score,14);
  }
  assert.equal((await getDoc(doc(db,finalWork+'/submissions/'+bulkIds[4]))).data().score,12);
  for(const i of [3,5,6]){
   assert.equal((await getDoc(doc(db,finalWork+'/submissions/'+bulkIds[i]))).exists(),false);
  }

 }finally{await env.cleanup()}
});
