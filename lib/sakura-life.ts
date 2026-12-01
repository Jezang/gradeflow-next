// Synthetic in-memory room and pet rehearsal. No grades, wallet, storage or network.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
export const ROOM_ITEMS=[{id:'bed',name:'เตียงซากุระ'},{id:'desk',name:'โต๊ะไม้'},{id:'plant',name:'ต้นซากุระ'},{id:'lamp',name:'โคมไฟดาว'},{id:'rug',name:'พรมเมฆ'},{id:'shelf',name:'ชั้นหนังสือ'}] as const;
export const ROOM_THEMES=['sakura','mint','magic'] as const;
export const PETS=['cat','rabbit','bear','panda'] as const;
export type RoomItem=typeof ROOM_ITEMS[number]['id'];
export type RoomTheme=typeof ROOM_THEMES[number];
export type Pet=typeof PETS[number];
export type Care='feed'|'wash'|'play'|'sleep';
export type Home={theme:RoomTheme;slots:(RoomItem|null)[];pet:Pet;full:number;clean:number;happy:number;rest:number};
export type LifeState=Record<string,Home>;
export const newHome=():Home=>({theme:'sakura',slots:['bed','desk',null,'plant',null,null],pet:'cat',full:60,clean:60,happy:60,rest:60});
export function newLife():LifeState{return Object.fromEntries(DEMO_IDS.map(id=>[id,newHome()]));}
type Action={kind:'theme';theme:RoomTheme}|{kind:'place';slot:number;item:RoomItem|null}|{kind:'pet';pet:Pet}|{kind:'care';care:Care}|{kind:'reset'};
export function changeLife(state:LifeState,student:string,action:Action):LifeState{
 if(!DEMO_IDS.some(x=>x===student)||!Object.hasOwn(state,student))throw Error('Unknown synthetic student');
 const old=state[student];let next:Home={...old,slots:[...old.slots]};
 switch(action.kind){
  case 'theme':if(!ROOM_THEMES.includes(action.theme))throw Error('Unknown theme');next.theme=action.theme;break;
  case 'place':{
   if(!Number.isInteger(action.slot)||action.slot<0||action.slot>=6||(action.item!==null&&!ROOM_ITEMS.some(x=>x.id===action.item)))throw Error('Unknown slot or item');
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
