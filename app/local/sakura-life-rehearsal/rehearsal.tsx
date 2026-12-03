'use client';
import {useEffect,useRef,useState} from 'react';
import {AvatarScene} from '../../components/avatar-studio';
import ShareStudio from './share-studio';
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
const themeNames={sakura:'ซากุระ',mint:'มิ้นต์',magic:'เวทมนตร์'};
const outfitNames={mint:'มิ้นต์',rose:'ซากุระ',lavender:'ลาเวนเดอร์',wizard:'นักเวท',uniform:'ชุดนักเรียน',hoodie:'ฮู้ดดี้',royal:'ชุดราชวงศ์'};
const houseName=(id:string)=>HOUSE_CATALOG.find(x=>x.id===id)?.name??'บ้าน';
const seedName=(id:string)=>SEEDS.find(x=>x.id===id)?.name??'ดอกไม้';
const growthNames=['เมล็ด','ต้นอ่อน','เริ่มออกดอก','พร้อมเก็บดอกไม้'] as const;
function GardenIllustration({plant}:{plant:import('../../../lib/sakura-life-garden').Plant|null}){
 const growth=plant?.growth??-1,color=SEEDS.find(seed=>seed.id===plant?.seed)?.color??'#efb6cf';
 return <svg className="sr-garden-art" data-testid="garden-art" data-growth={growth} viewBox="0 0 120 72" aria-hidden="true" focusable="false">
 <ellipse cx="60" cy="61" rx="43" ry="7" fill="#d6bca6"/>
 {growth===0&&<ellipse cx="60" cy="57" rx="6" ry="4" fill="#98745d" transform="rotate(-25 60 57)"/>}
 {growth>=1&&<g><path d={growth===1?'M60 59V38':'M60 59V23'} stroke="#6b9778" strokeWidth="3" strokeLinecap="round"/><path d="M60 49Q39 51 40 37Q55 35 60 49M60 42Q79 29 82 39Q80 49 60 42" fill="#a5c6a8"/></g>}
 {growth===2&&<ellipse cx="60" cy="22" rx="8" ry="10" fill={color}/>}
 {growth===3&&<g transform="translate(60 20)">{[0,72,144,216,288].map(angle=><ellipse key={angle} cy="-9" rx="6" ry="10" transform={'rotate('+angle+')'} fill={color}/>)}<circle r="5" fill="#f4d789"/></g>}
 </svg>;
}

function HousePreview({home}:{home:import('../../../lib/sakura-life').Home}){
 const name=HOUSE_CATALOG.find(x=>x.id===home.shape)?.name;
 const roof=home.theme==='magic'?'#9b81be':home.theme==='mint'?'#79ad96':'#e6a2b8';
 return <figure className="sr-house-preview" data-testid="house-preview" data-shape={home.shape} data-theme={home.theme}>
 <svg viewBox="0 0 220 102" aria-hidden="true" focusable="false">
 <ellipse cx="110" cy="90" rx="83" ry="8" fill="#d8e9d8"/>
 {home.shape==='treehouse'&&<path d="M99 55h22v34H99zM88 88l20-24m-14 13h10" fill="#b48e78" stroke="#876954" strokeWidth="3"/>}
 <g transform={home.shape==='treehouse'?'translate(0 -18)':undefined}>
 <rect x="77" y="44" width="66" height="43" rx="7" fill="#fff5e7" stroke="#b58e85" strokeWidth="2"/>
 {home.shape==='mushroom'?<path d="M53 48Q56 8 110 8T167 48Q110 61 53 48Z" fill={roof}/>:home.shape==='castle'?<path d="M67 48V19H80V29H93V19H107V29H120V19H134V29H147V19H153V48Z" fill={roof}/>:<path d={home.shape==='witch'?'M60 48L121 4L160 48Z':'M60 48L110 12L160 48Z'} fill={roof}/>}
 <rect x="103" y="65" width="16" height="22" rx="7" fill="#a68072"/>
 <rect x="85" y="55" width="13" height="13" rx="3" fill="#bad9df"/>
 <rect x="123" y="55" width="13" height="13" rx="3" fill="#bad9df"/>
 </g>
 <path d="M39 87V66m142 21V66" stroke="#7aa68a" strokeWidth="3"/>
 <circle cx="39" cy="63" r="10" fill="#efb6cf"/><circle cx="181" cy="63" r="10" fill="#c4b0e7"/>
 </svg>
 <figcaption><strong>{name}</strong><span>ธีม{themeNames[home.theme]} · เฟอร์นิเจอร์ {home.slots.filter(Boolean).length}/{home.slots.length}</span></figcaption></figure>;
}

const festivalNames={sakura:'เทศกาลซากุระ',christmas:'เทศกาลคริสต์มาส',halloween:'เทศกาลฮาโลวีน',magic:'เทศกาลเวทมนตร์'};
function FestivalBanner({policy}:{policy:NonNullable<VillageSnapshot['policy']>}){
 const current=policy.festival;
 return <div className="sr-festival" data-testid="festival-banner" data-festival={current??'none'}>
 <strong>{current?festivalNames[current]:'หมู่บ้านซากุระ · วันปกติ'}</strong>
 <p>ธีมปัจจุบันตามนโยบายครู · ข้อมูลจำลอง</p>
 <p data-testid="festival-visits">{policy.visitsEnabled?'เปิดให้เยี่ยมบ้าน':'ปิดการเยี่ยมบ้าน'}</p>
 </div>;
}

function ChampionsPreview(){
 const [play,setPlay]=useState(0);
 return <fieldset className="sr-card" id="sr-champions" tabIndex={-1}><legend>Sakura Champions</legend>
 <div className="sr-champion-stage" data-testid="champion-stage">
 <svg key={play} className={play?'sr-champion-motion':''} data-testid="champion-medal" viewBox="0 0 120 100" aria-hidden="true" focusable="false">
 <path d="M33 12h23l4 28L42 54zM87 12H64l-4 28 18 14z" fill="#c4a9e3"/>
 <circle cx="60" cy="60" r="29" fill="#ffedbd" stroke="#b98b49" strokeWidth="2"/>
 <path d="M60 40l6 13 15 2-11 10 3 15-13-7-13 7 3-15-11-10 15-2z" fill="#d89c42"/>
 <g fill="#e6a4bd"><circle cx="19" cy="35" r="5"/><circle cx="101" cy="32" r="5"/><circle cx="20" cy="80" r="4"/><circle cx="100" cy="83" r="4"/></g>
 </svg>
 <strong>ทุกความพยายามมีความหมาย</strong><p>ตัวอย่างแอนิเมชันฉลองความสำเร็จ · ไม่ใช่รางวัลหรืออันดับจริง</p>
 </div>
 <button onClick={()=>setPlay(n=>n+1)}>{play?'เล่นแอนิเมชันอีกครั้ง':'ชมแอนิเมชันตัวอย่าง'}</button>
 <p role="status" data-testid="champion-preview-status">{play?'แสดงตัวอย่างแล้ว · ไม่มีการบันทึกรางวัล':'พร้อมชมตัวอย่าง'}</p>
 </fieldset>;
}

export default function SakuraRehearsal({teacher}:{teacher:boolean}){
 const ref=useRef<Session|null>(null),lock=useRef(false);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('ยังไม่ได้เชื่อมชุดทดสอบ');
 const [life,setLife]=useState<LifeSnapshot|null>(null),[village,setVillage]=useState<VillageSnapshot|null>(null);
 const [inventory,setInventory]=useState<Inventory|null>(null),[slot,setSlot]=useState(0);
 const [wardrobe,setWardrobe]=useState<'all'|'free'|'magic'|'seasonal'>('all'),[preview,setPreview]=useState('');
 const [festival,setFestival]=useState<Festival>(null),[visits,setVisits]=useState(false),[gift,setGift]=useState('');
 useEffect(()=>{
  setReady(false);setBusy(false);setLife(null);setVillage(null);setInventory(null);setSlot(0);setWardrobe('all');setPreview('');setStatus('ยังไม่ได้เชื่อมชุดทดสอบ');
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
  lock.current=true;setBusy(true);setPreview('');setStatus('กำลังดำเนินการ');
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
 const ownedCostumes=COSTUME_CATALOG.filter(x=>inventory?.costumes.includes(x.id));
 const matches=(item:typeof COSTUME_CATALOG[number])=>wardrobe==='all'||(wardrobe==='free'&&item.cost===0)||(wardrobe==='magic'&&(item.collection==='Magic'||item.id==='halloween-moon'))||(wardrobe==='seasonal'&&(item.collection==='Christmas'||item.collection==='Halloween'));
 const visibleCostumes=ownedCostumes.filter(matches),previewItem=ownedCostumes.find(x=>x.id===preview);
 const lockedMagic=COSTUME_CATALOG.filter(x=>(x.collection==='Magic'||x.id==='halloween-moon')&&!inventory?.costumes.includes(x.id));
 return <main className="sr-main" data-view={teacher?'teacher':'student'}><header className="sr-card" id="sr-top" tabIndex={-1}><small className="sr-brand"><svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true" focusable="false"><g transform="translate(16 16)" fill="#df98b7">{[0,72,144,216,288].map(angle=><ellipse key={angle} cy="-8" rx="5" ry="8" transform={'rotate('+angle+')'}/>)}</g><circle cx="16" cy="16" r="4" fill="#f4d789"/></svg>GRADEFlow NEXT · LOCAL REHEARSAL</small><h1>{teacher?'จัดการหมู่บ้านซากุระ':'Sakura Life'}</h1><p>ข้อมูลจำลองเท่านั้น · ไม่ใช่ระบบเข้าสู่ระบบจริง · ไม่มีการเขียนคะแนน</p><p role="status" data-testid="status">{status}</p><button disabled={disabled} onClick={reload}>โหลดข้อมูลใหม่</button></header>
 {!teacher&&h&&p&&g&&!disabled&&<nav className="sr-section-nav" aria-label="เมนู Sakura Life">{[['home','บ้านและสัตว์เลี้ยง'],['profile','โปรไฟล์'],['garden','สวนดอกไม้'],['champions','Champions'],['share','แชร์รูป'],['village','หมู่บ้าน']].map(([id,title])=><a key={id} href={'#sr-'+id}>{title}</a>)}</nav>}
 {teacher?<fieldset className="sr-card" disabled={disabled||!policy}><legend>จัดการหมู่บ้าน</legend>{policy&&<FestivalBanner policy={policy}/>}<p data-testid="policy" data-revision={policy?.revision} data-festival={policy?.festival??'none'} data-visits={policy?.visitsEnabled}>{policy?`นโยบายฉบับที่ ${policy.revision}`:'ยังไม่มีนโยบาย'}</p>
 <label>เทศกาล<select aria-label="เทศกาล" value={festival??''} onChange={e=>setFestival((e.target.value||null) as Festival)}><option value="">ไม่กำหนด</option>{(Object.keys(festivalNames) as (keyof typeof festivalNames)[]).map(x=><option key={x} value={x}>{festivalNames[x]}</option>)}</select></label>
 <label><input type="checkbox" checked={visits} onChange={e=>setVisits(e.target.checked)}/> อนุญาตเยี่ยมบ้าน</label><button onClick={()=>run(s=>s.village.teacherControl(festival,visits))}>บันทึกนโยบาย</button>
 <label>ของขวัญ<select aria-label="ของขวัญ" value={gift} onChange={e=>setGift(e.target.value)}><option value="">ปิดการแจก</option>{ROOM_ITEMS.filter(x=>x.cost>0).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label><button onClick={()=>run(s=>s.village.giftControl(gift||null))}>บันทึกของขวัญ</button></fieldset>:<>
 <fieldset className="sr-card" id="sr-home" tabIndex={-1} disabled={disabled||!h}><legend>บ้านและสัตว์เลี้ยง</legend>{h&&<><div className="sr-home-overview"><div key={[h.pet,h.full,h.clean,h.happy,h.rest].join(":")} className="sr-avatar sr-pet-avatar" data-testid="pet-avatar"><AvatarScene config={{...DEFAULT_AVATAR,animal:h.pet}}/></div><div className="sr-home-summary"><p data-testid="home" data-shape={h.shape} data-theme={h.theme} data-pet={h.pet}>{houseName(h.shape)} · ธีม{themeNames[h.theme]} · {labels[h.pet]}</p><HousePreview home={h}/></div></div>
 <label>แบบบ้าน<select aria-label="แบบบ้าน" value={h.shape} onChange={e=>run(s=>s.life.home({kind:'shape',shape:e.target.value as typeof h.shape}))}>{HOUSE_CATALOG.filter(x=>inventory?.houses.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 <label>ธีมบ้าน<select aria-label="ธีมบ้าน" value={h.theme} onChange={e=>run(s=>s.life.home({kind:'theme',theme:e.target.value as typeof h.theme}))}>{ROOM_THEMES.map(x=><option key={x} value={x}>{themeNames[x]}</option>)}</select></label>
 <label>สัตว์เลี้ยง<select aria-label="สัตว์เลี้ยง" value={h.pet} onChange={e=>run(s=>s.life.home({kind:'pet',pet:e.target.value as typeof h.pet}))}>{PETS.map(x=><option value={x} key={x}>{labels[x]}</option>)}</select></label>
 <div className="sr-slot-grid" role="group" aria-label="ตำแหน่งเฟอร์นิเจอร์">{h.slots.map((item,i)=><button key={i} aria-pressed={slot===i} onClick={()=>setSlot(i)}>{i+1} · {ROOM_ITEMS.find(x=>x.id===item)?.name??'ว่าง'}</button>)}</div>
 <label>เฟอร์นิเจอร์ตำแหน่ง {slot+1}<select aria-label="เฟอร์นิเจอร์" value={h.slots[slot]??''} onChange={e=>run(s=>s.life.home({kind:'place',slot,item:(e.target.value||null) as typeof h.slots[number]}))}><option value="">ว่าง</option>{ROOM_ITEMS.filter(x=>inventory?.furniture.includes(x.id)).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label>
 <div className="sr-slot-grid">{([['full','อิ่ม','feed','ให้อาหาร'],['clean','สะอาด','wash','อาบน้ำ'],['happy','ความสุข','play','เล่นด้วย'],['rest','พักผ่อน','sleep','พาเข้านอน']] as const).map(([key,label,care,button])=><div key={key}><label>{label} {h[key]}/100<progress aria-label={label} value={h[key]} max={100}/></label><button onClick={()=>run(s=>s.life.home({kind:'care',care}))}>{button}</button></div>)}</div>
 <button onClick={()=>run(s=>s.life.home({kind:'reset'}))}>คืนบ้านเริ่มต้น</button>
 <label><input type="checkbox" checked={!!life?.life?.shared} onChange={e=>run(s=>s.life.sharing(e.target.checked))}/> เปิดบ้านให้เพื่อนชม</label></>}</fieldset>
 <fieldset className="sr-card" id="sr-profile" tabIndex={-1} disabled={disabled||!p}><legend>โปรไฟล์</legend>{p&&<><div className="sr-avatar" data-testid="wardrobe-avatar" data-preview={previewItem?.id??''}><AvatarScene config={previewItem?{...p.config,...previewItem.patch}:p.config}/></div>{previewItem&&<p className="sr-wardrobe-note" data-testid="wardrobe-preview-note">กำลังลองชุด {previewItem.name} · ยังไม่ได้บันทึก</p>}<label>ตัวละคร<select aria-label="ตัวละคร" value={p.animal} onChange={e=>run(s=>s.life.animal(e.target.value as typeof p.animal))}>{PETS.map(x=><option value={x} key={x}>{labels[x]}</option>)}</select></label><div className="sr-profile-summary"><p data-testid="profile" data-animal={p.animal}>{labels[p.animal]}</p><p data-testid="outfit" data-outfit={p.config.outfit}>ชุด: {outfitNames[p.config.outfit]}</p></div><label>หมวดชุด<select aria-label="หมวดชุด" value={wardrobe} onChange={e=>{setWardrobe(e.target.value as typeof wardrobe);setPreview('')}}><option value="all">ทั้งหมด</option><option value="free">ชุดฟรี</option><option value="magic">เวทมนตร์</option><option value="seasonal">เทศกาล</option></select></label>
 <label>ลองชุดโดยไม่บันทึก<select aria-label="ลองชุดโดยไม่บันทึก" value={preview} onChange={e=>setPreview(e.target.value)}><option value="">ชุดที่สวมอยู่</option>{visibleCostumes.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 <div className="sr-slot-grid" data-testid="wardrobe-owned">{visibleCostumes.map(x=><button key={x.id} onClick={()=>run(s=>s.life.equip(x.id))}>{x.name}</button>)}</div>
 {visibleCostumes.length===0&&<p>ยังไม่มีชุดในหมวดนี้</p>}
 {wardrobe==='magic'&&lockedMagic.length>0&&<div className="sr-wardrobe-note" data-testid="wardrobe-locked"><strong>Magic Academy · คอลเลกชันเวทมนตร์</strong>{lockedMagic.map(x=><p key={x.id}>{x.name} · ยังไม่ได้ปลดล็อก</p>)}<small>ดูรายการเท่านั้น ไม่มีการซื้อหรือใช้คะแนนในหน้านี้</small></div>}<button onClick={()=>run(s=>s.life.resetProfile())}>คืนโปรไฟล์เริ่มต้น</button></>}</fieldset>
 <fieldset className="sr-card" id="sr-garden" tabIndex={-1} disabled={disabled||!g}><legend>สวนดอกไม้</legend>{g?.plots.map((plant,i)=><div key={i} className="sr-plot"><strong>แปลง {i+1}</strong><span data-testid={'plot-'+i} data-seed={plant?.seed??''} data-growth={plant?.growth??-1}>{plant?seedName(plant.seed):'แปลงว่าง'}</span><GardenIllustration plant={plant}/>{plant&&<div className="sr-growth" data-testid={'growth-'+i}><span>{growthNames[plant.growth]}</span><progress aria-label={'การเติบโตแปลง '+(i+1)} value={plant.growth} max={3}/><small>{plant.growth}/3</small></div>}{plant?<button onClick={()=>run(s=>s.life.garden({kind:plant.growth===3?'harvest':'water',plot:i}))}>{plant.growth===3?'เก็บดอกไม้':'รดน้ำ'}</button>:SEEDS.map(seed=><button key={seed.id} onClick={()=>run(s=>s.life.garden({kind:'plant',plot:i,seed:seed.id}))}>ปลูก{seed.name}</button>)}{plant&&<button onClick={()=>run(s=>s.life.garden({kind:'clear',plot:i}))}>ล้างแปลง {i+1}</button>}</div>)}<p data-testid="collection">{g?.collection.map(seedName).join(' · ')||'ยังไม่มีดอกไม้สะสม'}</p></fieldset>
 {p&&!disabled&&<ChampionsPreview/>}
 {p&&h&&!disabled&&<ShareStudio config={p.config} shape={h.shape}/>}
 <fieldset className="sr-card" id="sr-village" tabIndex={-1} disabled={disabled||!h}><legend>หมู่บ้านและของขวัญ</legend>{policy&&<FestivalBanner policy={policy}/>}<button disabled={policy?.visitsEnabled!==true} onClick={()=>run(s=>s.village.visit('demo-2'))}>เยี่ยมบ้านเพื่อนจำลอง</button>{village?.peer&&<><p data-testid="peer">{labels[village.peer.home.pet]} · {village.peer.hearted?'ส่งหัวใจแล้ว':'ยังไม่ได้ส่งหัวใจ'}</p><button disabled={village.peer.hearted} onClick={()=>run(s=>s.village.heart(),true)}>ส่งหัวใจ</button></>}
 <button onClick={()=>run(s=>s.village.giftRead())}>ตรวจของขวัญ</button><p data-testid="gift">{ROOM_ITEMS.find(x=>x.id===village?.gift?.item)?.name??'ไม่มีของขวัญ'}</p><button disabled={!village?.gift?.claimable} onClick={()=>run(async s=>{await s.village.claim();s.inventory=parseInventory(await s.operation({kind:'life-inventory-read'}));})}>รับของขวัญฟรี</button></fieldset>{h&&p&&g&&!disabled&&<a className="sr-back-top" href="#sr-top">กลับด้านบน</a>}</>}
 </main>;
}
