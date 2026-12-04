import {createRehearsalUiAdapter} from './sakura-life-ui-adapter.mjs';
// One adapter per trusted bound synthetic session. Never accept a UID or token from a UI event.
export function createLifeController(bind, notify=()=>{}) {
 let adapter=null, epoch=0, status='idle', error=false;
 const snapshot=()=>({status,error,life:adapter?.snapshot().life??null,profile:adapter?.snapshot().profile??null});
 const emit=()=>notify(snapshot());
 async function run(task,loading=false){
  if(!adapter||status==='loading'||status==='saving')return false;
  const current=adapter,id=epoch;status=loading?'loading':'saving';error=false;emit();
  try{await task(current);if(id!==epoch)return false;status=loading?'loaded':'saved';return true;}
  catch{if(id!==epoch)return false;status='reload-required';error=true;return false;}
  finally{if(id===epoch)emit();}
 }
 async function open(session){
  epoch++;adapter?.close();adapter=null;status='idle';error=false;emit();
  try{adapter=createRehearsalUiAdapter(bind(session));}
  catch{status='reload-required';error=true;emit();return false;}
  return reload();
 }
 async function reload(){return run(async a=>{const r=await a.load('life');if(!r.discarded)await a.load('profile');},true);}
 return Object.freeze({snapshot,open,reload,close(){epoch++;adapter?.close();adapter=null;status='idle';error=false;emit();},
  home:change=>run(a=>a.home(change)),garden:change=>run(a=>a.garden(change)),sharing:enabled=>run(a=>a.sharing(enabled)),
  animal:animal=>run(a=>a.animal(animal)),equip:item=>run(a=>a.equip(item)),resetProfile:()=>run(a=>a.resetProfile())});
}
