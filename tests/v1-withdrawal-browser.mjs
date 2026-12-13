import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {chromium} from 'playwright';
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('Loopback emulator required');
const projectId='demo-gradeflow';
const account=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-gradeflow',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-withdrawal@example.test',password:'SyntheticOnly123!',returnSecureToken:true})});
if(!account.ok)throw Error('Synthetic auth signup failed');
const {localId:uid}=await account.json();
assert(uid);
const app=initializeApp({projectId}),db=getFirestore(app),cid=uid+'__SYN-room__SYN-English__SYN-term';
const course=db.doc('teachingAssignments/'+cid),left=course.collection('roster').doc('SYN-left'),keep=course.collection('roster').doc('SYN-keep');
const score=course.collection('work').doc('SYN-work').collection('submissions').doc('SYN-left');
const oldScore={studentId:'SYN-left',submitted:true,score:10,updatedBy:uid,updatedAt:new Date('2026-01-01T00:00:00Z')};
await db.doc('profiles/'+uid).set({role:'super_admin',active:true,name:'Synthetic owner',email:'synthetic-withdrawal@example.test'});
await db.doc('students/SYN-left').set({code:'SYN-left',name:'Synthetic withdrawn',active:false});
await db.doc('students/SYN-keep').set({code:'SYN-keep',name:'Synthetic active',active:true});
await course.set({teacherUid:uid,roomId:'SYN-room',subjectId:'SYN-English',termId:'SYN-term',active:true});
await keep.set({studentId:'SYN-keep',name:'Synthetic active',active:true});
await course.collection('work').doc('SYN-work').set({title:'Synthetic work',maxScore:10,active:true});
await score.set(oldScore);
const keepScore=course.collection('work').doc('SYN-work').collection('submissions').doc('SYN-keep');
await keepScore.set({...oldScore,studentId:'SYN-keep',score:7});
const prior=(await score.get()).data(),priorKeep=(await keepScore.get()).data();
const server=spawn('npm',['run','dev','--','--hostname','127.0.0.1','--port','3100'],{stdio:'inherit',detached:true,env:{...process.env,VERCEL:'0',NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'true'}});
let browser;
try{
 const origin='http://127.0.0.1:3100';
 let ready=false;
 for(let i=0;i<90;i++){try{const r=await fetch(origin+'/qa-withdrawal',{signal:AbortSignal.timeout(20000)});if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,1000));}
 assert(ready,'Next dev server not ready');
 browser=await chromium.launch({headless:true});
 for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  await left.set({studentId:'SYN-left',name:'Synthetic withdrawn',active:true});
  const context=await browser.newContext({viewport});
  try{
   const page=await context.newPage();
   page.on('pageerror',e=>console.log('Synthetic page error: '+e.message));
   page.on('console',m=>{if(m.type()==='error')console.log('Synthetic browser console: '+m.text())});
   await page.goto(origin+'/qa-withdrawal');
   try{
   await page.locator('select').filter({has:page.locator('option[value="SYN-English"]')}).selectOption('SYN-English',{timeout:60000});
   await page.locator('select').filter({has:page.locator('option[value="SYN-room"]')}).selectOption('SYN-room',{timeout:30000});
   await page.locator('select').filter({has:page.locator('option[value="SYN-work"]')}).selectOption('SYN-work',{timeout:30000});
   const table=page.getByRole('region',{name:'ตารางคะแนนงานปัจจุบัน'});
   await table.getByText('Synthetic withdrawn',{exact:true}).waitFor({timeout:30000});
   await page.getByText('จัดการรายชื่อและสรุปคะแนน',{exact:true}).click();
   const button=page.getByRole('button',{name:'ถอนออกจากรายวิชา',exact:true});
   await button.waitFor({timeout:30000});
   page.once('dialog',d=>d.dismiss());
   await button.click();
   assert.equal((await left.get()).data().active,true);
   page.once('dialog',d=>d.accept('WRONG-ID'));
   await button.click();
   assert.equal((await left.get()).data().active,true);
   page.once('dialog',d=>d.accept('SYN-left'));
   await button.click();
   await page.locator('p.hybrid-scan-notice[role="status"]').filter({hasText:'ถอนนักเรียนออกจากรายวิชาแล้ว · เก็บคะแนนเดิมไว้'}).waitFor({timeout:30000});
   await table.getByText('Synthetic withdrawn',{exact:true}).waitFor({state:'hidden'});
   await page.getByText('คะแนนเฉลี่ยของงาน (เฉพาะผู้ได้คะแนน): 7.00 / 10',{exact:true}).waitFor({state:'attached'});
   await table.getByText('Synthetic active',{exact:true}).waitFor();
   assert.equal((await left.get()).data().active,false);
   assert.equal((await keep.get()).data().active,true);
   assert.deepEqual((await score.get()).data(),prior);
   assert.deepEqual((await keepScore.get()).data(),priorKeep);
   console.log('PASS synthetic Scanner withdrawal viewport '+viewport.width);
   }catch(e){console.log('Synthetic page body: '+(await page.locator('body').innerText().catch(()=>'' )).slice(0,4000));throw e;}
  }finally{await context.close();}
 }
}finally{await browser?.close();try{process.kill(-server.pid,'SIGTERM')}catch{}await deleteApp(app)}
