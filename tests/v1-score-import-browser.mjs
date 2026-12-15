import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {chromium,webkit} from 'playwright';
const engine=process.argv[2];
assert.ok(['chromium','webkit'].includes(engine));
assert.equal(process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE,'emulator');
assert.equal(process.env.STUDENT_PORTAL_SERVER_ENABLED,'false');
const route='app/qa-v1-import-local',origin='http://127.0.0.1:3100';
const csv=text=>({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
const xlsx=buffer=>({name:'synthetic.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(buffer)});
async function excel(rows){
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Synthetic');ws.addRow(['Student ID','Score']);
 for(const row of rows)ws.addRow(row);
 wb.addWorksheet('Ignored').addRow(['not the selected worksheet']);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
async function alter(buffer,fn){
 const zip=await JSZip.loadAsync(buffer);await fn(zip);
 return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
const valid=await excel([['00123',0],['SYN-002',20],['SYN-003',null]]);
const formula=await excel([['00123',{formula:'1+1',result:2}]]);
const numericId=await excel([[123,0]]);
const external=await alter(valid,async z=>{const path='xl/_rels/workbook.xml.rels';const s=await z.file(path).async('string');assert.ok(s.includes('</Relationships>'));z.file(path,s.replace('</Relationships>','<Relationship Id="evil" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/" TargetMode="External"/></Relationships>'));});
const dtd=await alter(valid,async z=>{const path='xl/workbook.xml';const s=await z.file(path).async('string');assert.match(s,/<workbook\b/);z.file(path,s.replace(/<workbook\b/,'<!DOCTYPE workbook [<!ENTITY external SYSTEM "https://example.invalid/">]><workbook'));});
const bomb=await alter(valid,async z=>z.file('xl/excess.xml','a'.repeat(5*1024*1024)));
const harness=await readFile('tests/fixtures/v1-score-import-preview-harness.txt','utf8');
await mkdir(route);
let server,browser;
try{
 await writeFile(route+'/page.tsx',harness,{flag:'wx'});
 server=spawn('npm',['run','dev','--','--hostname','127.0.0.1','--port','3100'],{stdio:'inherit',detached:true,env:{...process.env,VERCEL:'0',NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'emulator'}});
 let ready=false;
 for(let i=0;i<90;i++){try{const response=await fetch(origin+'/qa-v1-import-local',{signal:AbortSignal.timeout(20000)});if(response.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,1000));}
 assert.ok(ready,'Next local server not ready');
 const disabled=await fetch(origin+'/api/score-import',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(disabled.status,503);console.log('PASS default disabled API '+engine);
 browser=await (engine==='webkit'?webkit:chromium).launch({headless:true});
 for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  const ctx=await browser.newContext({viewport});
  const blocked=[];
  await ctx.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url==='about:blank'||url.startsWith('data:')||url.startsWith('blob:'))return route.continue();blocked.push(url);return route.abort();});
  try{
   const page=await ctx.newPage();
   await page.goto(origin+'/qa-v1-import-local');
   const summary=page.getByText('นำเข้าคะแนน CSV / XLSX · ตรวจตัวอย่างเท่านั้น (V1.1)',{exact:true});
   await summary.click();
   const input=page.locator('input[type=file]'),table=page.getByRole('region',{name:'ตัวอย่างนำเข้าคะแนน'});
   const proposed=(n,e)=>page.getByText('รายการที่เสนอ '+n+' · ข้อผิดพลาด '+e+' · ยังไม่เขียนฐานข้อมูล',{exact:true}).waitFor();
   const check=page.getByRole('checkbox',{name:'แสดงตัวอย่างการเปลี่ยนคะแนนเดิม (ไม่บันทึก)'});
   const load=async file=>{await input.setInputFiles(file);};
   await load(csv('Student ID,Score\n00123,0\nSYN-002,20\nSYN-003,'));
   await proposed(0,1);await check.check();await proposed(2,0);
   assert.deepEqual(await table.getByRole('row').nth(1).getByRole('cell').allTextContents(),['2','00123','—','0','เพิ่ม (ตัวอย่าง)']);
   assert.equal(await table.getByRole('row').nth(3).getByRole('cell').nth(3).textContent(),'—');
   await page.getByLabel('คะแนนเต็มในไฟล์').fill('40');
   await proposed(2,0);assert.equal(await table.getByRole('row').nth(2).getByRole('cell').nth(3).textContent(),'10');
   console.log('PASS CSV mapping, explicit update, zero/blank, scale '+engine+' '+viewport.width);
   await page.getByLabel('คะแนนเต็มในไฟล์').fill('20');
   await load(xlsx(valid));await proposed(0,1);await check.check();await proposed(2,0);
   assert.equal(await table.getByRole('row').nth(1).getByRole('cell').nth(1).textContent(),'00123');
   assert.equal(await table.getByRole('row').nth(2).getByRole('cell').nth(3).textContent(),'20');
   console.log('PASS ExcelJS XLSX fixture and leading zeros '+engine+' '+viewport.width);
   await load(xlsx(numericId));await proposed(0,1);
   assert.ok((await table.innerText()).includes('รหัสไม่ถูกต้อง'));
   console.log('PASS numeric ID rejected '+engine+' '+viewport.width);
   for(const [label,data,pattern] of [['formula',formula,/formula or merged cell/],['external',external,/external relationship/],['DTD',dtd,/unsafe XML/],['expanded size',bomb,/unsupported or excessive ZIP entry|expanded size/],['invalid ZIP',Buffer.alloc(22),/unsupported ZIP/]]){
    await load(xlsx(data));await page.getByRole('alert').filter({hasText:pattern}).waitFor();
    assert.equal(await table.count(),0);
    console.log('PASS rejected '+label+' '+engine+' '+viewport.width);
   }
   await load(csv('Student ID,Score\n00123,5\n00123,6\nSYN-withdrawn,1'));
   await proposed(0,3);
   await page.getByRole('button',{name:'Toggle readiness'}).click();await table.waitFor({state:'detached'});
   assert.equal(await input.isDisabled(),true);
   await page.getByRole('button',{name:'Switch synthetic work'}).click();await summary.click();
   assert.equal(await table.count(),0);
   assert.equal(await page.getByRole('button',{name:/ยืนยันนำเข้า|บันทึกคะแนน/}).count(),0);
   console.log('PASS invalid rows block all, scope reset, no save action '+engine+' '+viewport.width);
   assert.deepEqual(blocked,[],'Unexpected browser network request');
  }finally{await ctx.close();}
 }
}finally{await browser?.close();if(server?.pid)try{process.kill(-server.pid,'SIGTERM')}catch{}await rm(route,{recursive:true,force:true});}
