import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.argv[2]).href);
const browser=await chromium.launch({headless:true});
try{
 for(const width of [1280,390]){
  const context=await browser.newContext({offline:true,viewport:{width,height:800}});
  const page=await context.newPage();const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/i.test(r.url()))remote.push(r.url())});
  await page.goto(pathToFileURL(process.cwd()+'/dist-local/GradeFlow-Local-Import.html').href);
  await page.locator('#sample').click();await page.locator('#preview').click();
  assert.match(await page.locator('#status').innerText(),/พร้อม 3/);
  assert.equal(await page.locator('#copy').isDisabled(),true);
  await page.locator('#confirm').check();await page.locator('#copy').click();
  assert.equal(await page.locator('#output').inputValue(),'0\n20\n12');
  await page.locator('#targetMax').fill('10');assert.equal(await page.locator('#copy').isDisabled(),true);
  await page.locator('#preview').click();await page.locator('#confirm').check();await page.locator('#copy').click();assert.equal(await page.locator('#output').inputValue(),'0\n10\n6');
  await page.locator('#file').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from('ID,Score\nSYN-001,0\nSYN-002,20\nSYN-003,')});
  await page.waitForFunction(()=>!document.querySelector('#preview').disabled);await page.locator('#preview').click();assert.match(await page.locator('#status').innerText(),/ว่าง\/ไม่พร้อม 1/);assert.equal(await page.locator('#confirm').isDisabled(),true);
  await page.locator('#file').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from('ID,Score\nSYN-001,0\nSYN-001,2')});
  await page.waitForFunction(()=>!document.querySelector('#preview').disabled);await page.locator('#preview').click();assert.match(await page.locator('#status').innerText(),/ผิดพลาด 2/);assert.equal(await page.locator('#copy').isDisabled(),true);
  await page.locator('#reset').click();assert.equal(await page.locator('#roster').inputValue(),'');assert.equal(await page.locator('#preview').isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);await context.close();console.log('PASS offline browser '+width);
 }
}finally{await browser.close()}
