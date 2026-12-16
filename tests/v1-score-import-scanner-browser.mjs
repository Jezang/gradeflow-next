import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {chromium} from 'playwright';
import ExcelJS from 'exceljs';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE,'emulator');
assert.equal(process.env.STUDENT_PORTAL_SERVER_ENABLED,'false');
const projectId='demo-gradeflow',origin='http://127.0.0.1:3100';
const signup=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key='+projectId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-import-scanner@example.test',password:'SyntheticOnly123!',returnSecureToken:true})});
assert.equal(signup.status,200);const {localId:uid}=await signup.json();assert.ok(uid);
const app=initializeApp({projectId},'synthetic-scanner-import'),db=getFirestore(app);
const route='app/qa-v1-import-scanner-local';
let server,browser,created=false;
try{
 const course=room=>db.doc('teachingAssignments/'+uid+'__'+room+'__SYN-English__SYN-term');
 const A=course('SYN-room-A'),B=course('SYN-room-B');
 const work=ref=>ref.collection('work').doc('SYN-work');
 const old=work(A).collection('submissions').doc('SYN-b');
 const batch=db.batch();
 batch.set(db.doc('profiles/'+uid),{role:'teacher',active:true,name:'Synthetic teacher',email:'synthetic-import-scanner@example.test'});
 for(const [ref,room,students] of [[A,'SYN-room-A',['00123','SYN-b']],[B,'SYN-room-B',['SYN-other']]]){
  batch.set(ref,{teacherUid:uid,roomId:room,subjectId:'SYN-English',termId:'SYN-term',active:true});
  batch.set(work(ref),{title:'Synthetic work',maxScore:20,active:true});
  for(const id of students){batch.set(db.doc('students/'+id),{code:id,name:'Synthetic '+id,active:true});batch.set(ref.collection('roster').doc(id),{studentId:id,name:'Synthetic '+id,active:true});}
 }
 batch.set(old,{studentId:'SYN-b',submitted:true,score:7,updatedBy:uid,updatedAt:new Date('2026-01-01T00:00:00Z')});
 await batch.commit();
 const before=(await old.get()).data();
 const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Synthetic');sheet.addRow(['Student ID','Score']);sheet.addRow(['00123',0]);sheet.addRow(['SYN-b',20]);
 const file={name:'synthetic.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await workbook.xlsx.writeBuffer())};
 await mkdir(route);created=true;
 await writeFile(route+'/page.tsx',await readFile('tests/fixtures/v1-score-import-scanner-harness.txt','utf8'),{flag:'wx'});
 server=spawn('npm',['run','dev','--','--hostname','127.0.0.1','--port','3100'],{stdio:'inherit',detached:true,env:{...process.env,VERCEL:'0',NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'true',NEXT_PUBLIC_V1_SCORE_IMPORT_EMULATOR_ENABLED:'true',V1_SCORE_IMPORT_EMULATOR_ENABLED:'true'}});
 let ready=false;
 for(let i=0;i<90;i++){try{const r=await fetch(origin+'/qa-v1-import-scanner-local',{signal:AbortSignal.timeout(20000)});if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,1000));}
 assert.ok(ready,'Next dev server not ready');
 browser=await chromium.launch({headless:true});
 for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  // Reset only this synthetic fixture between viewport runs.
  for(const doc of (await work(A).collection('importReceipts').get()).docs)await doc.ref.delete();
  for(const doc of (await old.collection('history').get()).docs)await doc.ref.delete();
  await old.set(before);await work(A).collection('submissions').doc('00123').delete();
  await db.doc('portalConfig/student').set({enabled:false});
  let ctx=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
  const blocked=[];
  const restrict=ctx=>ctx.route('**/*',r=>{const url=new URL(r.request().url());if(['data:','blob:','about:'].includes(url.protocol)||url.protocol==='http:'&&url.hostname==='127.0.0.1'&&['3100','8080','9099'].includes(url.port))return r.continue();blocked.push(url.origin);return r.abort()});
  await restrict(ctx);
  try{
   let page=await ctx.newPage();
   await page.goto(origin+'/qa-v1-import-scanner-local');
   const option=value=>page.locator('select').filter({has:page.locator('option[value="'+value+'"]')});
   let summary=page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true});
   const table=page.getByRole('region',{name:'ตัวอย่างนำเข้าคะแนน'});
   const count=(n,e)=>page.getByText('รายการที่เสนอ '+n+' · ข้อผิดพลาด '+e+' · ยังไม่เขียนฐานข้อมูล',{exact:true}).waitFor({timeout:30000});
   await option('SYN-English').selectOption('SYN-English',{timeout:60000});
   await option('SYN-room-A').selectOption('SYN-room-A');
   await option('SYN-work').selectOption('SYN-work');
   await summary.click();
   const input=page.locator('input[type=file]');
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=file]')).some(x=>!x.disabled),{},{timeout:30000});
   await input.setInputFiles(file);
   await count(0,1);
   await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();
   await count(2,0);
   assert.deepEqual(await table.getByRole('row').nth(1).getByRole('cell').allTextContents(),['2','00123','—','0','เพิ่ม (ตัวอย่าง)']);
   assert.deepEqual(await table.getByRole('row').nth(2).getByRole('cell').allTextContents(),['3','SYN-b','7','20','แก้ไข (ตัวอย่าง)']);
   // A different room must start a new preview and reject the old file's IDs.
   await option('SYN-room-B').selectOption('SYN-room-B');
   await table.waitFor({state:'detached'});
   await option('SYN-work').selectOption('SYN-work');
   await summary.click();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=file]')).some(x=>!x.disabled),{},{timeout:30000});
   await input.setInputFiles(file);await count(0,2);
   assert.equal(await page.getByRole('button',{name:/ยืนยันนำเข้า/}).count(),0);
   assert.deepEqual((await old.get()).data(),before);
   assert.equal((await work(A).collection('submissions').doc('00123').get()).exists,false);
   assert.equal((await work(B).collection('submissions').get()).size,0);
   assert.equal((await old.collection('history').get()).size,0);
   console.log('PASS actual Scanner selected-room preview and zero writes '+viewport.width);
   // Real clipboard API from the existing ScoreSummary, using a separate synthetic fixture.
   const clipboard=page.getByTestId('clipboard-fixture');
   const copy=clipboard.getByRole('button',{name:'คัดลอกคอลัมน์คะแนน'});
   assert.equal(await copy.isDisabled(),true);
   await clipboard.getByRole('checkbox').check();await page.bringToFront();await copy.click();
   await clipboard.getByText(/คัดลอก 3 แถวแล้ว/).waitFor();
   const payload=await page.evaluate(async()=>{
    const items=await navigator.clipboard.read();
    const item=items.find(x=>x.types.includes('text/html')&&x.types.includes('text/plain'));
    if(!item)throw Error('Both clipboard formats required');
    const html=await(await item.getType('text/html')).text();
    const plain=await(await item.getType('text/plain')).text();
    return {plain:plain.replace(/\r\n/g,'\n'),rows:Array.from(new DOMParser().parseFromString(html,'text/html').querySelectorAll('tr')).map(r=>r.textContent)};
   });
   assert.deepEqual(payload,{plain:'0\n20\n',rows:['0','20','']});
   console.log('PASS actual Chromium clipboard HTML/plain including trailing blank '+viewport.width);
   // Now exercise the real default-disabled API in the explicitly enabled local emulator.
   await option('SYN-room-A').selectOption('SYN-room-A');
   await option('SYN-work').selectOption('SYN-work');
   await summary.click();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=file]')).some(x=>!x.disabled),{},{timeout:30000});
   await input.setInputFiles(file);await count(0,1);
   await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();await count(2,0);
   const save=page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true});
   assert.equal(await save.isDisabled(),true);
   await page.getByRole('checkbox',{name:'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}).check();
   // Direct probes exercise the live route guard before the browser submit.
   const unauthorized=await fetch(origin+'/api/score-import',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   assert.equal(unauthorized.status,401,'Enabled local route should require a token');
   const wrongOrigin=await fetch(origin+'/api/score-import',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://example.invalid'},body:'{}'});
   assert.equal(wrongOrigin.status,503);
   let first,originalRequest;
   const intercept=origin+'/api/score-import';
   await page.route(intercept,async r=>{const payload=r.request().postDataJSON();if(payload?.action)return r.continue();originalRequest=payload;first=await r.fetch();await r.abort();});
   await save.click();
   await page.getByText(/ยังยืนยันผลไม่ได้/).waitFor({timeout:60000});
   assert.ok(first,'Expected intercepted API response');
   const firstBody=await first.json();assert.equal(first.status(),200,'Synthetic API response: '+JSON.stringify(firstBody));assert.equal(firstBody.committed,2);assert.equal(firstBody.portalSync,'retry-needed');
   assert.equal((await work(A).collection('submissions').doc('00123').get()).get('score'),0);
   assert.equal((await old.get()).get('score'),20);
   assert.equal((await old.collection('history').get()).size,1);
   const receipts=await work(A).collection('importReceipts').get();assert.equal(receipts.size,1);
   await db.doc('portalConfig/student').set({enabled:true});
   await page.unroute(intercept);
   const stored=await page.evaluate(uid=>JSON.parse(sessionStorage.getItem('gradeflow-v1-import-qa:'+uid)),uid);
   const {rows,allowUpdates,...marker}=originalRequest;
   assert.deepEqual(stored,{version:2,uid,marker});
   assert.equal(JSON.stringify(stored).includes('00123'),false);
   assert.equal(JSON.stringify(stored).includes('SYN-b'),false);
   assert.equal((await db.doc('v1SyntheticImportPending/'+uid).get()).exists,true);
   if(viewport.width===390){
    // Close the original context completely; the new device has neither
    // sessionStorage nor the original Auth session.
    await ctx.close();ctx=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
    await restrict(ctx);page=await ctx.newPage();await page.goto(origin+'/qa-v1-import-scanner-local');
    assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
    summary=page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true});
   }else await page.reload();
   await option('SYN-English').selectOption('SYN-English',{timeout:60000});
   await option('SYN-room-B').selectOption('SYN-room-B');
   await option('SYN-work').selectOption('SYN-work');
   await summary.click();
   await page.getByText(/มีรายการนำเข้าค้างในงานอื่นของบัญชีนี้/).waitFor();
   assert.equal(await page.getByRole('button',{name:'ตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม'}).count(),0);
   assert.equal(await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).count(),0);
   await option('SYN-room-A').selectOption('SYN-room-A');
   await option('SYN-work').selectOption('SYN-work');
   await summary.click();
   await page.getByText(/พบรายการเดิมที่ยังรอตรวจผล/).waitFor();
   const replayPromise=page.waitForResponse(r=>r.url()===intercept&&r.request().method()==='POST'&&!r.request().postDataJSON()?.action);
   await page.getByRole('button',{name:'ตรวจผล/ซิงก์ซ้ำด้วยรายการเดิม'}).click();
   const replay=await replayPromise;assert.deepEqual(replay.request().postDataJSON(),originalRequest);assert.equal(replay.status(),200);assert.deepEqual(await replay.json(),{committed:2,replayed:true,portalSync:'acknowledged'});
   await page.getByText(/บันทึกคะแนนแล้ว 2 รายการ · ระบบซิงก์ตอบรับแล้ว/).waitFor();
   assert.equal((await work(A).collection('importReceipts').get()).size,1);
   assert.equal((await old.collection('history').get()).size,1);
   assert.equal((await work(B).collection('submissions').get()).size,0);
   assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
   assert.equal((await db.doc('v1SyntheticImportPending/'+uid).get()).exists,false);
   console.log('PASS actual Scanner XLSX confirm, authenticated atomic save, lost response, '+(viewport.width===390?'fresh device':'same-tab reload')+', scope isolation and identical receipt retry '+viewport.width);
   if(viewport.width===390){
    // Lose the prepare response BEFORE commit; close the whole context, then
    // find and cancel the staged confirmation on a fresh device without writes.
    const nextWorkbook=new ExcelJS.Workbook(),nextSheet=nextWorkbook.addWorksheet('Synthetic');
    nextSheet.addRow(['Student ID','Score']);nextSheet.addRow(['00123',1]);nextSheet.addRow(['SYN-b',19]);
    await page.locator('input[type=file]').setInputFiles({...file,buffer:Buffer.from(await nextWorkbook.xlsx.writeBuffer())});
    await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();await count(2,0);
    await page.getByRole('checkbox',{name:'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}).check();
    let staged;
    await page.route(intercept,async r=>{
     const body=r.request().postDataJSON();
     if(body?.action==='prepare'){staged=await r.fetch();return r.abort();}
     if(!body?.action)throw Error('No score commit may follow a lost prepare response');
     return r.continue();
    });
    await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).click();
    await page.getByText(/ยังยืนยันผลไม่ได้/).waitFor({timeout:60000});assert.equal(staged.status(),200);
    const journal=db.doc('v1SyntheticImportPending/'+uid);
    assert.equal((await journal.get()).exists,true);
    assert.equal((await work(A).collection('submissions').doc('00123').get()).get('score'),0);
    assert.equal((await old.get()).get('score'),20);
    await ctx.close();ctx=await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
    await restrict(ctx);page=await ctx.newPage();await page.goto(origin+'/qa-v1-import-scanner-local');
    assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
    await option('SYN-English').selectOption('SYN-English',{timeout:60000});
    await option('SYN-room-A').selectOption('SYN-room-A');await option('SYN-work').selectOption('SYN-work');
    await page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true}).click();
    await page.getByText(/พบรายการเดิมที่ยังรอตรวจผล/).waitFor();
    const restored=page.getByRole('region',{name:'รายการคะแนนที่รอตรวจผล'});
    assert.deepEqual(await restored.getByRole('row').nth(1).getByRole('cell').allTextContents(),['00123','1']);
    assert.deepEqual(await restored.getByRole('row').nth(2).getByRole('cell').allTextContents(),['SYN-b','19']);
    await page.getByRole('button',{name:'ยกเลิกเฉพาะรายการที่ยังไม่บันทึก'}).click();
    await page.getByText('ยกเลิกรายการที่ยังไม่ได้บันทึกแล้ว',{exact:true}).waitFor();
    assert.equal((await journal.get()).exists,false);
    assert.equal((await work(A).collection('submissions').doc('00123').get()).get('score'),0);
    assert.equal((await old.get()).get('score'),20);
    assert.equal((await work(A).collection('importReceipts').get()).size,1);
    assert.equal((await old.collection('history').get()).size,1);
    console.log('PASS fresh device recovered staged but uncommitted confirmation, explicit cancellation and zero additional writes 390');
    // Drop prepare BEFORE it reaches the server. Reload with marker only;
    // explicit cancellation creates a tombstone and prevents delayed prepare.
    await page.locator('input[type=file]').setInputFiles({...file,buffer:Buffer.from(await nextWorkbook.xlsx.writeBuffer())});
    await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();await count(2,0);
    await page.getByRole('checkbox',{name:'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}).check();
    let dropped;
    await page.route(intercept,async r=>{const body=r.request().postDataJSON();if(body?.action==='prepare'){dropped=body.payload;return r.abort();}if(!body?.action)throw Error('Unexpected commit');return r.continue();});
    await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).click();
    await page.getByText(/ยังยืนยันผลไม่ได้/).waitFor({timeout:60000});assert.ok(dropped);
    assert.equal((await journal.get()).exists,false);
    await page.unroute(intercept);await page.reload();
    await option('SYN-English').selectOption('SYN-English',{timeout:60000});
    await option('SYN-room-A').selectOption('SYN-room-A');await option('SYN-work').selectOption('SYN-work');
    await page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true}).click();
    await page.getByText(/พบรหัสรายการเดิม แต่ไม่มี Journal/).waitFor();
    assert.equal(await page.getByRole('region',{name:'รายการคะแนนที่รอตรวจผล'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).count(),0);
    await page.getByRole('button',{name:'ยืนยันยกเลิกรายการที่ยังไม่บันทึก',exact:true}).click();
    await page.getByText('ยืนยันยกเลิกรายการที่ยังไม่บันทึกแล้ว',{exact:true}).waitFor();
    assert.equal((await db.doc('v1SyntheticImportCancelled/'+uid+'/operations/'+dropped.operationId).get()).exists,true);
    assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
    assert.equal((await work(A).collection('importReceipts').get()).size,1);
    assert.equal((await old.collection('history').get()).size,1);
    console.log('PASS marker-only recovery after dropped prepare, no persisted score rows and zero additional writes 390');
     // Same-tab stale recovery: change only maxScore after staging, then lose
     // the cancellation acknowledgement. No old payload is rendered and the
     // second attempt verifies the server tombstone, without a grade write.
     await page.locator('input[type=file]').setInputFiles({...file,buffer:Buffer.from(await nextWorkbook.xlsx.writeBuffer())});
     await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();await count(2,0);
     await page.getByRole('checkbox',{name:'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}).check();
     let staleStage;
     await page.route(intercept,async r=>{
      const body=r.request().postDataJSON();
      if(body?.action==='prepare'){staleStage=await r.fetch();return r.abort();}
      if(!body?.action)throw Error('No score commit may follow a lost prepare response');
      return r.continue();
     });
     await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).click();
     await page.getByText(/ยังยืนยันผลไม่ได้/).waitFor({timeout:60000});assert.equal(staleStage.status(),200);
     const stalePayload=(await journal.get()).get('payload');assert.ok(stalePayload?.operationId);
     await page.unroute(intercept);
     const oldSnapshot=(await old.get()).data(),newSnapshot=(await work(A).collection('submissions').doc('00123').get()).data();
     await work(A).update({maxScore:25});
     const openCurrent=async()=>{
      await page.reload();
      await option('SYN-English').selectOption('SYN-English',{timeout:60000});
      await option('SYN-room-A').selectOption('SYN-room-A');await option('SYN-work').selectOption('SYN-work');
      await page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true}).click();
      await page.getByText(/พบรายการค้างจากคะแนนเต็มเดิม/).waitFor();
      assert.equal(await page.getByRole('region',{name:'รายการคะแนนที่รอตรวจผล'}).count(),0);
      assert.equal(await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).count(),0);
     };
     await openCurrent();
     let lostCancel;
     await page.route(intercept,async r=>{
      const body=r.request().postDataJSON();
      if(body?.action==='cancel-stale'){lostCancel=await r.fetch();return r.abort();}
      if(!body?.action)throw Error('Stale cancellation must not write grades');
      return r.continue();
     });
     await page.getByRole('button',{name:'ตรวจสอบและยกเลิกรายการคะแนนเต็มเดิม'}).click();
     await page.getByText(/ยังยืนยันการยกเลิกไม่ได้/).waitFor();assert.equal(lostCancel.status(),200);
     assert.equal((await journal.get()).exists,false);
     assert.ok(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid));
     await page.unroute(intercept);await openCurrent();
     await page.getByRole('button',{name:'ตรวจสอบและยกเลิกรายการคะแนนเต็มเดิม'}).click();
     await page.getByText(/ยกเลิกรายการคะแนนเต็มเดิมแล้ว/).waitFor();
     assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
     const proof=await db.doc('v1SyntheticImportCancelled/'+uid+'/operations/'+stalePayload.operationId).get();
     assert.equal(proof.get('reason'),'max-score-changed');
     assert.deepEqual((await old.get()).data(),oldSnapshot);
     assert.deepEqual((await work(A).collection('submissions').doc('00123').get()).data(),newSnapshot);
     assert.equal((await work(A).collection('importReceipts').get()).size,1);
     assert.equal((await old.collection('history').get()).size,1);
     await work(A).update({maxScore:20});
     console.log('PASS stale maximum metadata-only cancellation, lost response and tombstone verification 390');
     // Commit once, lose the reply, then change maximum. Recover the
     // committed operation by its receipt, with zero extra score writes.
     await page.reload();
     await option('SYN-English').selectOption('SYN-English',{timeout:60000});
     await option('SYN-room-A').selectOption('SYN-room-A');await option('SYN-work').selectOption('SYN-work');
     await page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true}).click();
     await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=file]')).some(x=>!x.disabled),{},{timeout:30000});
     await page.locator('input[type=file]').setInputFiles({...file,buffer:Buffer.from(await nextWorkbook.xlsx.writeBuffer())});
     await page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'}).check();await count(2,0);
     await page.getByRole('checkbox',{name:'ยืนยันรายการและคะแนนในตัวอย่างนี้ (Emulator)'}).check();
     await db.doc('portalConfig/student').set({enabled:false});
     let lostCommit;
     await page.route(intercept,async r=>{
      const body=r.request().postDataJSON();
      if(!body?.action){lostCommit=await r.fetch();return r.abort();}
      return r.continue();
     });
     await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).click();
     await page.getByText(/ยังยืนยันผลไม่ได้/).waitFor({timeout:60000});assert.equal(lostCommit.status(),200);
     assert.equal((await lostCommit.json()).portalSync,'retry-needed');
     const committedPayload=(await journal.get()).get('payload');assert.ok(committedPayload?.operationId);
     const receiptRef=work(A).collection('importReceipts').doc(committedPayload.operationId);
     const committedReceipt=(await receiptRef.get()).data();assert.ok(committedReceipt);
     const originalGrades=await Promise.all(['00123','SYN-b'].map(async id=>(await work(A).collection('submissions').doc(id).get()).data()));
     await page.unroute(intercept);await work(A).update({maxScore:25});
     const openCommitted=async()=>{
      await page.reload();
      await option('SYN-English').selectOption('SYN-English',{timeout:60000});
      await option('SYN-room-A').selectOption('SYN-room-A');await option('SYN-work').selectOption('SYN-work');
      await page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true}).click();
      await page.getByText(/พบ Receipt ของรายการคะแนนเต็มเดิม/).waitFor();
      assert.equal(await page.getByRole('region',{name:'รายการคะแนนที่รอตรวจผล'}).count(),0);
      assert.equal(await page.getByRole('button',{name:'ยืนยันนำเข้าคะแนน (Emulator)',exact:true}).count(),0);
     };
     await openCommitted();
     await db.doc('portalConfig/student').set({enabled:true});
     let lostReconcile;
     await page.route(intercept,async r=>{
      const body=r.request().postDataJSON();
      if(body?.action==='reconcile-stale'){lostReconcile=await r.fetch();return r.abort();}
      if(!body?.action)throw Error('Reconciliation must never replay a score commit');
      return r.continue();
     });
     await page.getByRole('button',{name:'ตรวจสอบ Receipt และซิงก์รายการเดิม'}).click();
     await page.getByText(/ยังยืนยันการซิงก์รายการเดิมไม่ได้/).waitFor();assert.equal(lostReconcile.status(),200);
     assert.equal((await journal.get()).exists,false);assert.ok(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid));
     await page.unroute(intercept);await openCommitted();
     await page.getByRole('button',{name:'ตรวจสอบ Receipt และซิงก์รายการเดิม'}).click();
     await page.getByText(/ตรวจสอบ Receipt และซิงก์รายการเดิมแล้ว/).waitFor();
     assert.equal(await page.evaluate(uid=>sessionStorage.getItem('gradeflow-v1-import-qa:'+uid),uid),null);
     const completion=await db.doc('v1SyntheticImportReconciled/'+uid+'/operations/'+committedPayload.operationId).get();
     assert.equal(completion.get('reason'),'max-score-changed');
     assert.deepEqual((await receiptRef.get()).data(),committedReceipt);
     assert.deepEqual(await Promise.all(['00123','SYN-b'].map(async id=>(await work(A).collection('submissions').doc(id).get()).data())),originalGrades);
     assert.equal((await work(A).collection('importReceipts').get()).size,2);
     assert.equal((await old.collection('history').get()).size,2);
     await work(A).update({maxScore:20});
     console.log('PASS stale committed receipt reconciliation with lost response and zero duplicate score writes 390');
   }
   assert.deepEqual(blocked,[],'Unexpected network origin in browser');
  }catch(e){console.log('Synthetic browser body: '+(await ctx.pages()[0]?.locator('body').innerText().catch(()=>'' )??'').slice(0,3500));throw e;}finally{await ctx.close();}
 }
}finally{
 await browser?.close();
 if(server?.pid)try{process.kill(-server.pid,'SIGTERM')}catch{}
 if(created)await rm(route,{recursive:true,force:true});
 await db.terminate();await deleteApp(app);
}
