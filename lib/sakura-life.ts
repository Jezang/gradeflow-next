// Synthetic in-memory room and pet rehearsal. No grades, wallet, storage or network.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
export const ROOM_ITEMS=[
 {id:'bed',name:'เตียงซากุระ',collection:'Starter',cost:0},{id:'desk',name:'โต๊ะไม้',collection:'Starter',cost:0},{id:'plant',name:'ต้นซากุระ',collection:'Starter',cost:0},{id:'lamp',name:'โคมไฟดาว',collection:'Starter',cost:0},{id:'rug',name:'พรมเมฆ',collection:'Starter',cost:0},{id:'shelf',name:'ชั้นหนังสือ',collection:'Starter',cost:0},
 {id:'mushroom-chair',name:'เก้าอี้เห็ด',collection:'Magic',cost:3},{id:'magic-crystal',name:'ลูกแก้วเวทมนตร์',collection:'Magic',cost:4},{id:'christmas-tree',name:'ต้นคริสต์มาส',collection:'Christmas',cost:3},{id:'snowman',name:'ตุ๊กตาหิมะ',collection:'Christmas',cost:0},{id:'pumpkin',name:'ฟักทองฮาโลวีน',collection:'Halloween',cost:0},{id:'moon-lamp',name:'โคมไฟจันทร์',collection:'Halloween',cost:4}
] as const;
export const HOUSE_CATALOG=[
 {id:'cottage',name:'บ้านซากุระ',cost:0},{id:'mushroom',name:'บ้านเห็ด',cost:0},{id:'treehouse',name:'บ้านต้นไม้',cost:0},{id:'witch',name:'บ้านแม่มด',cost:5},{id:'castle',name:'ปราสาทเวทมนตร์',cost:8}
] as const;
export type HouseShape=typeof HOUSE_CATALOG[number]['id'];
export const ROOM_THEMES=['sakura','mint','magic'] as const;
export const PETS=['cat','rabbit','bear','panda'] as const;
export type RoomItem=typeof ROOM_ITEMS[number]['id'];
export type RoomTheme=typeof ROOM_THEMES[number];
export type Pet=typeof PETS[number];
export type Care='feed'|'wash'|'play'|'sleep';
export type Home={shape:HouseShape;theme:RoomTheme;slots:(RoomItem|null)[];pet:Pet;full:number;clean:number;happy:number;rest:number};
export type LifeState=Record<string,Home>;
export const newHome=():Home=>({shape:'cottage',theme:'sakura',slots:['bed','desk',null,'plant',null,null],pet:'cat',full:60,clean:60,happy:60,rest:60});
export function newLife():LifeState{return Object.fromEntries(DEMO_IDS.map(id=>[id,newHome()]));}
export type LifeAction={kind:'shape';shape:HouseShape}|{kind:'theme';theme:RoomTheme}|{kind:'place';slot:number;item:RoomItem|null}|{kind:'pet';pet:Pet}|{kind:'care';care:Care}|{kind:'reset'};
export function changeLife(state:LifeState,student:string,action:LifeAction,owned:readonly string[]=[]):LifeState{
 if(!DEMO_IDS.some(x=>x===student)||!Object.hasOwn(state,student))throw Error('Unknown synthetic student');
 const old=state[student];let next:Home={...old,slots:[...old.slots]};
 switch(action.kind){
  case 'shape':if(!HOUSE_CATALOG.some(x=>x.id===action.shape&&(x.cost===0||owned.includes(x.id))))throw Error('House shape not owned');next.shape=action.shape;break;
  case 'theme':if(!ROOM_THEMES.includes(action.theme))throw Error('Unknown theme');next.theme=action.theme;break;
  case 'place':{
   if(!Number.isInteger(action.slot)||action.slot<0||action.slot>=6||(action.item!==null&&!ROOM_ITEMS.some(x=>x.id===action.item&&(x.cost===0||owned.includes(x.id)))))throw Error('Unknown slot or item');
   // A single starter copy: placing it elsewhere moves it rather than duplicating.
   const existing=next.slots.indexOf(action.item);if(action.item!==null&&existing>=0)next.slots[existing]=null;
   next.slots[action.slot]=action.item;break;
  }
  case 'pet':if(!PETS.includes(action.pet))throw Error('Unknown pet');next.pet=action.pet;break;
  case 'care':{
   const map={feed:'full',wash:'clean',play:'happy',sleep:'rest'} as const;
   if(!Object.hasOwn(map,action.care))throw Error('Unknown care');
   const key=map[action.care];next[key]=Math.min(100,next[key]+20);break;
  }
  case 'reset':next=newHome();break;
  default:throw Error('Unknown action');
 }
 return {...state,[student]:next};
}
