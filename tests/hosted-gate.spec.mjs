import {test,expect} from '@playwright/test';
const routes=[
 ['academic-demo','ห้องเรียนวิชาการ'],['attendance-history','Attendance History'],
 ['exam-manager','Sakura Exam Manager'],['exam-monitor','Exam Monitor'],
 ['exam-results','Exam Result Center'],['merit-approval','Merit Approval Center'],
 ['online-exam-demo','Sakura Exam Lab'],['qr-merit','QR Smart Attendance']
];
const allowed=process.env.GF_HOSTED_GATE_SCENARIO==='valid-preview';
for(const [path,heading] of routes)test('hosted gate '+path,async({page})=>{
 const external=[];
 await page.context().route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin==='http://127.0.0.1:3011')return route.continue();
  external.push(url.origin);return route.abort();
 });
 const response=await page.goto('/staging/'+path);
 expect(response?.status()).toBe(allowed?200:404);
 if(allowed){
  await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  const robots=await page.locator('meta[name="robots"]').getAttribute('content');
  expect(robots).toContain('noindex');
  const dimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
 }else await expect(page.getByRole('heading',{name:heading,exact:true})).toHaveCount(0);
 expect(external).toEqual([]);
});
test('closed gate returns HTTP 404 for the Sakura Life rehearsal',async({request})=>{
 const response=await request.get('/local/sakura-life-rehearsal',{maxRedirects:0});
 expect(response.status()).toBe(404);
});
test('hosted simulation never exposes development-only harnesses',async({request})=>{
 test.skip(process.env.GF_HOSTED_GATE_SCENARIO==='local-opt-in-off','Other local harnesses have their own gates');
 for(const path of ['/local/sakura-rehearsal','/local/mobile-rehearsal'])expect((await request.get(path)).status()).toBe(404);
});

// Exercise the actual hosted-gated routes, not the development-only harness.
// Observe and abort every external HTTP request and every same-origin mutation.
// These tests use a fake configuration and a loopback dev server, not Vercel/Firebase.
async function forbidNetworkMutation(page){
 const blocked=[];
 await page.context().route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin==='http://127.0.0.1:3011'&&['GET','HEAD'].includes(req.method()))return route.continue();
  blocked.push({origin:url.origin,method:req.method()});
  return route.abort();
 });
 return blocked;
}
async function noOverflow(page){
 const sizes=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
 expect(sizes.scroll).toBeLessThanOrEqual(sizes.viewport+1);
}
if(allowed){
 test('hosted Sakura wallet keeps duplicate QR and score exchange local',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('button',{name:'ดูทั้งหมด',exact:true}).click();
  await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
  const scan=page.getByRole('button',{name:'สแกนเข้ากระเป๋ากลาง',exact:true});
  const balance=n=>page.getByText('ยอดกระเป๋ากลาง '+n+' Petals',{exact:true});
  await expect(balance(0)).toBeVisible();
  await scan.click();await expect(balance(5)).toBeVisible();
  await scan.click();await expect(balance(5)).toBeVisible();
  await page.getByRole('button',{name:'ส่งคำขอจำลอง',exact:true}).click();
  await expect(page.getByText('ส่งคำขอจำลองแล้ว ยังไม่หักแต้ม',{exact:true})).toBeVisible();
  await expect(balance(5)).toBeVisible();
  await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
  await expect(page.getByRole('button',{name:'แลก Sakura Frame',exact:true})).toBeDisabled();
  await page.getByLabel('เหตุผลการตรวจสอบ').fill('Synthetic review');
  await page.getByRole('button',{name:'อนุมัติ นักเรียนจำลอง 1',exact:true}).click();
  await expect(balance(0)).toBeVisible();
  await scan.click();await expect(balance(0)).toBeVisible();
  await noOverflow(page);
  await page.reload();
  await expect(balance(12)).toBeVisible();
  expect(blocked).toEqual([]);
 });
 test('hosted exam saves and restores a synthetic answer only in the current tab',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/online-exam-demo');
  await page.getByRole('checkbox',{name:/ทดลอง Auto Save/}).check();
  await page.getByRole('button',{name:'เริ่มข้อสอบทดลอง 3 นาที'}).click();
  await page.getByText('She goes to school.',{exact:true}).click();
  const read=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('gradeflow:synthetic-exam-lab:v1')||'{}'));
  await expect.poll(async()=> (await read()).answers?.['0']).toBe(0);
  const deadline=(await read()).session.deadline;
  await page.reload();
  await page.getByRole('button',{name:'เปิดฉบับร่างเดิม'}).click();
  const notice=page.getByRole('dialog',{name:'ตรวจพบการออกจากหน้าสอบ'});
  if(await notice.isVisible())await notice.getByRole('button',{name:'รับทราบและทำข้อสอบต่อ'}).click();
  await expect(page.getByRole('radio',{name:'She goes to school.'})).toBeChecked();
  await expect.poll(async()=> (await read()).session.deadline).toBe(deadline);
  await noOverflow(page);
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'ส่งคำตอบทดลอง'}).click();
  await expect(page.getByRole('heading',{name:'ส่งคำตอบทดลองแล้ว'})).toBeVisible();
  await expect(page.getByText(/ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์/)).toBeVisible();
  expect(blocked).toEqual([]);
 });
 test('hosted SGS mock refuses conflicting rows without any HTTP mutation',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/academic-demo');
  await page.getByRole('button',{name:'ห้องทดลอง',exact:true}).click();
  const mock=page.locator('details').filter({has:page.getByText('Sakura SGS Assistant · ห้องทดลอง Auto Fill',{exact:true})});
  await mock.locator('summary').click();
  const fill=mock.getByRole('button',{name:'ทดลอง Auto Fill',exact:true});
  const confirm=mock.getByRole('checkbox',{name:'ยืนยันว่าต้องการทดลองกรอกเฉพาะข้อมูลสมมติ'});
  await expect(fill).toBeDisabled();
  await confirm.check();await fill.click();
  await expect(mock.getByRole('status')).toContainText('กรอกจำลอง');
  for(const scenario of ['ทดสอบคะแนนเดิมไม่ตรง','ทดสอบรหัสซ้ำ','ทดสอบรายชื่อไม่ครบ']){
   await mock.getByRole('button',{name:scenario,exact:true}).click();
   const before=await mock.locator('tbody').innerText();
   await confirm.check();await fill.click();
   await expect(mock.getByRole('alert')).toBeVisible();
   await expect.poll(()=>mock.locator('tbody').innerText()).toBe(before);
   await expect(fill).toBeDisabled();
  }
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted Sakura Life decorates a free home and cares for an isolated virtual pet',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  const nav=page.getByRole('navigation',{name:'เมนู Sakura Studio'});
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'});
  await expect(life.getByRole('heading',{name:'บ้านและสัตว์เลี้ยงของฉัน'})).toBeVisible();
  await life.getByLabel('ธีมบ้าน').selectOption('magic');
  await life.getByRole('button',{name:'ตำแหน่ง 3 · ว่าง',exact:true}).click();
  await life.getByRole('button',{name:'โคมไฟดาว ฟรี'}).click();
  await expect(life.getByRole('button',{name:'ตำแหน่ง 3 · โคมไฟดาว'})).toBeVisible();
  await life.getByRole('button',{name:'ตำแหน่ง 5 · ว่าง',exact:true}).click();
  await life.getByRole('button',{name:'โคมไฟดาว ฟรี'}).click();
  await expect(life.getByRole('button',{name:'ตำแหน่ง 3 · ว่าง'})).toBeVisible();
  await expect(life.getByRole('button',{name:'ตำแหน่ง 5 · โคมไฟดาว'})).toBeVisible();
  await life.getByLabel('สัตว์เลี้ยง').selectOption('rabbit');
  await expect(life.getByRole('img',{name:'ตัวอย่างตัวละคร กระต่าย',exact:true})).toBeVisible();
  for(let i=0;i<3;i++)await life.getByRole('button',{name:'ให้อาหาร',exact:true}).click();
  await expect(life.getByRole('progressbar',{name:'อิ่ม',exact:true})).toHaveAttribute('value','100');
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
  await expect(life.getByLabel('ธีมบ้าน')).toHaveValue('sakura');
  await expect(life.getByRole('progressbar',{name:'อิ่ม',exact:true})).toHaveAttribute('value','60');
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-1');
  await expect(life.getByLabel('ธีมบ้าน')).toHaveValue('magic');
  await expect(life.getByLabel('สัตว์เลี้ยง')).toHaveValue('rabbit');
  await noOverflow(page);
  await life.getByRole('button',{name:'คืนบ้านเริ่มต้น'}).click();
  await expect(life.getByLabel('ธีมบ้าน')).toHaveValue('sakura');
  await expect(life.getByRole('progressbar',{name:'อิ่ม',exact:true})).toHaveAttribute('value','60');
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted Sakura Village requires opt-in and permits only read-only visits and a single heart',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),student=page.getByLabel('นักเรียน',{exact:true});
  await life.getByRole('navigation',{name:'เมนู Sakura Life'}).getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  const visit=life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 2',exact:true});
  await expect(visit).toBeDisabled();
  await student.selectOption('demo-2');
  await life.getByLabel('เปิดบ้านให้เพื่อนชม').check();
  await student.selectOption('demo-1');
  await expect(visit).toBeEnabled();
  await visit.click();
  const guest=life.getByRole('region',{name:'บ้านที่กำลังเยี่ยม'});
  await expect(guest).toBeVisible();
  await expect(guest.getByRole('button')).toHaveCount(2);
  await expect(guest.getByRole('progressbar')).toHaveCount(0);
  await guest.getByRole('button',{name:'ส่งหัวใจให้เพื่อน'}).click();
  await expect(guest.getByRole('button',{name:'ส่งหัวใจแล้ว'})).toBeDisabled();
  await guest.getByRole('button',{name:'กลับหมู่บ้าน'}).click();
  await visit.click();
  await expect(guest.getByRole('button',{name:'ส่งหัวใจแล้ว'})).toBeDisabled();
  await student.selectOption('demo-2');
  await expect(guest).toHaveCount(0);
  await life.getByLabel('เปิดบ้านให้เพื่อนชม').uncheck();
  await student.selectOption('demo-1');
  await expect(visit).toBeDisabled();
  await expect(guest).toHaveCount(0);
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted Sakura Life garden grows and collects flowers without duplicate rewards or cross-student state',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'});
  await life.getByRole('button',{name:'สวนดอกไม้',exact:true}).click();
  const garden=life.getByRole('region',{name:'สวนซากุระส่วนตัว'});
  const first=garden.getByRole('article',{name:'แปลง 1',exact:true});
  await garden.getByLabel('เลือกเมล็ดพันธุ์').selectOption('lavender');
  await first.getByRole('button',{name:'ปลูกเมล็ด'}).click();
  await expect(first.getByRole('button',{name:'เก็บดอกไม้'})).toBeDisabled();
  for(let i=0;i<3;i++)await first.getByRole('button',{name:'รดน้ำ'}).click();
  await expect(first.getByRole('progressbar')).toHaveAttribute('value','3');
  await expect(first.getByRole('button',{name:'รดน้ำ'})).toBeDisabled();
  await first.getByRole('button',{name:'เก็บดอกไม้'}).click();
  await expect(garden.getByRole('heading',{name:'สมุดสะสมดอกไม้ 1/3'})).toBeVisible();
  await first.getByRole('button',{name:'ปลูกเมล็ด'}).click();
  for(let i=0;i<3;i++)await first.getByRole('button',{name:'รดน้ำ'}).click();
  await first.getByRole('button',{name:'เก็บดอกไม้'}).click();
  await expect(garden.getByRole('heading',{name:'สมุดสะสมดอกไม้ 1/3'})).toBeVisible();
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
  await expect(garden.getByRole('heading',{name:'สมุดสะสมดอกไม้ 0/3'})).toBeVisible();
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-1');
  await expect(garden.getByRole('heading',{name:'สมุดสะสมดอกไม้ 1/3'})).toBeVisible();
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted furniture purchases respect reserved Petals and shared wardrobe balance',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  const nav=page.getByRole('navigation',{name:'เมนู Sakura Studio'});
  await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
  await page.getByRole('button',{name:'สแกนเข้ากระเป๋ากลาง',exact:true}).click();
  await nav.getByRole('button',{name:'แลกคะแนน',exact:true}).click();
  await page.getByRole('button',{name:'ส่งคำขอจำลอง',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),shop=life.getByRole('region',{name:'ร้านเฟอร์นิเจอร์'});
  await shop.getByLabel('คอลเลกชันเฟอร์นิเจอร์').selectOption('Magic');
  const buy=shop.getByRole('button',{name:'ซื้อ เก้าอี้เห็ด',exact:true});
  await expect(buy).toBeDisabled();
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toHaveCount(0);
  await nav.getByRole('button',{name:'แลกคะแนน',exact:true}).click();
  await page.getByLabel('เหตุผลการตรวจสอบ').fill('Synthetic rejection');
  await page.getByRole('button',{name:'ปฏิเสธ นักเรียนจำลอง 1',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  await expect(buy).toBeEnabled();
  await buy.click();
  await expect(buy).toHaveCount(0);
  await expect(shop.getByText('คงเหลือ 2 Petals · สำรอง 0 · ใช้ซื้อได้ 2',{exact:true})).toBeVisible();
  await life.getByRole('button',{name:'ตำแหน่ง 3 · ว่าง',exact:true}).click();
  await life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true}).click();
  await expect(life.getByRole('button',{name:'ตำแหน่ง 3 · เก้าอี้เห็ด',exact:true})).toBeVisible();
  await life.getByRole('button',{name:'คืนบ้านเริ่มต้น',exact:true}).click();
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toBeVisible();
  await nav.getByRole('button',{name:'ร้านชุด',exact:true}).click();
  await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
  await page.getByRole('button',{name:'แลก Sakura Frame',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  await expect(shop.getByText('คงเหลือ 0 Petals · สำรอง 0 · ใช้ซื้อได้ 0',{exact:true})).toBeVisible();
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toHaveCount(0);
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-1');
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toBeVisible();
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted house exteriors respect ownership and privacy without modifying interiors',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  const nav=page.getByRole('navigation',{name:'เมนู Sakura Studio'}),student=page.getByLabel('นักเรียน',{exact:true});
  await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
  await page.getByRole('button',{name:'สแกนเข้ากระเป๋ากลาง',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),houses=life.getByRole('region',{name:'แบบบ้าน',exact:true});
  const preview=houses.locator('.life-house-preview svg');
  await expect(preview).toHaveAttribute('data-house-shape','cottage');
  await houses.getByRole('button',{name:'เลือก บ้านเห็ด',exact:true}).click();
  await expect(preview).toHaveAttribute('data-house-shape','mushroom');
  await life.getByRole('button',{name:'ตำแหน่ง 3 · ว่าง',exact:true}).click();
  await life.getByRole('button',{name:'โคมไฟดาว ฟรี',exact:true}).click();
  await life.getByLabel('สัตว์เลี้ยง').selectOption('rabbit');
  await houses.getByRole('button',{name:'เลือก บ้านต้นไม้',exact:true}).click();
  await expect(preview).toHaveAttribute('data-house-shape','treehouse');
  await expect(life.getByRole('button',{name:'ตำแหน่ง 3 · โคมไฟดาว',exact:true})).toBeVisible();
  await expect(life.getByLabel('สัตว์เลี้ยง')).toHaveValue('rabbit');
  await expect(houses.getByRole('button',{name:'ซื้อ ปราสาทเวทมนตร์',exact:true})).toBeDisabled();
  await nav.getByRole('button',{name:'แลกคะแนน',exact:true}).click();
  await page.getByRole('button',{name:'ส่งคำขอจำลอง',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  const buy=houses.getByRole('button',{name:'ซื้อ บ้านแม่มด',exact:true});
  await expect(buy).toBeDisabled();
  await nav.getByRole('button',{name:'แลกคะแนน',exact:true}).click();
  await page.getByLabel('เหตุผลการตรวจสอบ').fill('Synthetic rejection');
  await page.getByRole('button',{name:'ปฏิเสธ นักเรียนจำลอง 1',exact:true}).click();
  await nav.getByRole('button',{name:'บ้าน',exact:true}).click();
  await buy.click();
  await houses.getByRole('button',{name:'เลือก บ้านแม่มด',exact:true}).click();
  await expect(preview).toHaveAttribute('data-house-shape','witch');
  await expect(life.getByRole('region',{name:'ร้านเฟอร์นิเจอร์'}).getByText('คงเหลือ 0 Petals · สำรอง 0 · ใช้ซื้อได้ 0',{exact:true})).toBeVisible();
  const mode=life.getByRole('navigation',{name:'เมนู Sakura Life'});
  await mode.getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  await student.selectOption('demo-2');
  const card=life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 1',exact:true}).locator('..');
  await expect(card.locator('svg')).toHaveAttribute('data-house-shape','cottage');
  await student.selectOption('demo-1');
  await life.getByLabel('เปิดบ้านให้เพื่อนชม').check();
  await student.selectOption('demo-2');
  await expect(card.locator('svg')).toHaveAttribute('data-house-shape','witch');
  await mode.getByRole('button',{name:'บ้านของฉัน',exact:true}).click();
  await expect(preview).toHaveAttribute('data-house-shape','cottage');
  await student.selectOption('demo-1');
  await life.getByRole('button',{name:'คืนบ้านเริ่มต้น',exact:true}).click();
  await expect(preview).toHaveAttribute('data-house-shape','cottage');
  await expect(houses.getByRole('button',{name:'เลือก บ้านแม่มด',exact:true})).toBeEnabled();
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted village festivals preserve private homes and respect reduced motion',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'});
  await life.getByRole('navigation',{name:'เมนู Sakura Life'}).getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  const festival=life.getByRole('region',{name:'เทศกาลหมู่บ้าน',exact:true});
  const selector=festival.getByLabel('เทศกาลหมู่บ้าน',{exact:true}),motion=festival.getByLabel('เปิดแอนิเมชันเทศกาล');
  const scene=festival.locator('.festival-scene'),particle=scene.locator('.festival-particle').first();
  const animation=()=>particle.evaluate(e=>getComputedStyle(e).animationName);
  await expect(motion).not.toBeChecked();
  await expect.poll(animation).toBe('none');
  const privateHome=festival.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 2',exact:true});
  await expect(privateHome).toBeDisabled();
  for(const id of ['christmas','halloween','magic','sakura']){
   await selector.selectOption(id);
   await expect(scene).toHaveAttribute('data-festival',id);
   await expect(privateHome).toBeDisabled();
   await expect(scene.locator('.village-card')).toHaveCount(3);
   await noOverflow(page);
  }
  await motion.check();
  await expect.poll(animation).toBe('life-festival-drift');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(animation).toBe('none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await motion.uncheck();
  await expect.poll(animation).toBe('none');
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-2');
  await life.getByLabel('เปิดบ้านให้เพื่อนชม').check();
  await page.getByLabel('นักเรียน',{exact:true}).selectOption('demo-1');
  await selector.selectOption('christmas');
  await privateHome.click();
  await expect(life.getByRole('region',{name:'บ้านที่กำลังเยี่ยม'})).toBeVisible();
  await expect(life.getByRole('button',{name:'ส่งหัวใจให้เพื่อน'})).toBeEnabled();
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('teacher village controls preserve opt-in and furniture gifts do not spend Petals',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),student=page.getByLabel('นักเรียน',{exact:true}),mode=life.getByRole('navigation',{name:'เมนู Sakura Life'});
  await mode.getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  const manager=life.getByRole('region',{name:'จัดการหมู่บ้านจำลอง'}),teacher=manager.getByLabel('โหมดครูจำลอง');
  await expect(manager.getByLabel('เทศกาลประจำห้อง')).toHaveCount(0);
  await student.selectOption('demo-2');await life.getByLabel('เปิดบ้านให้เพื่อนชม').check();
  await student.selectOption('demo-1');
  const visit=life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 2',exact:true});
  await expect(visit).toBeEnabled();await visit.click();
  await teacher.check();
  await expect(life.getByRole('region',{name:'บ้านที่กำลังเยี่ยม'})).toHaveCount(0);
  await manager.getByLabel('เทศกาลประจำห้อง').selectOption('christmas');
  await manager.getByLabel('อนุญาตเยี่ยมบ้านและส่งหัวใจ').uncheck();
  await manager.getByLabel('ของขวัญประจำห้อง').selectOption('mushroom-chair');
  await teacher.uncheck();
  await expect(visit).toBeDisabled();
  const festival=life.getByRole('region',{name:'เทศกาลหมู่บ้าน',exact:true});
  await expect(festival.getByLabel('เทศกาลหมู่บ้าน',{exact:true})).toBeDisabled();
  await expect(festival.locator('.festival-scene')).toHaveAttribute('data-festival','christmas');
  await manager.getByRole('button',{name:'รับของขวัญฟรี'}).click();
  await expect(manager.getByRole('button',{name:'มีของขวัญนี้แล้ว'})).toBeDisabled();
  await teacher.check();
  await manager.getByLabel('ของขวัญประจำห้อง').selectOption('');
  await manager.getByLabel('อนุญาตเยี่ยมบ้านและส่งหัวใจ').check();
  await teacher.uncheck();
  await expect(visit).toBeEnabled();
  await expect(life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 3',exact:true})).toBeDisabled();
  await mode.getByRole('button',{name:'บ้านของฉัน',exact:true}).click();
  const shop=life.getByRole('region',{name:'ร้านเฟอร์นิเจอร์'});
  await expect(shop.getByText('คงเหลือ 12 Petals · สำรอง 0 · ใช้ซื้อได้ 12',{exact:true})).toBeVisible();
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toBeVisible();
  await student.selectOption('demo-2');
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toHaveCount(0);
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('hosted life postcard exports Story and Post locally and clears old student previews',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),mode=life.getByRole('navigation',{name:'เมนู Sakura Life'}),student=page.getByLabel('นักเรียน',{exact:true});
  await life.getByRole('region',{name:'แบบบ้าน',exact:true}).getByRole('button',{name:'เลือก บ้านเห็ด',exact:true}).click();
  await life.getByLabel('สัตว์เลี้ยง').selectOption('rabbit');
  await mode.getByRole('button',{name:'สวนดอกไม้',exact:true}).click();
  const garden=life.getByRole('region',{name:'สวนซากุระส่วนตัว'});
  const plot=garden.getByRole('article',{name:'แปลง 1',exact:true});
  await plot.getByRole('button',{name:'ปลูกเมล็ด'}).click();
  await plot.getByRole('button',{name:'รดน้ำ'}).click();
  await mode.getByRole('button',{name:'แชร์ภาพบ้าน',exact:true}).click();
  const share=life.getByRole('region',{name:'แชร์ภาพบ้านและสัตว์เลี้ยง'});
  await share.locator('summary').click();
  await expect(share.locator('.life-share-house svg')).toHaveAttribute('data-house-shape','mushroom');
  await expect(share.locator('.life-share-garden svg')).toHaveCount(3);
  await share.getByRole('button',{name:'สร้างภาพ PNG',exact:true}).click();
  const preview=share.getByRole('img',{name:'ภาพตัวอย่างสำหรับแชร์'});
  await expect(preview).toBeVisible();
  await expect.poll(()=>preview.evaluate(e=>[e.naturalWidth,e.naturalHeight])).toEqual([1080,1920]);
  await expect(share.getByRole('link',{name:'บันทึก PNG'})).toHaveAttribute('download','sakura-life-story.png');
  await share.getByLabel('ขนาดภาพ').selectOption('post');
  await expect(preview).toHaveCount(0);
  await share.getByRole('button',{name:'สร้างภาพ PNG',exact:true}).click();
  await expect(preview).toBeVisible();
  await expect.poll(()=>preview.evaluate(e=>[e.naturalWidth,e.naturalHeight])).toEqual([1080,1080]);
  await expect(share.getByRole('link',{name:'บันทึก PNG'})).toHaveAttribute('download','sakura-life-post.png');
  await student.selectOption('demo-2');
  await expect(preview).toHaveCount(0);
  await expect(share.getByRole('link',{name:'บันทึก PNG'})).toHaveCount(0);
  await share.locator('summary').click();
  await expect(share.locator('.life-share-house svg')).toHaveAttribute('data-house-shape','cottage');
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}

if(allowed){
 test('integrated Sakura Life resets garden, house, gifts and sharing together without touching a server',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByRole('navigation',{name:'เมนู Sakura Studio'}).getByRole('button',{name:'บ้าน',exact:true}).click();
  const life=page.getByRole('region',{name:'Sakura Life'}),mode=life.getByRole('navigation',{name:'เมนู Sakura Life'}),student=page.getByLabel('นักเรียน',{exact:true});
  await life.getByRole('region',{name:'แบบบ้าน',exact:true}).getByRole('button',{name:'เลือก บ้านเห็ด',exact:true}).click();
  await life.getByLabel('สัตว์เลี้ยง').selectOption('rabbit');
  await mode.getByRole('button',{name:'สวนดอกไม้',exact:true}).click();
  const garden=life.getByRole('region',{name:'สวนซากุระส่วนตัว'}),plot=garden.getByRole('article',{name:'แปลง 1',exact:true});
  await plot.getByRole('button',{name:'ปลูกเมล็ด'}).click();await plot.getByRole('button',{name:'รดน้ำ'}).click();
  await mode.getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  await life.getByLabel('เปิดบ้านให้เพื่อนชม').check();
  const manager=life.getByRole('region',{name:'จัดการหมู่บ้านจำลอง'});
  await manager.getByLabel('โหมดครูจำลอง').check();
  await manager.getByLabel('ของขวัญประจำห้อง').selectOption('mushroom-chair');
  await manager.getByLabel('โหมดครูจำลอง').uncheck();
  await manager.getByRole('button',{name:'รับของขวัญฟรี'}).click();
  await student.selectOption('demo-2');
  await expect(life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 1',exact:true})).toBeEnabled();
  await student.selectOption('demo-1');
  await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
  await expect(life.locator('.life-house-preview svg')).toHaveAttribute('data-house-shape','cottage');
  await expect(life.getByLabel('สัตว์เลี้ยง')).toHaveValue('cat');
  await expect(life.getByRole('button',{name:'เก้าอี้เห็ด มีแล้ว',exact:true})).toHaveCount(0);
  await mode.getByRole('button',{name:'สวนดอกไม้',exact:true}).click();
  await expect(plot.getByRole('button',{name:'ปลูกเมล็ด'})).toBeVisible();
  await mode.getByRole('button',{name:'หมู่บ้าน',exact:true}).click();
  await expect(life.getByLabel('เปิดบ้านให้เพื่อนชม')).not.toBeChecked();
  await expect(manager.getByRole('button',{name:'รับของขวัญฟรี'})).toHaveCount(0);
  await student.selectOption('demo-2');
  await expect(life.getByRole('button',{name:'เยี่ยมบ้านเพื่อน 1',exact:true})).toBeDisabled();
  await noOverflow(page);expect(blocked).toEqual([]);
 });
}

 // Ingress restrictions apply only to the explicitly opted-in hosted synthetic demo.
 const isolatedPreview = !['production-mode','local-opt-in-off'].includes(process.env.GF_HOSTED_GATE_SCENARIO);
 if (isolatedPreview) {
  test('synthetic preview rejects non-demo pages, API routes and unsafe methods', async ({request}) => {
   for (const path of ['/','/workspace','/login','/student','/student-admin','/staff/student-scores','/api/student/grades','/api/school-contact','/staging/unknown','/local/sakura-life-rehearsal']) {
    expect((await request.get(path,{maxRedirects:0})).status(),path).toBe(404);
   }
   for (const method of ['POST','PUT','PATCH','DELETE']) {
    expect((await request.fetch('/staging/merit-approval',{method,maxRedirects:0})).status(),method).toBe(404);
    expect((await request.fetch('/api/student/grades',{method,maxRedirects:0})).status(),method).toBe(404);
   }
  });
  if (allowed) test('synthetic demo sends browser connection isolation headers',async({request})=>{
   const response=await request.get('/staging/merit-approval');
   expect(response.status()).toBe(200);
   expect(response.headers()['content-security-policy']).toContain("connect-src 'self'");
   expect(response.headers()['content-security-policy']).toContain("form-action 'none'");
   expect(response.headers()['x-robots-tag']).toContain('noindex');
  });
 }

 if (!isolatedPreview) {
  test('non-preview modes keep the existing API gate rather than preview middleware', async ({request})=>{
   const response=await request.post('/api/student/grades',{data:{studentNumber:'00001'},maxRedirects:0});
   expect(response.status()).toBe(503);
  });
 }

if(allowed){
 test('2.1 launchpad, costume previews and favorite outfits remain synthetic and isolated',async({page})=>{
  const blocked=await forbidNetworkMutation(page);
  await page.goto('/staging/merit-approval');
  await page.getByText('GradeFlow 2.1 · ศูนย์รวมเครื่องมือทดลอง',{exact:true}).click();
  const launch=page.getByRole('navigation',{name:'เครื่องมือ GradeFlow 2.1'});
  await expect(launch.getByRole('link')).toHaveCount(7);
  await expect(launch.getByRole('link',{name:/Academic Studio/})).toHaveAttribute('href','/staging/academic-demo');
  await page.getByText('GradeFlow 2.1 · ศูนย์รวมเครื่องมือทดลอง',{exact:true}).click();
  const nav=page.getByRole('navigation',{name:'เมนู Sakura Studio'});
  const student=page.getByLabel('นักเรียน',{exact:true});
  await nav.getByRole('button',{name:'ร้านชุด',exact:true}).click();
  await page.getByLabel('หมวดร้านค้า',{exact:true}).selectOption('premium');
  const balance=page.locator('.sakura-studio-controls p');
  const initial=await balance.innerText();
  await page.getByRole('button',{name:'ทดลองสวม Magic Academy',exact:true}).click();
  await expect(page.getByText(/ทดลองสวม Magic Academy · ยังไม่แลกแต้ม/)).toBeVisible();
  await expect(balance).toHaveText(initial);
  await page.getByRole('button',{name:'ออกจากการทดลองสวม',exact:true}).click();
  await nav.getByRole('button',{name:'โปรไฟล์',exact:true}).click();
  const favorites=page.getByRole('region',{name:'ชุดโปรด',exact:true});
  const save=favorites.getByRole('button',{name:'บันทึกชุดที่สวมอยู่',exact:true});
  await save.click();await expect(save).toBeDisabled();
  await page.getByLabel('ตัวละครฟรี',{exact:true}).selectOption('rabbit');
  await save.click();
  await favorites.getByRole('button',{name:'ดูตัวอย่างชุดโปรด 1',exact:true}).click();
  await expect(page.getByLabel('ตัวละครฟรี',{exact:true})).toHaveValue('rabbit');
  await favorites.getByRole('button',{name:'กลับชุดปัจจุบัน',exact:true}).click();
  await student.selectOption('demo-2');
  await expect(favorites.getByRole('article')).toHaveCount(0);
  await student.selectOption('demo-1');
  await expect(favorites.getByRole('article')).toHaveCount(2);
  await favorites.getByRole('button',{name:'ลบชุดโปรด 1',exact:true}).click();
  await expect(favorites.getByRole('article')).toHaveCount(1);
  await page.getByRole('button',{name:'เริ่มจำลองจากศูนย์',exact:true}).click();
  await expect(favorites.getByRole('article')).toHaveCount(0);
  await nav.getByRole('button',{name:'รางวัล',exact:true}).click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'ฉลองความพยายาม',exact:true}).click();
  await expect(page.locator('.champions-celebration .avatar-studio-character')).toHaveCSS('animation-name','none');
  await noOverflow(page);
  expect(blocked).toEqual([]);
 });
}
