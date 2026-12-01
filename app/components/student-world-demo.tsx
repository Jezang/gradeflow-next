'use client';
import {useState} from 'react';
import {AvatarScene} from './avatar-studio';
import GardenPassport,{GardenScene} from './garden-passport';
import ShareStudio from './share-studio';
import {DailyQuestDemo,YearbookDemo} from './quest-yearbook';
import {claimDailyDemo} from '../../lib/sakura-quests';
import {GARDEN_ITEMS,buyGardenItem,equipGarden} from '../../lib/sakura-garden';
import {AVATAR_CHOICES,DEFAULT_AVATAR,type AvatarConfig} from '../../lib/avatar-studio';
import {SHOP_ITEMS,DEMO_MISSIONS,newWorld,worldLevel,buyDemoItem,claimDemoMission,canEquip,equipDemo,type AvatarField} from '../../lib/student-world-demo';
const labels:Record<string,string>={animal:'ตัวละคร',hat:'หมวก',outfit:'ชุด',accessory:'เครื่องประดับ',background:'ฉากหลัง',frame:'กรอบ',pet:'สัตว์เลี้ยง',cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า',none:'ไม่ใส่',flower:'ซากุระ',wizard:'นักเวท',crown:'มงกุฎ',beret:'เบเรต์',mint:'มิ้นต์',rose:'ชมพู',lavender:'ลาเวนเดอร์',star:'ดาว',book:'หนังสือ',wand:'ไม้กายสิทธิ์',sakura:'สวนซากุระ',forest:'ป่ามัทฉะ',magic:'Magic Academy',gold:'ทอง',moon:'พระจันทร์',cloud:'เมฆ',slime:'สไลม์'};
const label=(v:string)=>labels[v]??v;
export default function StudentWorldDemo(){
 const [state,setState]=useState(newWorld),[tab,setTab]=useState<'mission'|'shop'|'inventory'|'garden'|'passport'|'share'|'quest'|'yearbook'>('mission'),[filter,setFilter]=useState('all'),[message,setMessage]=useState('');
 function purchase(id:string){const item=SHOP_ITEMS.find(x=>x.id===id);if(!item)return;if(!window.confirm('ทดลองแลก '+label(item.value)+' ด้วย '+item.price+' Coin?'))return;setState(old=>buyDemoItem(old,id));setMessage('ตรวจสอบผลในคลังไอเทม')}
 return <details className="avatar-studio"><summary>Sakura World · Coin / XP / Shop</summary><p>ห้องทดลองเท่านั้น · Coin เริ่มต้น 100 เป็นแต้มสมมติ · ไม่บันทึกบัญชี ไม่ใช่เงินจริง ไม่ใช่ Merit และไม่เพิ่มคะแนนวิชา</p><div className="world-demo-stats"><strong>{state.coin} Coin</strong><strong>Lv. {worldLevel(state.xp)}</strong><span>{state.xp} XP</span></div><progress value={state.xp%100} max={100} aria-label="ความก้าวหน้าระดับตัวอย่าง"/><AvatarScene config={state.avatar}/><div className="filters" role="group" aria-label="เมนู Sakura World">{(['mission','quest','shop','inventory','garden','passport','yearbook','share'] as const).map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setMessage('')}}>{t==='mission'?'ภารกิจ':t==='shop'?'ร้านค้า':t==='inventory'?'คลังของฉัน':t==='garden'?'สวนของฉัน':t==='passport'?'Passport':t==='quest'?'ภารกิจรายวัน':t==='yearbook'?'Yearbook':'แชร์ภาพ'}</button>)}</div>
 {tab==='mission'&&<><p>ทดลองรับรางวัลภารกิจครั้งเดียวต่อรอบจำลอง ยังไม่ได้ตรวจการส่งงานจริง</p>{DEMO_MISSIONS.map(m=><div className="world-demo-item" key={m.id}><span>{m.label}<small>+{m.coin} Coin · +{m.xp} XP</small></span><button type="button" disabled={state.claimed.includes(m.id)} onClick={()=>setState(old=>claimDemoMission(old,m.id))}>{state.claimed.includes(m.id)?'รับแล้ว':'ทดลองรับ'}</button></div>)}</>}
 {tab==='shop'&&<><label>หมวดไอเทม<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">ทั้งหมด</option>{Object.keys(AVATAR_CHOICES).map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label><div className="world-demo-shop">{SHOP_ITEMS.filter(i=>filter==='all'||i.field===filter).map(i=><div className="world-demo-item" key={i.id}><span>{label(i.field)} · {label(i.value)}<small>{i.price} Coin</small></span><button type="button" disabled={state.owned.includes(i.id)||state.coin<i.price} onClick={()=>purchase(i.id)}>{state.owned.includes(i.id)?'มีแล้ว':'แลก'}</button></div>)}</div></>}
 {tab==='inventory'&&<><p>ไอเทมที่มี {state.owned.length} ชิ้น (รวมของสวน · ไม่รวมของเริ่มต้น)</p><div className="avatar-studio-fields">{(Object.keys(AVATAR_CHOICES) as AvatarField[]).map(k=><label key={k}>{label(k)}<select value={state.avatar[k]} onChange={e=>setState(old=>equipDemo(old,k,e.target.value))}>{AVATAR_CHOICES[k].filter(v=>canEquip(state,k,v)).map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>)}</div></>}
 {(tab==='garden'||tab==='passport')&&<GardenPassport state={state} tab={tab} onBuy={id=>{const item=GARDEN_ITEMS.find(i=>i.id===id);if(item&&window.confirm('ทดลองแลก '+item.label+' ด้วย '+item.price+' Coin?'))setState(old=>buyGardenItem(old,id))}} onEquip={(slot,id)=>setState(old=>equipGarden(old,slot,id))}/>}
 {tab==='quest'&&<DailyQuestDemo state={state} onClaim={(day,id)=>setState(old=>claimDailyDemo(old,day,id))}/>}
 {tab==='yearbook'&&<YearbookDemo state={state}/>}
 {tab==='share'&&<><ShareStudio kind="avatar"><AvatarScene config={state.avatar}/></ShareStudio><ShareStudio kind="garden"><GardenScene state={state}/></ShareStudio><ShareStudio kind="champions"/></>}
 <p role="status">{message}</p><button type="button" onClick={()=>{if(window.confirm('ล้างแต้มและไอเทมสมมติทั้งหมด?')){setState(newWorld());setMessage('')}}}>เริ่มทดลองใหม่</button></details>
}
