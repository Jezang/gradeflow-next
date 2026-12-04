import {SHOP_ITEMS,DEMO_MISSIONS,newWorld,type WorldState} from './student-world-demo.ts';
import {GARDEN_ITEMS} from './sakura-garden.ts';
import {DAILY_MISSIONS,DEMO_DAYS} from './sakura-quests.ts';
export const MANAGER_MISSIONS=[...DEMO_MISSIONS.map(m=>({...m,id:'once:'+m.id,daily:false})),...DAILY_MISSIONS.map(m=>({...m,id:'daily:'+m.id,daily:true}))];
export const MANAGER_ITEMS=[...SHOP_ITEMS.map(i=>({id:i.id,label:i.field+' · '+i.value,price:i.price})),...GARDEN_ITEMS.map(i=>({id:i.id,label:i.label,price:i.price}))];
export type MissionSetting={id:string;enabled:boolean;coin:number;xp:number};
export type ItemSetting={id:string;enabled:boolean;price:number};
export type WorldPolicy={missions:MissionSetting[];items:ItemSetting[];dailyCoinCap:number;dailyXpCap:number};
export function defaultWorldPolicy():WorldPolicy{return {missions:MANAGER_MISSIONS.map(m=>({id:m.id,enabled:true,coin:m.coin,xp:m.xp})),items:MANAGER_ITEMS.map(i=>({id:i.id,enabled:true,price:i.price})),dailyCoinCap:100,dailyXpCap:100}}
const integer=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
function exactIds(rows:readonly {id:string}[],expected:readonly {id:string}[]){return rows.length===expected.length&&new Set(rows.map(r=>r.id)).size===rows.length&&rows.every(r=>expected.some(e=>e.id===r.id))}
export function validateWorldPolicy(p:WorldPolicy){
 return !!p&&Array.isArray(p.missions)&&Array.isArray(p.items)&&exactIds(p.missions,MANAGER_MISSIONS)&&exactIds(p.items,MANAGER_ITEMS)&&integer(p.dailyCoinCap,0,500)&&integer(p.dailyXpCap,0,500)&&p.missions.every(m=>typeof m.enabled==='boolean'&&integer(m.coin,0,200)&&integer(m.xp,0,200))&&p.items.every(i=>typeof i.enabled==='boolean'&&integer(i.price,1,1000));
}
export type ManagerClaim={key:string;day:string;coin:number;xp:number};
export type ManagerSandbox={world:WorldState;claims:ManagerClaim[]};
export function newManagerSandbox():ManagerSandbox{return {world:newWorld(),claims:[]}}
export function testMission(p:WorldPolicy,s:ManagerSandbox,id:string,day:string):ManagerSandbox{
 if(!validateWorldPolicy(p)||!DEMO_DAYS.some(d=>d===day))return s;
 const mission=MANAGER_MISSIONS.find(m=>m.id===id),rule=p.missions.find(m=>m.id===id);
 if(!mission||!rule?.enabled)return s;
 const key=mission.daily?id+':'+day:id;
 if(s.claims.some(c=>c.key===key))return s;
 const today=s.claims.filter(c=>c.day===day);
 const coin=Math.max(0,Math.min(rule.coin,p.dailyCoinCap-today.reduce((sum,c)=>sum+c.coin,0)));
 const xp=Math.max(0,Math.min(rule.xp,p.dailyXpCap-today.reduce((sum,c)=>sum+c.xp,0)));
 if(coin===0&&xp===0)return s;
 return {world:{...s.world,coin:s.world.coin+coin,xp:s.world.xp+xp},claims:[...s.claims,{key,day,coin,xp}]};
}
export function testPurchase(p:WorldPolicy,s:ManagerSandbox,id:string):ManagerSandbox{
 if(!validateWorldPolicy(p))return s;
 const item=p.items.find(i=>i.id===id);
 if(!item?.enabled||s.world.owned.includes(id)||s.world.coin<item.price)return s;
 return {...s,world:{...s.world,coin:s.world.coin-item.price,owned:[...s.world.owned,id]}};
}
