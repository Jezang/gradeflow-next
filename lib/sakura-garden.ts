import {type WorldState} from './student-world-demo.ts';
export const GARDEN_ITEMS=[
 {id:'garden:house-pink',label:'บ้านซากุระ',slot:'house',price:60},
 {id:'garden:house-magic',label:'บ้านนักเวท',slot:'house',price:80},
 {id:'garden:pond',label:'บ่อน้ำ',slot:'decoration',price:40},
 {id:'garden:bench',label:'ม้านั่ง',slot:'decoration',price:30},
 {id:'garden:lantern',label:'โคมไฟดาว',slot:'decoration',price:45},
 {id:'garden:flowers',label:'แปลงดอกไม้',slot:'decoration',price:25},
] as const;
export type GardenConfig={house:string;decoration:string};
export const DEFAULT_GARDEN:GardenConfig={house:'none',decoration:'none'};
export function gardenStage(xp:number){return !Number.isFinite(xp)||xp<25?0:xp<65?1:2}
export function buyGardenItem(state:WorldState,id:string):WorldState{
 const item=GARDEN_ITEMS.find(x=>x.id===id);
 if(!item||state.owned.includes(id)||state.coin<item.price)return state;
 return {...state,coin:state.coin-item.price,owned:[...state.owned,id]};
}
export function equipGarden(state:WorldState,slot:keyof GardenConfig,id:string):WorldState{
 if(!['house','decoration'].includes(slot))return state;
 if(id!=='none'&&(!state.owned.includes(id)||!GARDEN_ITEMS.some(x=>x.id===id&&x.slot===slot)))return state;
 return {...state,garden:{...state.garden,[slot]:id}};
}
export function passportBadges(state:WorldState){
 return [
 {id:'first-step',label:'ก้าวแรกของการเรียนรู้',earned:state.claimed.length>0},
 {id:'revision',label:'นักพัฒนาตนเอง',earned:state.claimed.includes('revision')},
 {id:'reflection',label:'นักสะท้อนการเรียนรู้',earned:state.claimed.includes('reflection')},
 {id:'bloom',label:'ต้นซากุระผลิบาน',earned:gardenStage(state.xp)===2},
 {id:'collector',label:'นักสะสม',earned:state.owned.length>=3},
 {id:'gardener',label:'นักจัดสวน',earned:GARDEN_ITEMS.some(i=>state.owned.includes(i.id))}
 ];
}
