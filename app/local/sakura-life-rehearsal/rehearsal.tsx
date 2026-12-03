'use client';
import {useEffect,useRef,useState} from 'react';
import {AvatarScene} from '../../components/avatar-studio';
import {DEFAULT_AVATAR} from '../../../lib/avatar-studio';
import {HOUSE_CATALOG,PETS,ROOM_THEMES,ROOM_ITEMS} from '../../../lib/sakura-life';
import {SEEDS} from '../../../lib/sakura-life-garden';
import {COSTUME_CATALOG} from '../../../lib/merit-approval-rehearsal';
import {createLifeController,type LifeSnapshot,type BoundOperation} from '../../../scripts/sakura-life-ui-controller.mjs';
import {createVillageSession,type VillageSnapshot,type Festival} from '../../../scripts/sakura-village-session.mjs';

type BridgeWindow=Window&{__sakuraRehearsalOperation?:BoundOperation};
type Inventory={houses:string[];furniture:string[];costumes:string[]};
type Session={life:ReturnType<typeof createLifeController>;village:ReturnType<typeof createVillageSession>;inventory:Inventory|null;operation:BoundOperation};
function parseInventory(value:unknown):Inventory{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid inventory');
 const input=value as Record<string,unknown>;
 const read=(key:string,catalog:readonly {id:string}[])=>{
  const list=input[key];if(!Array.isArray(list)||list.some(id=>typeof id!=='string'||!catalog.some(x=>x.id===id))||new Set(list).size!==list.length)throw Error('Invalid inventory');
  return list as string[];
 };
 return {houses:read('houses',HOUSE_CATALOG),furniture:read('furniture',ROOM_ITEMS),costumes:read('costumes',COSTUME_CATALOG)};
}
const labels={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า'};
export default function SakuraRehearsal({teacher}:{teacher:boolean}){
 const ref=useRef<Session|null>(null),lock=useRef(false);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('ยังไม่ได้เชื่อมชุดทดสอบ');
 const [life,setLife]=useState<LifeSnapshot|null>(null),[village,setVillage]=useState<VillageSnapshot|null>(null);
 const [inventory,setInventory]=useState<Inventory|null>(null),[slot,setSlot]=useState(0);
 const [festival,setFestival]=useState<Festival>(null),[visits,setVisits]=useState(false),[gift,setGift]=useState('');
 useEffect(()=>{
  setReady(false);setBusy(false);setLife(null);setVillage(null);setInventory(null);setSlot(0);setStatus('ยังไม่ได้เชื่อมชุดทดสอบ');
  const bridge=(window as BridgeWindow).__sakuraRehearsalOperation;
  if(typeof bridge!=='function')return;
  // This is injected only by a local test harness. No UID, role or token in payload.
  const operation:BoundOperation=action=>bridge(action);
  const session:Session={life:createLifeController(()=>operation),village:createVillageSession(operation),inventory:null,operation};
  ref.current=session;setReady(true);setStatus('พร้อมโหลดข้อมูลจำลอง');
  return ()=>{ref.current=null;session.life.close();session.village.close();lock.current=false;};
 },[teacher]);
 async function run(task:(s:Session)=>Promise<unknown>,keepPeer=false){
  const s=ref.current;if(!s||lock.current)return;
  lock.current=true;setBusy(true);setStatus('กำลังดำเนินการ');
  setVillage(null); // Do not display a previously authorized peer during another request.
  let failed=false;
  try{if(!keepPeer)s.village.leave();const result=await task(s);if(result===false)throw Error('Reload required');if(ref.current===s)setStatus('สำเร็จ');}
  catch{failed=true;s.inventory=null;if(ref.current===s){s.village.leave();setStatus('ไม่สำเร็จ กรุณาโหลดข้อมูลใหม่');}}
  finally{if(ref.current===s){
   const l=s.life.snapshot(),v=s.village.snapshot();setLife(failed?null:l);setVillage(failed?null:v);setInventory(failed?null:s.inventory);
   if(v.policy){setFestival(v.policy.festival);setVisits(v.policy.visitsEnabled)}
   setGift(v.gift?.item??'');setBusy(false);lock.current=false;
  }}
 }
 const reload=()=>run(async s=>{
  if(teacher)return s.village.teacherRead();
  if(!await s.life.open('fixed-fixture'))throw Error('Life unavailable');
  await s.village.studentRead();await s.village.giftRead();s.inventory=parseInventory(await s.operation({kind:'life-inventory-read'}));
 });
 const h=life?.life?.home,p=life?.profile,g=life?.life?.garden,policy=village?.policy;
 const disabled=busy||!ready;
 return <main className="sr-main"><header className="sr-card"><small>GRADEFlow NEXT · LOCAL REHEARSAL</small><h1>{teacher?'Teacher Village Manager':'Sakura Life'}</h1><p>ข้อมูลจำลองเท่านั้น · ไม่ใช่ระบบเข้าสู่ระบบจริง · ไม่มีการเขียนคะแนน</p><p role="status" data-testid="status">{status}</p><button disabled={disabled} onClick={reload}>โหลดข้อมูลใหม่</button></header>
 {teacher?<fieldset className="sr-card" disabled={disabled||!policy}><legend>จัดการหมู่บ้าน</legend><p data-testid="policy">{policy?[policy.revision,policy.festival??'-',policy.visitsEnabled].join(' / '):'ยังไม่มีนโยบาย'}</p>
 <label>เทศกาล<select aria-label="เทศกาล" value={festival??''} onChange={e=>setFestival((e.target.value||null) as Festival)}><option value="">ไม่กำหนด</option>{['sakura','christmas','halloween','magic'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label><input type="checkbox" checked={visits} onChange={e=>setVisits(e.target.checked)}/> อนุญาตเยี่ยมบ้าน</label><button onClick={()=>run(s=>s.village.teacherControl(festival,visits))}>บันทึกนโยบาย</button>
 <label>ของขวัญ<select aria-label="ของขวัญ" value={gift} onChange={e=>setGift(e.target.value)}><option value="">ปิดการแจก</option>{ROOM_ITEMS.filter(x=>x.cost>0).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label><button onClick={()=>run(s=>s.village.giftControl(gift||null))}>บันทึกของขวัญ</button></fieldset>:<>
 <fieldset className="sr-card" disabled={disabled||!h}><legend>บ้านและสัตว์เลี้ยง</legend>{h&&<><div key={[h.pet,h.full,h.clean,h.happy,h.rest].join(":")} className="sr-avatar sr-pet-avatar" data-testid="pet-avatar"><AvatarScene config={{...DEFAULT_AVATAR,animal:h.pet}}/></div><p data-testid="home">{h.shape} / {h.theme} / {h.pet}</p>
 <label>แบบบ้าน<select aria-label="แบบบ้าน" value={h.shape} onChange={e=>run(s=>s.life.home({kind:'shape',shape:e.target.value as typeof h.shape}))}>{HOUSE_CATALOG.filter(x=>inventory?.houses.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 <label>ธีมบ้าน<select aria-label="ธีมบ้าน" value={h.theme} onChange={e=>run(s=>s.life.home({kind:'theme',theme:e.target.value as typeof h.theme}))}>{ROOM_THEMES.map(x=><option key={x}>{x}</option>)}</select></label>
 <label>สัตว์เลี้ยง<select aria-label="สัตว์เลี้ยง" value={h.pet} onChange={e=>run(s=>s.life.home({kind:'pet',pet:e.target.value as typeof h.pet}))}>{PETS.map(x=><option value={x} key={x}>{labels[x]}</option>)}</select></label>
 <div className="sr-slot-grid" aria-label="ตำแหน่งเฟอร์นิเจอร์">{h.slots.map((item,i)=><button key={i} aria-pressed={slot===i} onClick={()=>setSlot(i)}>{i+1} · {ROOM_ITEMS.find(x=>x.id===item)?.name??'ว่าง'}</button>)}</div>
 <label>เฟอร์นิเจอร์ตำแหน่ง {slot+1}<select aria-label="เฟอร์นิเจอร์" value={h.slots[slot]??''} onChange={e=>run(s=>s.life.home({kind:'place',slot,item:(e.target.value||null) as typeof h.slots[number]}))}><option value="">ว่าง</option>{ROOM_ITEMS.filter(x=>inventory?.furniture.includes(x.id)).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label>
 <div className="sr-slot-grid">{([['full','อิ่ม','feed','ให้อาหาร'],['clean','สะอาด','wash','อาบน้ำ'],['happy','ความสุข','play','เล่นด้วย'],['rest','พักผ่อน','sleep','พาเข้านอน']] as const).map(([key,label,care,button])=><div key={key}><label>{label} {h[key]}/100<progress aria-label={label} value={h[key]} max={100}/></label><button onClick={()=>run(s=>s.life.home({kind:'care',care}))}>{button}</button></div>)}</div>
 <button onClick={()=>run(s=>s.life.home({kind:'reset'}))}>คืนบ้านเริ่มต้น</button>
 <label><input type="checkbox" checked={!!life?.life?.shared} onChange={e=>run(s=>s.life.sharing(e.target.checked))}/> เปิดบ้านให้เพื่อนชม</label></>}</fieldset>
 <fieldset className="sr-card" disabled={disabled||!p}><legend>โปรไฟล์</legend>{p&&<><div className="sr-avatar"><AvatarScene config={p.config}/></div><label>ตัวละคร<select aria-label="ตัวละคร" value={p.animal} onChange={e=>run(s=>s.life.animal(e.target.value as typeof p.animal))}>{PETS.map(x=><option value={x} key={x}>{labels[x]}</option>)}</select></label><p data-testid="profile">{p.animal}</p><p data-testid="outfit">ชุด: {p.config.outfit}</p><div className="sr-slot-grid">{COSTUME_CATALOG.filter(x=>inventory?.costumes.includes(x.id)).map(x=><button key={x.id} onClick={()=>run(s=>s.life.equip(x.id))}>{x.name}</button>)}</div><button onClick={()=>run(s=>s.life.resetProfile())}>คืนโปรไฟล์เริ่มต้น</button></>}</fieldset>
 <fieldset className="sr-card" disabled={disabled||!g}><legend>สวนดอกไม้</legend>{g?.plots.map((plant,i)=><div key={i} className="sr-plot"><strong>แปลง {i+1}</strong><span data-testid={'plot-'+i}>{plant?plant.seed+' / '+plant.growth:'ว่าง'}</span>{plant?<button onClick={()=>run(s=>s.life.garden({kind:plant.growth===3?'harvest':'water',plot:i}))}>{plant.growth===3?'เก็บดอกไม้':'รดน้ำ'}</button>:SEEDS.map(seed=><button key={seed.id} onClick={()=>run(s=>s.life.garden({kind:'plant',plot:i,seed:seed.id}))}>ปลูก{seed.name}</button>)}{plant&&<button onClick={()=>run(s=>s.life.garden({kind:'clear',plot:i}))}>ล้างแปลง {i+1}</button>}</div>)}<p data-testid="collection">{g?.collection.join(' / ')||'ยังไม่มีดอกไม้สะสม'}</p></fieldset>
 <fieldset className="sr-card" disabled={disabled||!h}><legend>หมู่บ้านและของขวัญ</legend><button onClick={()=>run(s=>s.village.visit('demo-2'))}>เยี่ยมบ้านเพื่อนจำลอง</button>{village?.peer&&<><p data-testid="peer">{village.peer.home.pet} / {village.peer.hearted?'hearted':'not-hearted'}</p><button disabled={village.peer.hearted} onClick={()=>run(s=>s.village.heart(),true)}>ส่งหัวใจ</button></>}
 <button onClick={()=>run(s=>s.village.giftRead())}>ตรวจของขวัญ</button><p data-testid="gift">{village?.gift?.item??'ไม่มีของขวัญ'}</p><button disabled={!village?.gift?.claimable} onClick={()=>run(async s=>{await s.village.claim();s.inventory=parseInventory(await s.operation({kind:'life-inventory-read'}));})}>รับของขวัญฟรี</button></fieldset></>}
 </main>;
}
