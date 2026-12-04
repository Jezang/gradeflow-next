// Free deterministic Sakura Life garden. No time penalties, wallet, grades or network.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
export const SEEDS=[{id:'sakura',name:'ซากุระ',color:'#f3b8ce'},{id:'lavender',name:'ลาเวนเดอร์',color:'#c7afe5'},{id:'sunflower',name:'ทานตะวัน',color:'#f9d47c'}] as const;
export type Seed=typeof SEEDS[number]['id'];
export type Plant={seed:Seed;growth:0|1|2|3};
export type Garden={plots:(Plant|null)[];collection:Seed[]};
export type Gardens=Record<string,Garden>;
export const newGardens=():Gardens=>Object.fromEntries(DEMO_IDS.map(id=>[id,{plots:[null,null,null],collection:[]}]));
type Action={kind:'plant';plot:number;seed:Seed}|{kind:'water'|'harvest'|'clear';plot:number};
export function changeGarden(state:Gardens,student:string,action:Action):Gardens{
 if(!DEMO_IDS.some(id=>id===student)||!Object.hasOwn(state,student)||!Number.isInteger(action.plot)||action.plot<0||action.plot>=3)throw Error('Unknown synthetic garden or plot');
 const old=state[student],plots=[...old.plots],collection=[...old.collection],plant=plots[action.plot];
 switch(action.kind){
  case 'plant':if(plant||!SEEDS.some(s=>s.id===action.seed))throw Error('Invalid planting');plots[action.plot]={seed:action.seed,growth:0};break;
  case 'water':if(!plant||plant.growth>=3)return state;plots[action.plot]={...plant,growth:(plant.growth+1) as Plant['growth']};break;
  case 'harvest':if(!plant||plant.growth!==3)throw Error('Plant not ready');if(!collection.includes(plant.seed))collection.push(plant.seed);plots[action.plot]=null;break;
  case 'clear':plots[action.plot]=null;break;
  default:throw Error('Unknown garden action');
 }
 return {...state,[student]:{plots,collection}};
}
