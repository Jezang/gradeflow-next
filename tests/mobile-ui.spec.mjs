import {test,expect} from '@playwright/test';
test.beforeEach(async({page})=>{
 await page.context().route('**/*',route=>{
  const url=new URL(route.request().url());
  return url.hostname==='127.0.0.1'&&url.port==='3000'?route.continue():route.abort();
 });
});
async function noPageOverflow(page){
 const dimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
 expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
}
test('actual exam score-entry component accepts zero and presents review without saving',async({page})=>{
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await expect(page.getByRole('heading',{name:'กรอกคะแนน · สอบกลางภาค'})).toBeVisible();
 const input=page.getByRole('textbox',{name:'คะแนนใหม่ 00001'});
 await input.fill('0');
 await expect(input).toHaveValue('0');
 await expect(page.getByRole('button',{name:'ตรวจสอบก่อนบันทึกทั้งหมด'})).toBeEnabled();
 await page.getByRole('button',{name:'ตรวจสอบก่อนบันทึกทั้งหมด'}).click();
 await expect(page.getByRole('heading',{name:'ยืนยันรายการที่จะบันทึก'})).toBeVisible();
 await expect(page.getByRole('button',{name:'ยืนยันบันทึก 1 คน'})).toBeEnabled();
 await noPageOverflow(page);
 const region=page.getByRole('region',{name:'ตารางกรอกคะแนนสอบ'});
 const size=await region.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));
 expect(size.scroll).toBeGreaterThan(size.client);
 await input.fill('21');
 await expect(page.getByText('คะแนนไม่ถูกต้อง',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'ตรวจสอบก่อนบันทึกทั้งหมด'})).toBeDisabled();
});
test('exam demo supports touch answers and page lifecycle fallback without real submission',async({page})=>{
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'สอบออนไลน์ทดลอง'}).click();
 await page.getByRole('button',{name:'เริ่มข้อสอบทดลอง 3 นาที'}).click();
 await page.getByText('She goes to school.',{exact:true}).click();
 await expect(page.getByText(/ตอบแล้ว 1\/3/)).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 await expect(page.getByText(/หน้าสอบไม่แสดงอยู่/)).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
 const notice=page.getByRole('dialog',{name:'ตรวจพบการออกจากหน้าสอบ'});
 await expect(notice).toBeVisible();
 await expect(notice.getByText(/ครั้งที่ 1/)).toBeVisible();
 await expect(page.locator('button').filter({hasText:'ส่งคำตอบทดลอง'})).toBeDisabled();
 await notice.getByRole('button',{name:'รับทราบและทำข้อสอบต่อ'}).click();
 await expect(notice).toHaveCount(0);
 await expect(page.getByText(/หน้าสอบไม่แสดง 1 ครั้ง/)).toBeVisible();
 await expect(page.getByText(/ตอบแล้ว 1\/3/)).toBeVisible();
 await expect(page.getByRole('radio',{name:'She goes to school.'})).toBeChecked();
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 await expect(page.getByText(/หน้าสอบไม่แสดงอยู่/)).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
 await expect(notice.getByText(/ครั้งที่ 2/)).toBeVisible();
 await notice.getByRole('button',{name:'รับทราบและทำข้อสอบต่อ'}).click();
 await expect(notice).toHaveCount(0);
 await noPageOverflow(page);
 page.once('dialog',d=>d.accept());
 await page.getByRole('button',{name:'ส่งคำตอบทดลอง'}).click();
 await expect(page.getByRole('heading',{name:'ส่งคำตอบทดลองแล้ว'})).toBeVisible();
 await expect(page.getByText(/ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์/)).toBeVisible();
});
test('synthetic student portal preview filters subjects and retains navigation on small screens',async({page})=>{
 await page.goto('/student-preview');
 await expect(page.getByRole('heading',{name:/สวัสดี นักเรียนจำลอง/})).toBeVisible();
 await page.getByRole('combobox',{name:'รายวิชา'}).selectOption('ภาษาอังกฤษ');
 await expect(page.locator('#works article')).toHaveCount(2);
 await expect(page.getByRole('navigation',{name:'เมนูนักเรียน'})).toBeVisible();
 await page.getByRole('link',{name:/โปรไฟล์/}).click();
 await page.getByRole('combobox',{name:'ธีม'}).selectOption('mint');
 await expect(page.locator('.student-preview')).toHaveAttribute('data-theme','mint');
 await noPageOverflow(page);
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

test('mobile exam manager adds a bank question and previews a shuffled form', async ({page}) => {
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'จัดข้อสอบทดลอง'}).click();
 await page.getByText('คลังคำถามตัวอย่าง',{exact:true}).click();
 const add=page.getByRole('button',{name:'เพิ่มจากคลัง What is the past tense of go?'});
 await add.click();
 await expect(add).toBeDisabled();
 await expect(page.getByRole('heading',{name:'ข้อสอบฉบับร่าง · 2 ข้อ'})).toBeVisible();
 await page.getByLabel('เปิดสอบ (เวลาไทย)',{exact:true}).fill('2026-12-10T09:00');
 await page.getByLabel('ปิดสอบ (เวลาไทย)',{exact:true}).fill('2026-12-10T10:00');
 await page.getByRole('button',{name:'ตรวจสอบฉบับร่าง'}).click();
 await page.getByRole('button',{name:'ทดลองสุ่มข้อสอบ'}).click();
 const preview=page.getByRole('region',{name:'ตัวอย่างข้อสอบที่สุ่ม'});
 await expect(preview.getByText(/What is the past tense of go\?/)).toBeVisible();
 await expect(preview.getByRole('group')).toHaveCount(2);
 await expect(preview.getByLabel('เฉลย')).toHaveCount(0);
 await noPageOverflow(page);
});

test('opt-in exam autosave restores selected answers after a same-tab reload',async({page})=>{
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'สอบออนไลน์ทดลอง'}).click();
 await page.getByRole('checkbox',{name:/ทดลอง Auto Save/}).check();
 await page.getByRole('button',{name:'เริ่มข้อสอบทดลอง 3 นาที'}).click();
 await page.getByText('She goes to school.',{exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('gradeflow:synthetic-exam-lab:v1')||'{}').answers?.['0'])).toBe(0);
 const deadline=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('gradeflow:synthetic-exam-lab:v1')).session.deadline);
 await page.reload();
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'สอบออนไลน์ทดลอง'}).click();
 await page.getByRole('button',{name:'เปิดฉบับร่างเดิม'}).click();
 const notice=page.getByRole('dialog',{name:'ตรวจพบการออกจากหน้าสอบ'});
 if(await notice.isVisible())await notice.getByRole('button',{name:'รับทราบและทำข้อสอบต่อ'}).click();
 await expect(page.getByRole('radio',{name:'She goes to school.'})).toBeChecked();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('gradeflow:synthetic-exam-lab:v1')).session.deadline)).toBe(deadline);
 await noPageOverflow(page);
});

test('mobile teacher exam monitor filters review cues and simulates progress without a live connection',async({page})=>{
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'ติดตามสอบทดลอง'}).click();
 await expect(page.getByRole('heading',{name:'Exam Monitor',exact:true})).toBeVisible();
 await expect(page.locator('.exam-monitor-card')).toHaveCount(5);
 await page.getByLabel('กรองสถานะ',{exact:true}).selectOption('review');
 await expect(page.locator('.exam-monitor-card')).toHaveCount(2);
 await page.getByRole('button',{name:'ดูเหตุการณ์ นักเรียนจำลอง 2'}).click();
 await expect(page.getByRole('region',{name:'เหตุการณ์ นักเรียนจำลอง 2'}).getByText(/กลับเข้าหน้าสอบ/)).toBeVisible();
 await page.getByLabel('ค้นหาชื่อหรือเลขที่').fill('5');
 await expect(page.locator('.exam-monitor-card')).toHaveCount(1);
 await page.getByRole('button',{name:'เริ่มจำลองใหม่'}).click();
 await page.getByRole('button',{name:'จำลองความคืบหน้า'}).click();
 await expect(page.locator('.exam-monitor-card').filter({hasText:'เลขที่ 1 ·'})).toContainText('16/20');
 await noPageOverflow(page);
});

test('mobile exam results preserve zero and block wrong destination before review',async({page})=>{
 await page.goto('/local/mobile-rehearsal');
 await expect(page.locator('[data-mobile-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'ผลสอบทดลอง'}).click();
 await expect(page.getByRole('heading',{name:'Exam Result Center'})).toBeVisible();
 await expect(page.locator('.exam-monitor-card').filter({hasText:'เลขที่ 3 ·'})).toContainText('0 / 20');
 await expect(page.getByRole('checkbox',{name:'เลือกตรวจสอบคะแนน นักเรียนจำลอง 4'})).toBeDisabled();
 await page.getByRole('button',{name:'เลือกผู้ส่งทั้งหมด'}).click();
 await page.getByLabel('ช่องคะแนนปลายทาง').selectOption('final');
 await expect(page.getByRole('button',{name:'สร้างรายการตรวจสอบเท่านั้น'})).toBeDisabled();
 await page.getByLabel('ช่องคะแนนปลายทาง').selectOption('midterm');
 await page.getByRole('checkbox',{name:'ยืนยันว่าตรวจสอบประเภทสอบและคะแนนแล้ว'}).check();
 await page.getByRole('button',{name:'สร้างรายการตรวจสอบเท่านั้น'}).click();
 await expect(page.getByRole('heading',{name:'รายการจำลอง · 3 คน'})).toBeVisible();
 await expect(page.getByText('demo-3 · 0 / 20',{exact:true})).toBeVisible();
 await noPageOverflow(page);
});

async function openSakura(page,all=true){
 await page.goto('/local/sakura-rehearsal');
 await expect(page.locator('[data-sakura-ready="true"]')).toBeVisible();
 if(all)await page.getByRole('button',{name:'ดูทั้งหมด',exact:true}).click();
}
test('Sakura QR rehearsal rejects duplicate and expired scans and isolates attendance merit',async({page})=>{
 await openSakura(page);
 await page.getByRole('button',{name:'ทดลอง QR Attendance'}).click();
 await expect(page.getByAltText('QR เช็กชื่อจำลอง')).toBeVisible();
 await page.getByRole('button',{name:'จำลองการสแกน'}).click();
 await expect(page.getByText('5 Petals',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'จำลองการสแกน'}).click();
 await expect(page.getByText(/ปฏิเสธการสแกน/)).toBeVisible();
 await expect(page.getByText('5 Petals',{exact:true})).toBeVisible();
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
 await page.getByLabel('เวลาเข้าเรียน',{exact:true}).selectOption('2000');
 await page.getByRole('button',{name:'จำลองการสแกน'}).click();
 await expect(page.getByText('2 Petals',{exact:true})).toBeVisible();
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-3');
 await page.getByLabel('เวลาเข้าเรียน',{exact:true}).selectOption('3000');
 await page.getByRole('button',{name:'จำลองการสแกน'}).click();
 await expect(page.getByText(/ปฏิเสธการสแกน/)).toBeVisible();
 await expect(page.getByText('0 Petals',{exact:true})).toBeVisible();
 await noPageOverflow(page);
});
test('Sakura shared wallet reserves score requests, grants free event costumes and keeps students isolated',async({page})=>{
 await openSakura(page);
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-3');
 await page.getByRole('button',{name:'ส่งคำขอจำลอง'}).click();
 await expect(page.getByText('คงเหลือ 5 · สำรองคำขอ 5 · ใช้ซื้อชุดได้ 0 Petals',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'สวมใส่ School Day',exact:true}).click();
 await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
 await expect(page.getByRole('button',{name:'แลก Christmas Starlight',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'สร้างกิจกรรมจำลอง'}).click();
 await page.getByLabel('วันที่ทดลอง (รวมวันสิ้นสุด)',{exact:true}).fill('2026-12-26');
 await expect(page.getByRole('button',{name:'รับรางวัลจำลอง'})).toBeDisabled();
 await page.getByLabel('วันที่ทดลอง (รวมวันสิ้นสุด)',{exact:true}).fill('2026-12-25');
 await page.getByRole('button',{name:'พักกิจกรรม',exact:true}).click();
 await expect(page.getByRole('button',{name:'รับรางวัลจำลอง'})).toBeDisabled();
 await page.getByRole('button',{name:'เปิดกิจกรรม',exact:true}).click();
 await page.getByRole('button',{name:'รับรางวัลจำลอง'}).click();
 await expect(page.getByRole('button',{name:'รับแล้ว',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'สวมใส่ Christmas Starlight',exact:true}).click();
 await expect(page.getByText('คงเหลือ 5 · สำรองคำขอ 5 · ใช้ซื้อชุดได้ 0 Petals',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'อนุมัติ นักเรียนจำลอง 3',exact:true})).toBeDisabled();
 await page.getByLabel('เหตุผลการตรวจสอบ').fill('Synthetic review');
 await page.getByRole('button',{name:'อนุมัติ นักเรียนจำลอง 3',exact:true}).click();
 await expect(page.getByText('คงเหลือ 0 Petals · ใช้แล้ว 5 · คะแนนอนุมัติจำลอง 1',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'สวมใส่ Christmas Starlight',exact:true}).click();
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
 await expect(page.getByRole('button',{name:'แลก Christmas Starlight',exact:true})).toBeEnabled();
 await noPageOverflow(page);
 await page.reload();
 await expect(page.locator('[data-sakura-ready="true"]')).toBeVisible();
 await page.getByRole('button',{name:'กิจกรรม',exact:true}).click();
 await expect(page.getByText('ยังไม่มีกิจกรรม',{exact:true})).toBeVisible();
});
test('Sakura avatar exports local PNG and invalidates preview when character changes',async({page})=>{
 await openSakura(page);
 const profile=page.locator('.profile-rehearsal');
 await profile.getByLabel('ตัวละครฟรี',{exact:true}).selectOption('rabbit');
 await profile.getByRole('button',{name:'เปิดแอนิเมชัน'}).click();
 await expect(profile.locator('.profile-rehearsal-motion')).toBeVisible();
 await page.emulateMedia({reducedMotion:'reduce'});
 expect(await profile.locator('.profile-rehearsal-motion .avatar-studio-character').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
 await profile.getByText('Share Studio · My Sakura Avatar',{exact:true}).click();
 await profile.getByRole('button',{name:'สร้างภาพ PNG'}).click();
 const image=profile.getByAltText('ภาพตัวอย่างสำหรับแชร์');
 await expect(image).toBeVisible({timeout:20000});
 await expect.poll(()=>image.evaluate(el=>[el.naturalWidth,el.naturalHeight])).toEqual([1080,1920]);
 await expect(profile.getByRole('link',{name:'บันทึก PNG'})).toHaveAttribute('download','sakura-avatar-story.png');
 await profile.getByLabel('ขนาดภาพ').selectOption('post');
 await expect(image).toHaveCount(0);
 await profile.getByRole('button',{name:'สร้างภาพ PNG'}).click();
 await expect(image).toBeVisible({timeout:20000});
 await expect.poll(()=>image.evaluate(el=>[el.naturalWidth,el.naturalHeight])).toEqual([1080,1080]);
 await profile.getByLabel('ตัวละครฟรี',{exact:true}).selectOption('panda');
 await expect(image).toHaveCount(0);
 await noPageOverflow(page);
});
test('preview Sakura routes remain unavailable in local disabled-Firebase mode',async({page})=>{
 for(const path of ['/staging/qr-merit','/staging/merit-approval']){
  const response=await page.goto(path);
  expect(response?.status()).toBe(404);
 }
});

test('Sakura unified QR credits fund a score request or costume but cannot be spent twice',async({page})=>{
 await openSakura(page);
 await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 0 Petals',{exact:true})).toBeVisible();
 const scan=page.getByRole('button',{name:'สแกนเข้ากระเป๋ากลาง',exact:true});
 await scan.click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 5 Petals',{exact:true})).toBeVisible();
 await scan.click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 5 Petals',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'ส่งคำขอจำลอง'}).click();
 await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
 await expect(page.getByRole('button',{name:'แลก Sakura Frame',exact:true})).toBeDisabled();
 await page.getByLabel('เหตุผลการตรวจสอบ').fill('Synthetic review');
 await page.getByRole('button',{name:'อนุมัติ นักเรียนจำลอง 1',exact:true}).click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 0 Petals',{exact:true})).toBeVisible();
 await expect(page.getByText('แต้มจากการเช็กชื่อ 5 Petals',{exact:true})).toBeVisible();
 await scan.click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 0 Petals',{exact:true})).toBeVisible();
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
 await page.getByLabel('เวลาสแกนกระเป๋ากลาง',{exact:true}).selectOption('2000');
 await scan.click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 2 Petals',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'แลก Sakura Frame',exact:true}).click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 0 Petals',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'สวมใส่ Sakura Frame',exact:true})).toBeEnabled();
 await noPageOverflow(page);
});

test('Sakura compact navigation preserves shared wallet and profile state across sections',async({page})=>{
 await openSakura(page,false);
 const nav=page.getByRole('navigation',{name:'เมนู Sakura Studio'});
 const go=name=>nav.getByRole('button',{name,exact:true}).click();
 await expect(nav.getByRole('button',{name:'เช็กชื่อ',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('heading',{name:'เช็กชื่อเข้ากระเป๋ากลาง',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Costume Shop & Wardrobe'})).toBeHidden();
 await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
 await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
 await page.getByRole('button',{name:'สแกนเข้ากระเป๋ากลาง',exact:true}).click();
 await expect(page.getByText('ยอดกระเป๋ากลาง 5 Petals',{exact:true})).toBeVisible();
 await go('ร้านชุด');
 await expect(page.getByRole('heading',{name:'Costume Shop & Wardrobe'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'เช็กชื่อเข้ากระเป๋ากลาง',exact:true})).toBeHidden();
 await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
 await page.getByRole('button',{name:'แลก Sakura Frame',exact:true}).click();
 await go('เช็กชื่อ');
 await expect(page.getByText('ยอดกระเป๋ากลาง 3 Petals',{exact:true})).toBeVisible();
 await go('ร้านชุด');
 await expect(page.getByRole('button',{name:'สวมใส่ Sakura Frame',exact:true})).toBeVisible();
 await go('โปรไฟล์');
 await page.getByLabel('ตัวละครฟรี',{exact:true}).selectOption('rabbit');
 await go('รางวัล');await go('โปรไฟล์');
 await expect(page.getByLabel('ตัวละครฟรี',{exact:true})).toHaveValue('rabbit');
 await noPageOverflow(page);
});
