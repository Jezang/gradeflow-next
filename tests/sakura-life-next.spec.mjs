import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {openWalletEmulator,authorizedLifeRehearsalOperation} from './.sakura-emulator-service.mjs';
const base='http://127.0.0.1:3000',path='/local/sakura-life-rehearsal';
test('Next local UI is inert without a bound test operation',async({page})=>{
 await page.goto(path);await expect(page.getByRole('button',{name:'โหลดข้อมูลใหม่'})).toBeDisabled();
 await expect(page.getByTestId('status')).toHaveText('ยังไม่ได้เชื่อมชุดทดสอบ');
 await expect(page.getByTestId('champion-stage')).toHaveCount(0);
 await expect(page.getByTestId('festival-banner')).toHaveCount(0);
 await expect(page.getByTestId('share-studio')).toHaveCount(0);
});
test('Next local UI persists student data and restricts teacher role',async({page,browser},testInfo)=>{
 const conn=openWalletEmulator('demo-gf-wallet-'+randomUUID().slice(0,8)),db=conn.db,course='teachingAssignments/demo-wallet-course';
 let context,operationCount=0;
 try{
  const batch=db.batch();
  for(const [path,data] of [['portalConfig/student',{enabled:false}],['sakuraLifeConfig/rehearsal',{enabled:true,mode:'emulator-only',realScoreWrites:false,sgsEnabled:false}],[course,{teacherUid:'teacher-fixture',active:true}],['profiles/teacher-fixture',{role:'teacher',active:true}],[course+'/roster/demo-1',{studentId:'demo-1',active:true}],['students/demo-1',{active:true}],['studentPortalBindings/student-fixture',{uid:'student-fixture',studentId:'demo-1',active:true,credentialVersion:'v1',minAuthTime:0}],['studentPortalOwners/demo-1',{uid:'student-fixture',studentId:'demo-1'}]])batch.set(db.doc(path),data);
  await batch.commit();
  const verifier={async verifyIdToken(token,revoked){expect(revoked).toBe(true);if(token==='teacher-fixture')return {uid:token,email_verified:true};if(token!=='student-fixture')throw Error('Invalid fixture');return {uid:token,firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'v1',auth_time:100}}};
  const bind=async(p,token)=>{
   await p.context().route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
   await p.exposeBinding('__sakuraRehearsalOperation',({frame},action)=>{if(frame!==p.mainFrame()||new URL(frame.url()).origin!==base||new URL(frame.url()).pathname!==path)throw Error('Invalid frame');operationCount++;return authorizedLifeRehearsalOperation(db,verifier,token,'demo-1',action)});
  };
  const load=async p=>{await p.getByRole('button',{name:'โหลดข้อมูลใหม่'}).click();await expect(p.getByTestId('status')).toHaveText('สำเร็จ')};
  await bind(page,'student-fixture');await page.setViewportSize({width:320,height:700});await page.goto(path);await load(page);
  await expect(page.getByTestId('home')).toHaveText('บ้านซากุระ · ธีมซากุระ · แมว');await expect(page.getByTestId('profile')).toHaveText('แมว');
  await expect(page.getByTestId('festival-banner')).toHaveAttribute('data-festival','none');
  await expect(page.getByTestId('festival-visits')).toHaveText('เปิดให้เยี่ยมบ้าน');
  await expect(page.getByRole('button',{name:'เยี่ยมบ้านเพื่อนจำลอง'})).toBeEnabled();
  const house=page.getByTestId('house-preview');
  // Visual regression: clothing must overlay, not sit below the animal.
  for(const testId of ['pet-avatar','wardrobe-avatar']){
   const avatar=page.getByTestId(testId);
   await expect(avatar.getByRole('img',{name:'ตัวอย่างตัวละคร แมว',exact:true})).toBeVisible();
   await expect(avatar.locator('.avatar-studio-layer')).toHaveCSS('position','absolute');
   const aligned=await avatar.evaluate(el=>{
    const base=el.querySelector('.sakura-animal'),layer=el.querySelector('.avatar-studio-layer');
    if(!base||!layer)return false;
    const a=base.getBoundingClientRect(),b=layer.getBoundingClientRect();
    return a.width>0&&a.height>0&&Math.abs(a.x-b.x)<=1&&Math.abs(a.y-b.y)<=1&&Math.abs(a.width-b.width)<=1&&Math.abs(a.height-b.height)<=1;
   });
   expect(aligned).toBe(true);
  }
  const gardenArt=page.getByTestId('garden-art').first();
  await expect(gardenArt).toHaveAttribute('data-growth','-1');
  await expect(gardenArt).toHaveAttribute('aria-hidden','true');
  await expect(house).toHaveAttribute('data-shape','cottage');
  await expect(house).toContainText('บ้านซากุระ');
  await page.getByRole('combobox',{name:'แบบบ้าน',exact:true}).selectOption('mushroom');
  await expect(house).toHaveAttribute('data-shape','mushroom');
  await expect(house).toContainText('บ้านเห็ด');
  await page.getByRole('combobox',{name:'ธีมบ้าน',exact:true}).selectOption('mint');
  await expect(house).toHaveAttribute('data-theme','mint');
  await page.getByRole('combobox',{name:'แบบบ้าน',exact:true}).selectOption('cottage');
  await page.getByRole('combobox',{name:'ธีมบ้าน',exact:true}).selectOption('sakura');
  await expect(page.getByTestId('home')).toHaveText('บ้านซากุระ · ธีมซากุระ · แมว');
  // Check compact garden layout and touch targets at two narrow phone widths.
  for(const width of [320,390]){
   await page.setViewportSize({width,height:700});
   const layout=await page.evaluate(()=>{
    const plot=document.querySelector('.sr-plot');
    const controls=[...document.querySelectorAll('.sr-card button:not(:disabled),.sr-card select:not(:disabled)')];
    const sharing=document.querySelector('.sr-card label:has(input[type=checkbox])');
    return {columns:plot?getComputedStyle(plot).gridTemplateColumns.split(/\s+/).length:0,
     noOverflow:document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,
     touchTargets:controls.length>0&&controls.every(e=>e.getBoundingClientRect().height>=44&&parseFloat(getComputedStyle(e).fontSize)>=16),
     sharingTarget:!!sharing&&sharing.getBoundingClientRect().height>=44};
   });
   expect(layout).toEqual({columns:2,noOverflow:true,touchTargets:true,sharingTarget:true});
  }
  await page.setViewportSize({width:320,height:700});
  const pet=page.getByTestId('pet-avatar').locator('svg').first();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(pet).toHaveCSS('animation-name','sr-pet-feedback');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(pet).toHaveCSS('animation-name','none');
  await expect(page.getByRole('combobox',{name:'สัตว์เลี้ยง',exact:true})).toBeEnabled();
  await page.getByRole('combobox',{name:'สัตว์เลี้ยง',exact:true}).selectOption('rabbit');await expect(page.getByTestId('home')).toHaveText('บ้านซากุระ · ธีมซากุระ · กระต่าย');
  await page.getByRole('combobox',{name:'ตัวละคร',exact:true}).selectOption('bear');await expect(page.getByTestId('profile')).toHaveText('หมี');
  await expect(page.getByTestId('pet-avatar').getByRole('img',{name:'ตัวอย่างตัวละคร กระต่าย',exact:true})).toBeVisible();
  await expect(page.getByTestId('wardrobe-avatar').getByRole('img',{name:'ตัวอย่างตัวละคร หมี',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'ปลูกซากุระ',exact:true}).first().click();await expect(page.getByTestId('plot-0')).toHaveText('ซากุระ');await expect(page.getByTestId('plot-0')).toHaveAttribute('data-growth','0');
  await expect(gardenArt).toHaveAttribute('data-growth','0');
  await expect(page.getByRole('progressbar',{name:'การเติบโตแปลง 1',exact:true})).toHaveAttribute('value','0');
  await page.getByRole('button',{name:'Matcha Starter',exact:true}).click();await expect(page.getByTestId('outfit')).toHaveText('ชุด: มิ้นต์');
  await expect(page.getByRole('button',{name:'Magic Academy',exact:true})).toHaveCount(0);
  await page.getByRole('combobox',{name:'หมวดชุด',exact:true}).selectOption('free');
  await page.getByRole('combobox',{name:'ลองชุดโดยไม่บันทึก',exact:true}).selectOption('starter-lavender');
  await expect(page.getByTestId('wardrobe-avatar')).toHaveAttribute('data-preview','starter-lavender');
  await expect(page.getByTestId('wardrobe-preview-note')).toContainText('ยังไม่ได้บันทึก');
  await expect(page.getByTestId('outfit')).toHaveText('ชุด: มิ้นต์');
  await page.getByRole('combobox',{name:'หมวดชุด',exact:true}).selectOption('magic');
  await expect(page.getByTestId('wardrobe-avatar')).toHaveAttribute('data-preview','');
  await expect(page.getByTestId('wardrobe-locked')).toContainText('Magic Academy');
  await expect(page.getByRole('button',{name:'Magic Academy',exact:true})).toHaveCount(0);
  await expect(page.getByRole('combobox',{name:'ลองชุดโดยไม่บันทึก',exact:true}).locator('option[value="magic-academy"]')).toHaveCount(0);
  await page.getByRole('combobox',{name:'หมวดชุด',exact:true}).selectOption('all');
  const beforeCelebration=operationCount,medal=page.getByTestId('champion-medal');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.getByRole('button',{name:'ชมแอนิเมชันตัวอย่าง',exact:true}).click();
  await expect(medal).toHaveCSS('animation-name','sr-champion-pop');
  await expect(page.getByTestId('champion-preview-status')).toContainText('ไม่มีการบันทึกรางวัล');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'เล่นแอนิเมชันอีกครั้ง',exact:true}).click();
  await expect(medal).toHaveCSS('animation-name','none');
  expect(operationCount).toBe(beforeCelebration);
  const beforeShare=operationCount,card=page.getByTestId('share-card');
  await expect(card).toHaveAttribute('width','360');
  await expect(card).toHaveAttribute('height','640');
  await page.getByRole('combobox',{name:'ประเภทการ์ด'}).selectOption('house');
  await expect(card).toHaveAttribute('data-kind','house');
  await page.getByRole('combobox',{name:'ขนาดการ์ด'}).selectOption('square');
  await expect(card).toHaveAttribute('height','360');
  await page.getByRole('combobox',{name:'ประเภทการ์ด'}).selectOption('champions');
  await expect(card).toHaveAttribute('data-kind','champions');
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'บันทึกรูป PNG',exact:true}).click();
  const download=await downloadPromise;
  expect(download.suggestedFilename()).toBe('sakura-champions-square.png');
  const bytes=await (await import('node:fs/promises')).readFile(await download.path());
  expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(bytes.readUInt32BE(16)).toBe(1080);expect(bytes.readUInt32BE(20)).toBe(1080);
  await expect(card).toHaveAttribute('width','360');
  await expect(card).toHaveAttribute('height','360');
  await page.getByRole('combobox',{name:'ขนาดการ์ด'}).selectOption('story');
  await expect(card).toHaveAttribute('height','640');
  const storyDownloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'บันทึกรูป PNG',exact:true}).click();
  const storyDownload=await storyDownloadPromise;
  const storyBytes=await (await import('node:fs/promises')).readFile(await storyDownload.path());
  expect(storyBytes.readUInt32BE(16)).toBe(1080);expect(storyBytes.readUInt32BE(20)).toBe(1920);
  await expect(card).toHaveAttribute('height','640');
  const nav=page.getByRole('navigation',{name:'เมนู Sakura Life'});
  await expect(nav.getByRole('link')).toHaveCount(6);
  await nav.getByRole('link',{name:'สวนดอกไม้',exact:true}).focus();
  await expect(nav.getByRole('link',{name:'สวนดอกไม้',exact:true})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#sr-garden$/);
  await expect(page.locator('#sr-garden')).toBeInViewport();
  await page.getByRole('link',{name:'กลับด้านบน',exact:true}).click();
  await expect(page).toHaveURL(/#sr-top$/);
  expect(await nav.getByRole('link').evaluateAll(links=>links.every(link=>link.getBoundingClientRect().height>=44))).toBe(true);
  expect(operationCount).toBe(beforeShare);

  await expect(page.getByTestId('outfit')).toHaveText('ชุด: มิ้นต์');
  await page.getByRole('button',{name:'ให้อาหาร',exact:true}).click();await expect(page.getByRole('progressbar',{name:'อิ่ม'})).toHaveAttribute('value','80');
  await expect(pet).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(pet).toHaveCSS('animation-name','sr-pet-feedback');
  const slots=page.getByRole('group',{name:'ตำแหน่งเฟอร์นิเจอร์',exact:true});
  await slots.getByRole('button',{name:'3 · ว่าง',exact:true}).click();
  await page.getByRole('combobox',{name:'เฟอร์นิเจอร์',exact:true}).selectOption('lamp');await expect(page.getByRole('button',{name:'3 · โคมไฟดาว',exact:true})).toBeVisible();
  await page.reload();await load(page);await expect(page.getByTestId('home')).toHaveText('บ้านซากุระ · ธีมซากุระ · กระต่าย');await expect(page.getByTestId('profile')).toHaveText('หมี');await expect(page.getByTestId('plot-0')).toHaveText('ซากุระ');await expect(page.getByTestId('plot-0')).toHaveAttribute('data-growth','0');
  await expect(page.getByTestId('outfit')).toHaveText('ชุด: มิ้นต์');await expect(page.getByRole('progressbar',{name:'อิ่ม'})).toHaveAttribute('value','80');await expect(page.getByRole('button',{name:'3 · โคมไฟดาว',exact:true})).toBeVisible();
  for(let i=0;i<3;i++){
   await page.getByRole('button',{name:'รดน้ำ',exact:true}).click();
   await expect(page.getByTestId('plot-0')).toHaveText('ซากุระ');await expect(page.getByTestId('plot-0')).toHaveAttribute('data-growth',String(i+1));
   await expect(gardenArt).toHaveAttribute('data-growth',String(i+1));
   await expect(page.getByRole('progressbar',{name:'การเติบโตแปลง 1',exact:true})).toHaveAttribute('value',String(i+1));
  }
  await expect(page.getByTestId('growth-0')).toContainText('พร้อมเก็บดอกไม้');
  await page.locator('#sr-garden').screenshot({path:testInfo.outputPath('visual-garden-bloom.png'),animations:'disabled'});
  await page.getByRole('button',{name:'เก็บดอกไม้',exact:true}).click();await expect(page.getByTestId('collection')).toHaveText('ซากุระ');
  await expect(page.getByTestId('growth-0')).toHaveCount(0);
  await expect(gardenArt).toHaveAttribute('data-growth','-1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  await page.goto(path+'?view=teacher');await page.getByRole('button',{name:'โหลดข้อมูลใหม่'}).click();await expect(page.getByTestId('status')).toHaveText('ไม่สำเร็จ กรุณาโหลดข้อมูลใหม่');await expect(page.getByRole('button',{name:'บันทึกนโยบาย'})).toBeDisabled();
  context=await browser.newContext({viewport:{width:320,height:700},serviceWorkers:'block'});const teacher=await context.newPage();await bind(teacher,'teacher-fixture');
  await teacher.goto(base+path+'?view=teacher');await load(teacher);
  await expect(teacher.getByTestId('champion-stage')).toHaveCount(0);
  await expect(teacher.getByTestId('share-studio')).toHaveCount(0);
 await expect(teacher.getByTestId('policy')).toHaveText('นโยบายฉบับที่ 0');await expect(teacher.getByTestId('policy')).toHaveAttribute('data-festival','none');await expect(teacher.getByTestId('policy')).toHaveAttribute('data-visits','true');
  await teacher.getByRole('combobox',{name:'เทศกาล',exact:true}).selectOption('magic');await teacher.getByLabel('อนุญาตเยี่ยมบ้าน').uncheck();await teacher.getByRole('button',{name:'บันทึกนโยบาย'}).click();await expect(teacher.getByTestId('policy')).toHaveText('นโยบายฉบับที่ 1');await expect(teacher.getByTestId('policy')).toHaveAttribute('data-festival','magic');await expect(teacher.getByTestId('policy')).toHaveAttribute('data-visits','false');
  await expect(teacher.getByTestId('festival-banner')).toHaveAttribute('data-festival','magic');
  await expect(teacher.getByTestId('festival-visits')).toHaveText('ปิดการเยี่ยมบ้าน');
  await page.goto(base+path);await load(page);
  await expect(page.getByTestId('festival-banner')).toHaveAttribute('data-festival','magic');
  await expect(page.getByTestId('festival-banner')).toContainText('เทศกาลเวทมนตร์');
  await expect(page.getByRole('button',{name:'เยี่ยมบ้านเพื่อนจำลอง'})).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  expect((await db.doc('portalConfig/student').get()).get('enabled')).toBe(false);expect((await db.doc('sakuraWalletRehearsal/demo-1').get()).exists).toBe(false);
  expect(await teacher.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  // Capture only the authenticated synthetic fixture views after functional assertions.
  // No traces, credentials, storage snapshots or live student data are exported.
  const beforeVisual=operationCount;
  for(const [view,actorPage] of [['student',page],['teacher',teacher]]){
   await actorPage.emulateMedia({reducedMotion:'reduce'});
   await actorPage.evaluate(()=>document.fonts.ready.then(()=>undefined));
   for(const width of [320,390,430,1280]){
    await actorPage.setViewportSize({width,height:width===1280?900:844});
    await actorPage.evaluate(()=>window.scrollTo(0,0));
    expect(await actorPage.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
    const columns=await actorPage.locator('.sr-main').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(/\s+/).length);
    expect(columns).toBe(view==='student'&&width===1280?2:1);
    await expect(actorPage.locator('.sr-main')).toHaveAttribute('data-view',view);
    if(view==='student')await expect(actorPage.locator('#sr-home .sr-home-overview')).toHaveCSS('display','grid');
    await actorPage.screenshot({path:testInfo.outputPath('visual-'+view+'-'+width+'.png'),fullPage:true,animations:'disabled'});
   }
  }
  expect(operationCount).toBe(beforeVisual);
 }finally{await context?.close();await conn.close()}
});
