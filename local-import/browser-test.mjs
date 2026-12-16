import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
assert.equal(execFileSync('ip',['-o','link','show'],{encoding:'utf8'}).trim().split('\n').length,1,'isolated loopback required');
assert.equal(execFileSync('ip',['route','show','default'],{encoding:'utf8'}).trim(),'','no default route');
const {chromium,webkit}=await import(pathToFileURL(process.argv[2]).href);
const {default:ExcelJS}=await import(pathToFileURL(process.argv[3]).href);
const {default:JSZip}=await import(pathToFileURL(process.argv[4]).href);
const engine=process.argv[5];
assert.ok(['chromium','webkit'].includes(engine));
async function excel(rows){
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Synthetic');ws.addRow(['Student ID','Score']);
 for(const row of rows)ws.addRow(row);
 wb.addWorksheet('Ignored').addRow(['not the selected worksheet']);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
const valid=await excel([['SYN-003',12],['00123',0],['SYN-002',20]]);
const numeric=await excel([[123,0],['SYN-002',20],['SYN-003',12]]);
const formula=await excel([['00123',{formula:'1+1',result:2}]]);
const zip=await JSZip.loadAsync(valid),rel='xl/_rels/workbook.xml.rels';
zip.file(rel,(await zip.file(rel).async('string')).replace('</Relationships>','<Relationship Id="evil" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/" TargetMode="External"/></Relationships>'));
const external=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
try{
 for(const width of [1280,390]){
  const context=await browser.newContext({offline:engine==='chromium',viewport:{width,height:800}});
  await context.route(/^https?:\/\//,route=>route.abort());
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
  await page.locator('#roster').fill('ID,No\n00123,1\nSYN-002,2\nSYN-003,3');
  await page.locator('#targetMax').fill('20');
  const loadXlsx=buffer=>page.locator('#file').setInputFiles({name:'synthetic.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await loadXlsx(valid);await page.waitForFunction(()=>!document.querySelector('#preview').disabled);await page.locator('#preview').click();
  assert.match(await page.locator('#status').innerText(),/พร้อม 3/);
  assert.equal(await page.locator('#rows tr').first().locator('td').nth(1).innerText(),'00123');
  await page.locator('#confirm').check();await page.locator('#copy').click();assert.equal(await page.locator('#output').inputValue(),'0\n20\n12');
  await loadXlsx(numeric);await page.waitForFunction(()=>!document.querySelector('#preview').disabled);await page.locator('#preview').click();
  assert.match(await page.locator('#status').innerText(),/invalid-id/);assert.equal(await page.locator('#copy').isDisabled(),true);
  for(const [data,pattern] of [[formula,/formula or merged cell/],[external,/external relationship/],[Buffer.alloc(22),/unsupported ZIP/]]){
   await loadXlsx(data);await page.waitForFunction(()=>document.querySelector('#fileStatus').textContent.includes('อ่านไฟล์ไม่ได้'));
   assert.match(await page.locator('#fileStatus').innerText(),pattern);assert.equal(await page.locator('#preview').isDisabled(),true);assert.equal(await page.locator('#copy').isDisabled(),true);
  }
  console.log('PASS XLSX valid, numeric ID, formula, external, invalid ZIP '+engine+' '+width);
  await page.locator('#reset').click();assert.equal(await page.locator('#roster').inputValue(),'');assert.equal(await page.locator('#preview').isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);await context.close();console.log('PASS offline browser '+engine+' '+width);
 }
}finally{await browser.close()}
