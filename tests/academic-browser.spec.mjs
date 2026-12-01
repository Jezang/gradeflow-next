import {test,expect} from '@playwright/test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
const project='demo-gradeflow',uid='academic-browser-teacher',email='academic-browser@example.invalid',password='Synthetic-only-2026!';
const base='http://127.0.0.1:3000',course='teachingAssignments/synthetic-demo';
let admin,db;
test.beforeAll(async()=>{
 if(!/^(127\.0\.0\.1|localhost):8080$/.test(process.env.FIRESTORE_EMULATOR_HOST??'')||!/^(127\.0\.0\.1|localhost):9099$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST??''))throw Error('Loopback Auth and Firestore emulators required');
 admin=initializeApp({projectId:project},'academic-browser-rehearsal');db=getFirestore(admin);
 await getAuth(admin).createUser({uid,email,password});
 const batch=db.batch();
 batch.set(db.doc('profiles/'+uid),{role:'teacher',active:true,name:'Synthetic Teacher'});
 batch.set(db.doc('rooms/DEMO'),{active:true,name:'Synthetic Room'});
 batch.set(db.doc('subjects/DEMO'),{active:true,name:'Synthetic Subject'});
 batch.set(db.doc('terms/DEMO'),{active:true,name:'Synthetic Term'});
 batch.set(db.doc(course),{teacherUid:uid,roomId:'DEMO',subjectId:'DEMO',termId:'DEMO',active:true});
 for(const id of ['00001','00002','00003']){
  const name='Synthetic '+id;
  batch.set(db.doc('students/'+id),{code:id,name,active:true});
  batch.set(db.doc(course+'/roster/'+id),{studentId:id,name,active:true});
 }
 await batch.commit();
});
test.afterAll(async()=>{if(admin)await deleteApp(admin)});
test('mobile assessment saves explicit zero, reloads, and auto-saves with audit',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 // No requests to non-loopback destinations from this browser context.
 await page.context().route('**/*',route=>{
  const url=new URL(route.request().url());
  return ['127.0.0.1','localhost'].includes(url.hostname)?route.continue():route.abort();
 });
 // Keep diagnostics limited to synthetic UI status, endpoint category and HTTP status.
 const events=[];
 function category(raw){try{const u=new URL(raw);if(u.hostname!=='127.0.0.1'&&u.hostname!=='localhost')return '';return u.port==='9099'?'auth':u.port==='8080'?'firestore':''}catch{return ''}}
 page.on('response',response=>{const kind=category(response.url());if(kind)events.push(kind+':'+response.status())});
 page.on('requestfailed',request=>{const kind=category(request.url());if(kind)events.push(kind+':failed')});
 page.on('pageerror',()=>events.push('page-error'));
 await page.goto(base+'/login/teacher');
 // Wait for client hydration and initial Auth observer, not just server-rendered form.
 await expect(page.locator('.login-status')).toHaveText('ยินดีต้อนรับคุณครู',{timeout:30000});
 await page.getByLabel('อีเมล',{exact:true}).fill(email);
 await page.getByLabel('รหัสผ่าน',{exact:true}).fill(password);
 await page.getByRole('button',{name:'เข้าสู่ระบบ',exact:true}).click();
 try{await expect(page.locator('.login-status')).toHaveText('บัญชีได้รับอนุญาตแล้ว',{timeout:30000})}
 catch(e){console.error('Synthetic login status:',await page.locator('.login-status').textContent().catch(()=> 'missing'));console.error('Local endpoint results:',events.slice(-30).join(', '));throw e}

 const open=async()=>{
  await page.goto(base+'/local/academic-rehearsal');
  await page.getByRole('button',{name:'ผลประเมิน ปพ.5',exact:true}).click();
  await page.getByRole('button',{name:'โหลดฉบับร่างจากระบบ',exact:true}).click();
  await expect(page.getByText('โหลดฉบับร่างจาก Firebase แล้ว 3 คน',{exact:true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:'ภาษาอังกฤษ · 2, 4, 5',exact:true}).click();
 };
 await open();
 const zero=page.getByRole('button',{name:'2. ซื่อสัตย์สุจริต ระดับ 0',exact:true});
 await zero.click();
 await page.getByRole('button',{name:'4. ใฝ่เรียนรู้ ระดับ 2',exact:true}).click();
 await page.getByRole('button',{name:'บันทึกฉบับร่าง 1 คน',exact:true}).click();
 await expect(page.getByText('บันทึกฉบับร่างแล้ว 1/1 คน',{exact:true})).toBeVisible({timeout:30000});
 const ref=db.doc(course+'/qualitativeAssessments/00001');
 const first=(await ref.get()).data();expect(first.revision).toBe(1);expect(first.values.character[1]).toBe(0);expect(first.values.character[3]).toBe(2);expect(first.values.character[4]).toBeNull();
 await open();
 await expect(zero).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('button',{name:'ล้าง 5. อยู่อย่างพอเพียง',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'ตารางทั้งห้อง',exact:true}).click();
 await expect(page.getByRole('region',{name:'ตารางประเมินนักเรียน'})).toBeVisible();
 await expect(page.getByLabel('ซื่อสัตย์สุจริต 00001',{exact:true})).toHaveValue('0');
 await page.getByRole('button',{name:'รายคน',exact:true}).click();
 await page.getByLabel('Auto Save หลังหยุดแก้ไข',{exact:true}).check();
 await page.getByRole('button',{name:'ข้อ 5 ระดับ 3',exact:true}).click();
 await expect.poll(async()=> (await ref.get()).data()?.revision,{timeout:30000}).toBe(2);
 const saved=(await ref.get()).data();expect(saved.values.reading[4]).toBe(3);expect(saved.values.character[1]).toBe(0);expect(saved.values.character[4]).toBeNull();
 await expect(page.getByRole('button',{name:'บันทึกฉบับร่าง 0 คน',exact:true})).toBeDisabled({timeout:30000});
 const history=await ref.collection('history').get();expect(history.size).toBe(1);expect(history.docs[0].data().after.reading[4]).toBe(3);
 await open();
 await expect(page.getByRole('button',{name:'ข้อ 5 ระดับ 3',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(zero).toHaveAttribute('aria-pressed','true');
});
