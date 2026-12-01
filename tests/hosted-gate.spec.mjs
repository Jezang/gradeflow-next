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
