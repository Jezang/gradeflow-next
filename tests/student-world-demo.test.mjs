import test from 'node:test';import assert from 'node:assert/strict';
import {newWorld,SHOP_ITEMS,claimDemoMission,buyDemoItem,equipDemo,worldLevel,canEquip} from '../lib/student-world-demo.ts';
test('demo mission rewards only once',()=>{const s=claimDemoMission(newWorld(),'practice');assert.equal(s.coin,140);assert.equal(s.xp,25);assert.equal(claimDemoMission(s,'practice'),s);assert.equal(claimDemoMission(s,'unknown'),s);assert.equal(worldLevel(100),2)});
test('purchase checks balance and ownership, equips only owned or default',()=>{const s=newWorld(),id='hat:wizard';assert.equal(canEquip(s,'hat','wizard'),false);assert.equal(equipDemo(s,'hat','wizard'),s);const b=buyDemoItem(s,id);assert.equal(b.coin,20);assert.equal(buyDemoItem(b,id),b);assert.equal(buyDemoItem(b,'accessory:wand'),b);assert.equal(equipDemo(b,'hat','wizard').avatar.hat,'wizard');assert.equal(equipDemo(s,'hat','wizard',true).avatar.hat,'wizard')});
test('catalog has unique explicit item IDs and positive fixed prices',()=>{assert.equal(new Set(SHOP_ITEMS.map(i=>i.id)).size,SHOP_ITEMS.length);assert.ok(SHOP_ITEMS.every(i=>Number.isSafeInteger(i.price)&&i.price>0));const s=newWorld();assert.equal(buyDemoItem(s,'coin:grade'),s)});

test('new outfit skins use shared catalog and require ownership in the student world',()=>{
 for(const value of ['uniform','hoodie','royal']){
  const id='outfit:'+value,s=newWorld(),item=SHOP_ITEMS.find(i=>i.id===id);
  assert.ok(item);assert.equal(canEquip(s,'outfit',value),false);
  assert.equal(equipDemo(s,'outfit',value),s);
  const bought=buyDemoItem(s,id);assert.equal(bought.coin,s.coin-item.price);
  assert.equal(equipDemo(bought,'outfit',value).avatar.outfit,value);
  assert.equal(equipDemo(s,'outfit',value,true).avatar.outfit,value);
 }
});
