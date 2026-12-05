// CI-only component harness, synthetic scores, no Firebase and no external browser requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm,mkdir,copyFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ExcelJS from 'exceljs';
if(process.env.GITHUB_ACTIONS!=='true')throw Error('CI-only runner');
const chrome=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'].find(existsSync);
if(!chrome)throw Error('Existing Chrome unavailable');
const route='app/qa-score-import-local';
if(existsSync(route))throw Error('Temporary route already exists');
const temp=await mkdtemp(join(tmpdir(),'score-import-ui-'));
const base='http://127.0.0.1:3187',results=[];
let server,browser,ws,serial=0;
const pending=new Map();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label,timeout=45000){
 const end=Date.now()+timeout;
 while(Date.now()<end){try{if(await fn())return}catch{}await sleep(200)}
 throw Error('Timed out: '+label);
}
function send(method,params={}){
 return new Promise((resolve,reject)=>{
  const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},30000);
  pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
 });
}
async function evaluate(expression){
 const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(r.exceptionDetails)throw Error('Browser evaluation failed: '+r.exceptionDetails.text);
 return r.result.value;
}
const contains=t=>evaluate('document.body.innerText.includes('+JSON.stringify(t)+')');
async function click(s){
 assert.equal(await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(s)+');if(!e||e.disabled)return false;e.click();return true})()'),true,'Cannot click '+s);
}
async function button(t){
 assert.equal(await evaluate('(()=>{const e=[...document.querySelectorAll("button")].find(e=>e.textContent.trim()==='+JSON.stringify(t)+');if(!e||e.disabled)return false;e.click();return true})()'),true,'Cannot click '+t);
}
async function select(i,v){
 assert.equal(await evaluate('(()=>{const e=document.querySelectorAll("select")['+i+'];if(!e||e.disabled)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(e,'+JSON.stringify(String(v))+');e.dispatchEvent(new Event("change",{bubbles:true}));return true})()'),true);
}
try{
 await mkdir(route);await copyFile('tests/fixtures/score-import-ui-page.txt',route+'/page.tsx');
 const csv=join(temp,'scores.csv'),xlsx=join(temp,'scores.xlsx');
 await writeFile(csv,'ID,Score\n00001,0\n00002,18.5\n00003,21\n99999,5');
 const workbook=new ExcelJS.Workbook();workbook.addWorksheet('Scores').addRows([['No','Score'],[1,0],[2,18.5],[3,21],[999,5]]);
 await workbook.xlsx.writeFile(xlsx);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port','3187'],{stdio:'inherit',env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}});
 await wait(async()=>{const r=await fetch(base+'/qa-score-import-local');return r.ok},'local fixture',120000);
 const profile=join(temp,'chrome');
 browser=spawn(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--disable-background-networking','--disable-sync','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','about:blank'],{stdio:'ignore'});
 const portFile=join(profile,'DevToolsActivePort');
 await wait(()=>existsSync(portFile),'Chrome startup');
 const port=(await readFile(portFile,'utf8')).split('\n')[0],tab=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page');
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 ws.addEventListener('message',event=>{
  const m=JSON.parse(event.data);
  if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);return}
  if(m.method==='Fetch.requestPaused'){
   const {requestId,request}=m.params;let allowed=false;
   try{allowed=new URL(request.url).origin===base||/^(data:|blob:)/.test(request.url)}catch{}
   send(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
  }
  if(m.method==='Page.javascriptDialogOpening')send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});
 });
 await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 for(const width of [320,390,430,1280]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:base+'/qa-score-import-local'});
  await wait(()=>contains('Local synthetic score import QA'),'fixture loaded');
  await sleep(1200);
  await click('summary');
  const root=await send('DOM.getDocument');
  const input=await send('DOM.querySelector',{nodeId:root.root.nodeId,selector:'input[type=file]'});
  assert.ok(input.nodeId);
  await send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[width===390?xlsx:csv]});
  await wait(()=>evaluate('document.querySelectorAll("select").length===3'),'file parsed');
  if(width===390)await select(0,'roll');
  await select(1,0);await select(2,1);
  await click('input[type=checkbox]');
  await wait(()=>contains('คะแนนใหม่ 1'),'preview rendered');
  assert.ok(await contains('ต่างจากเดิม 1'));
  assert.ok(await contains('จับคู่ไม่ได้/นอกห้อง 1'));
  assert.ok(await contains('ไม่ถูกต้อง'));
  await button('เลือกคะแนนใหม่ทั้งหมด');
  assert.equal(await evaluate('document.querySelectorAll("tbody input:checked").length'),1);
  await click('tbody input[aria-label="เลือก 00002"]');
  assert.equal(await evaluate('document.querySelectorAll("tbody input:checked").length'),2);
  const overflow=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');
  assert.ok(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));
  if(width===320){await click('#toggle-write');await wait(()=>contains('การบันทึกปิดใน Production'),'disabled writer');assert.equal(await evaluate('Boolean([...document.querySelectorAll("button")].find(e=>e.textContent.includes("ยืนยันบันทึกทดสอบ")))'),false);}
  else {await button('ยืนยันบันทึกทดสอบ 2 คน');await wait(()=>evaluate('document.querySelector("#applied").textContent===\'[["00001",0],["00002",18.5]]\''),'synthetic callback payload');assert.ok(await contains('บันทึกคะแนนครบ'));}
  results.push({width,format:width===390?'xlsx':'csv',status:'PASS',scope:'synthetic component only'});
  console.log(JSON.stringify(results.at(-1)));
 }
}finally{
 if(ws)ws.close();if(browser)browser.kill();if(server)server.kill();
 await rm(route,{recursive:true,force:true});await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
}
assert.equal(results.length,4);console.log(JSON.stringify({results},null,2));
