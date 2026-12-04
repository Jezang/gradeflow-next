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
 for(const [i,maxScore] of [30,20,30,20].entries())batch.set(db.doc(course+'/work/demo-work-'+(i+1)),{title:'Synthetic Work '+(i+1),maxScore,active:true});
 batch.set(db.doc(course+'/work/demo-work-1/submissions/00001'),{studentId:'00001',score:28,submitted:true,updatedBy:uid});
 await batch.commit();
});
test.afterAll(async()=>{if(admin)await deleteApp(admin)});
test.beforeEach(async ({context}) => {
 const allowedOrigins = new Set([base, 'http://127.0.0.1:9099', 'http://127.0.0.1:8080']);
 await context.route('**/*', route => {
  const {origin} = new URL(route.request().url());
  return allowedOrigins.has(origin) ? route.continue() : route.abort();
 });
});
test('mobile assessment saves explicit zero, reloads, and auto-saves with audit',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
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

test('smart grading restores categories, profile and bonus after refresh',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:390,height:844});
 page.on('dialog',dialog=>dialog.accept());
 await page.goto(base+'/login/teacher');
 await expect(page.locator('.login-status')).toHaveText('ยินดีต้อนรับคุณครู',{timeout:30000});
 await page.getByLabel('อีเมล',{exact:true}).fill(email);
 await page.getByLabel('รหัสผ่าน',{exact:true}).fill(password);
 await page.getByRole('button',{name:'เข้าสู่ระบบ',exact:true}).click();
 await expect(page.locator('.login-status')).toHaveText('บัญชีได้รับอนุญาตแล้ว',{timeout:30000});
 const open=async()=>{
  await page.goto(base+'/local/academic-rehearsal');
  await page.getByRole('button',{name:'จัดการคะแนน หมวดงานและเกรด'}).click();
  const panel=page.locator('.demo-grade-panel');
  await panel.getByRole('button',{name:'โหลดเกณฑ์ประจำวิชา',exact:true}).click();
  await expect(panel.getByRole('button',{name:'บันทึกเกณฑ์ประจำวิชา',exact:true})).toBeEnabled({timeout:30000});
  await panel.getByRole('button',{name:'โหลดหมวดงานเดิม',exact:true}).click();
  await expect(panel.getByText(/โหลดหมวด \d\/4 งาน/)).toBeVisible({timeout:30000});
  return panel;
 };
 let panel=await open();
 const assignments=panel.locator('.academic-work-grid select');
 await expect(assignments).toHaveCount(4);
 for(let i=0;i<4;i++)await assignments.nth(i).selectOption(String(i));
 await panel.getByRole('button',{name:'บันทึกหมวดงาน 4 งาน',exact:true}).click();
 await expect(panel.getByText('บันทึกหมวดงาน 4/4 งาน',{exact:true})).toBeVisible({timeout:30000});
 for(let i=0;i<4;i++)expect((await db.doc(course+'/assignmentCategories/demo-work-'+(i+1)).get()).data().values.category).toBe(i);
 const totals=panel.locator('details.academic-fold').filter({has:page.locator('summary').filter({hasText:'คะแนนรวม · ตัวเลือกคะแนนเสริมและการปัดคะแนน'})});
 await totals.locator('summary').first().click();
 await totals.getByRole('button',{name:'โหลดคะแนนเสริมเดิม',exact:true}).click();
 await expect(totals.getByText('โหลดคะแนนเสริมแล้ว 3 คน · เลือกเปิดใช้งานเพื่อคำนวณ',{exact:true})).toBeVisible({timeout:30000});
 await totals.getByLabel('เปิดช่องคะแนนเสริมกลางภาค / ปลายภาค (ไม่บังคับ)',{exact:true}).check();
 await panel.getByRole('button',{name:'บันทึกเกณฑ์ประจำวิชา',exact:true}).click();
 await expect(panel.getByText('บันทึกเกณฑ์ฉบับร่างแล้ว',{exact:true})).toBeVisible({timeout:30000});
 const bonus=panel.getByLabel('คะแนนเสริมกลางภาค 00001',{exact:true});
 await bonus.fill('0');
 await totals.getByRole('button',{name:'บันทึกคะแนนเสริม 1 คน',exact:true}).click();
 const ref=db.doc(course+'/termBonusDrafts/00001');
 await expect.poll(async()=> (await ref.get()).data()?.revision,{timeout:30000}).toBe(1);
 await expect(totals.getByRole('button',{name:'บันทึกคะแนนเสริม 0 คน',exact:true})).toBeDisabled({timeout:30000});
 expect((await ref.get()).data().values).toEqual({midCents:0,finalCents:null});
 await totals.getByLabel('Auto Save คะแนนเสริม',{exact:true}).check();
 await bonus.fill('1.25');
 await expect.poll(async()=> (await ref.get()).data()?.revision,{timeout:30000}).toBe(2);
 await expect(totals.getByRole('button',{name:'บันทึกคะแนนเสริม 0 คน',exact:true})).toBeDisabled({timeout:30000});
 expect((await ref.get()).data().values).toEqual({midCents:125,finalCents:null});
 expect((await ref.collection('history').get()).size).toBe(1);
 panel=await open();
 await expect(panel.getByText('โหลดหมวด 4/4 งาน · ตรวจงานที่ยังไม่จัดหมวด',{exact:true})).toBeVisible();
 const reopened=panel.locator('details.academic-fold').filter({has:page.locator('summary').filter({hasText:'คะแนนรวม · ตัวเลือกคะแนนเสริมและการปัดคะแนน'})});
 await reopened.locator('summary').first().click();
 await expect(reopened.getByLabel('เปิดช่องคะแนนเสริมกลางภาค / ปลายภาค (ไม่บังคับ)',{exact:true})).toBeChecked();
 await reopened.getByRole('button',{name:'โหลดคะแนนเสริมเดิม',exact:true}).click();
 await expect(panel.getByLabel('คะแนนเสริมกลางภาค 00001',{exact:true})).toHaveValue('1.25',{timeout:30000});
 await expect(panel.getByLabel('คะแนนเสริมปลายภาค 00001',{exact:true})).toHaveValue('');
 expect((await db.doc(course+'/work/demo-work-1/submissions/00001').get()).data().score).toBe(28);
});


// Real CSS regression, synthetic names only. No Firebase reads or writes in this test.
test('mobile five-column score table keeps status and actions readable without page overflow',async({page})=>{
 const {readFile}=await import('node:fs/promises');
 const css=await readFile(new URL('../app/workspace/garden.css',import.meta.url),'utf8');
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>*,*::before,*::after{box-sizing:border-box}body{margin:0;padding:12px}button,input,select{font:inherit}</style></head><body><main class="teacher-hub hybrid-workspace"><div class="sakura-scanner teaching-grid"><section class="panel"><div class="filters score-search-filters"><label>ค้นหานักเรียน<input value="Synthetic"></label><label>สถานะ<select><option>ทั้งหมด</option></select></label></div><div class="score-table-scroll" role="region"><table class="sakura-score-table current-score-table"><caption>ตารางคะแนน</caption><thead><tr><th>เลขที่</th><th>นักเรียน</th><th>คะแนน / 5</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody><tr><td>1</td><td>Synthetic Student</td><td>4</td><td><span class="checking-status">ตรวจแล้ว</span></td><td><div class="score-row-actions"><button>แก้คะแนน</button><button>ยกเลิกส่ง</button></div></td></tr></tbody></table></div></section></div></main></body></html>');
  await page.addStyleTag({content:css});
  const geometry=await page.evaluate(()=>{
   const wrap=document.querySelector('.score-table-scroll'),table=document.querySelector('.current-score-table'),status=table.querySelector('th:nth-child(4)'),actions=table.querySelector('th:nth-child(5)'),button=table.querySelector('button'),input=document.querySelector('.score-search-filters input');
   wrap.scrollLeft=wrap.scrollWidth;
   return {page:document.documentElement.scrollWidth,viewport:innerWidth,wrap:wrap.clientWidth,scroll:wrap.scrollWidth,position:wrap.scrollLeft,status:status.getBoundingClientRect().width,actions:actions.getBoundingClientRect().width,button:button.getBoundingClientRect().height,whiteSpace:getComputedStyle(button).whiteSpace,input:input.getBoundingClientRect().width};
  });
  expect(geometry.page).toBeLessThanOrEqual(geometry.viewport+1);
  expect(geometry.scroll).toBeGreaterThan(geometry.wrap);
  expect(geometry.position).toBeGreaterThan(0);
  expect(geometry.status).toBeGreaterThanOrEqual(106);
  expect(geometry.actions).toBeGreaterThanOrEqual(145);
  expect(geometry.button).toBeGreaterThanOrEqual(44);
  expect(geometry.whiteSpace).toBe('nowrap');
  expect(geometry.input).toBeLessThanOrEqual(width);
 }
});


test('assignment metadata Enter and button persist without changing deadlines or scores',async({page})=>{
 test.setTimeout(120000);
 const id='multi_0123456789abcdefghij',ref=db.doc(course+'/work/'+id);
 const before={title:'1',maxScore:1,active:true,createdBy:uid};
 await ref.set(before);
 const sub=ref.collection('submissions').doc('00001');
 await sub.set({studentId:'00001',score:1,submitted:true,updatedBy:uid});
 const dialogs=[];
 page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.accept()});
 await page.setViewportSize({width:390,height:844});
 await page.goto(base+'/login/teacher');
 await expect(page.locator('.login-status')).toHaveText('ยินดีต้อนรับคุณครู',{timeout:30000});
 await page.getByLabel('อีเมล',{exact:true}).fill(email);
 await page.getByLabel('รหัสผ่าน',{exact:true}).fill(password);
 await page.getByRole('button',{name:'เข้าสู่ระบบ',exact:true}).click();
 await expect(page.locator('.login-status')).toHaveText('บัญชีได้รับอนุญาตแล้ว',{timeout:30000});
 const open=async()=>{
  await page.goto(base+'/workspace');
  const shortcut=page.locator('.dashboard-shortcuts').getByRole('button',{name:/ตรวจงาน/});
  await expect(shortcut).toBeVisible({timeout:30000});
  await shortcut.click({timeout:30000});
  const scanner=page.locator('.sakura-scanner');
  await expect(scanner).toBeVisible({timeout:30000});
  const selectors=scanner.locator('.checking-selectors select');
  const subject=selectors.nth(0),room=selectors.nth(1),work=selectors.nth(2);
  await expect(subject.locator('option[value="DEMO"]')).toHaveCount(1,{timeout:30000});
  await subject.selectOption('DEMO');
  await expect(room.locator('option[value="DEMO"]')).toHaveCount(1,{timeout:30000});
  await room.selectOption('DEMO');
  await expect(work.locator('option[value="'+id+'"]')).toHaveCount(1,{timeout:30000});
  await work.selectOption(id);
  await page.getByRole('button',{name:'แก้ไขงาน',exact:true}).click();
  await page.getByRole('button',{name:'ตรวจสอบห้องที่มีงานนี้',exact:true}).click();
  await expect(page.getByLabel('ชื่องานใหม่',{exact:true})).toBeVisible({timeout:30000});
 };
 await open();
 await page.getByLabel('ชื่องานใหม่',{exact:true}).fill('2');
 await page.getByLabel('ชื่องานใหม่',{exact:true}).press('Enter');
 await expect.poll(async()=> (await ref.get()).data()?.title,{timeout:30000}).toBe('2');
 await expect(page.getByRole('heading',{name:'ตรวจงาน · 2',exact:true})).toBeVisible();
 expect(dialogs.at(-1)).toContain('แก้ชื่อและคะแนนเต็ม');
 await open();
 await expect(page.getByLabel('ชื่องานใหม่',{exact:true})).toHaveValue('2');
 await page.getByLabel('คะแนนเต็มใหม่',{exact:true}).fill('2');
 await page.getByRole('button',{name:'บันทึกชื่อและคะแนนเต็ม 1 ห้อง',exact:true}).click();
 await expect.poll(async()=> (await ref.get()).data()?.maxScore,{timeout:30000}).toBe(2);
 await open();
 await expect(page.getByLabel('คะแนนเต็มใหม่',{exact:true})).toHaveValue('2');
 const after=(await ref.get()).data();
 expect(after.title).toBe('2');expect(after.deadline).toBeUndefined();expect(after.revisionDeadline).toBeUndefined();
 expect((await sub.get()).data().score).toBe(1);
});
