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
test('hosted simulation never exposes development-only harnesses',async({request})=>{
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
