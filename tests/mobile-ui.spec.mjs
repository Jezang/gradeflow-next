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
 await expect(page.getByRole('heading',{name:'กรอกคะแนน · สอบกลางภาค'})).toBeVisible();
 const input=page.getByRole('textbox',{name:'คะแนนใหม่ 00001'});
 await input.fill('0');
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
 await page.getByRole('button',{name:'สอบออนไลน์ทดลอง'}).click();
 await page.getByRole('button',{name:'เริ่มข้อสอบทดลอง 3 นาที'}).click();
 await page.getByText('She goes to school.',{exact:true}).click();
 await expect(page.getByText(/ตอบแล้ว 1\/3/)).toBeVisible();
 await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));});
 await expect(page.getByText(/หน้าสอบไม่แสดง 1 ครั้ง/)).toBeVisible();
 await expect(page.getByText(/ตอบแล้ว 1\/3/)).toBeVisible();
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
