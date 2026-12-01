'use client';
import {useState} from 'react';
import {AvatarScene} from '../../components/avatar-studio';
import {DEFAULT_AVATAR} from '../../../lib/avatar-studio';
import {newLife,changeLife,ROOM_ITEMS,ROOM_THEMES,PETS,type RoomItem,type RoomTheme,type Pet,type Care} from '../../../lib/sakura-life';
import './sakura-life.css';

const labels={sakura:'ซากุระ',mint:'สวนมัทฉะ',magic:'บ้านเวทมนตร์'};
const petLabels={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า'};
function Furniture({item}:{item:RoomItem}){
 return <svg viewBox="0 0 100 76" aria-hidden="true" className="life-furniture" fill="none" stroke="#846879" strokeWidth="2.5" strokeLinejoin="round">
 {item==='bed'?<><path d="M11 57V20q0-5 5-5h18v42" fill="#f4c4d7"/><rect x="13" y="31" width="76" height="28" rx="7" fill="#fff4f7"/><rect x="16" y="34" width="21" height="17" rx="6" fill="#fff"/><path d="M41 34h44v22H41z" fill="#e8a9c7"/><path d="M18 59v8m65-8v8"/></>:item==='desk'?<><path d="M17 34h66v9H17z" fill="#d8b99c"/><path d="M23 43v22m54-22v22"/><rect x="37" y="17" width="26" height="17" rx="3" fill="#d8ece1"/><path d="M43 23h14m-7 11v5"/></>:item==='plant'?<><path d="M38 48h24l-5 18H43z" fill="#e6bba1"/><path d="M50 48V21m0 15L33 27m17 13 17-12"/><circle cx="50" cy="17" r="13" fill="#e9aac8"/><circle cx="32" cy="29" r="11" fill="#f6c4d6"/><circle cx="67" cy="28" r="11" fill="#f6c4d6"/></>:item==='lamp'?<><path d="M50 35v28m-15 0h30"/><path d="m50 9 6 13 14 2-10 10 3 14-13-7-13 7 3-14-10-10 14-2z" fill="#ffdf91"/></>:item==='rug'?<><path d="M17 47q-8-15 10-19 1-17 19-15 12-12 23 0 17-2 19 14 13 5 7 18-3 8-15 8H31q-10 0-14-6Z" fill="#e4e0f5"/><path d="M35 39h30" stroke="#c4b5db"/></>:<><rect x="22" y="12" width="56" height="54" rx="4" fill="#d6b99b"/><path d="M26 38h48"/><rect x="31" y="20" width="8" height="15" fill="#f4c1d3"/><rect x="42" y="18" width="9" height="17" fill="#bfe0cc"/><rect x="54" y="22" width="12" height="13" fill="#e0d0f5"/><rect x="31" y="46" width="11" height="15" fill="#ffdb9d"/><rect x="46" y="43" width="8" height="18" fill="#f4c1d3"/></>}
 </svg>
}
export default function SakuraLife({student}:{student:string}){
 const [state,setState]=useState(newLife),[slot,setSlot]=useState(0);
 const home=state[student];
 const act=(action:Parameters<typeof changeLife>[2])=>setState(old=>changeLife(old,student,action));
 return <section className="life-studio" aria-label="Sakura Life">
 <header><small>SAKURA LIFE · MY LITTLE HOME</small><h2>บ้านและสัตว์เลี้ยงของฉัน</h2><p>บ้านฟรีสำหรับทุกคน · ห้องทดลอง · ไม่ใช้ Petals และไม่เกี่ยวข้องกับคะแนน</p></header>
 <label>ธีมบ้าน<select value={home.theme} onChange={e=>act({kind:'theme',theme:e.target.value as RoomTheme})}>{ROOM_THEMES.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select></label>
 <div className={'life-room life-'+home.theme}>
 <div className="life-window" aria-hidden="true"><span/></div>
 <div className="life-slots" aria-label="พื้นที่จัดวางเฟอร์นิเจอร์">{home.slots.map((item,i)=><button key={i} type="button" aria-pressed={slot===i} aria-label={'ตำแหน่ง '+(i+1)+' · '+(ROOM_ITEMS.find(x=>x.id===item)?.name??'ว่าง')} onClick={()=>setSlot(i)}>{item?<Furniture item={item}/>:<span className="life-empty">+</span>}</button>)}</div>
 </div>
 <div className="life-picker"><h3>ตกแต่งตำแหน่ง {slot+1}</h3><div className="life-item-grid">{ROOM_ITEMS.map(item=><button key={item.id} type="button" onClick={()=>act({kind:'place',slot,item:item.id})}><Furniture item={item.id}/><span>{item.name}</span><small>ฟรี</small></button>)}</div><button type="button" onClick={()=>act({kind:'place',slot,item:null})}>นำของออกจากตำแหน่งนี้</button></div>
 <div className="life-pet"><div className="life-pet-head"><div><small>MY LITTLE PET</small><h3>เพื่อนตัวน้อย</h3><label>สัตว์เลี้ยง<select value={home.pet} onChange={e=>act({kind:'pet',pet:e.target.value as Pet})}>{PETS.map(p=><option key={p} value={p}>{petLabels[p]}</option>)}</select></label></div><div className="life-avatar"><AvatarScene config={{...DEFAULT_AVATAR,animal:home.pet,hat:'none',pet:'none'}}/></div></div>
 <div className="life-meter-grid">{([['อิ่ม',home.full],['สะอาด',home.clean],['ความสุข',home.happy],['พักผ่อน',home.rest]] as const).map(([name,value])=><div key={name}><label>{name} <strong>{value}/100</strong><progress aria-label={name} value={value} max={100}/></label></div>)}</div>
 <div className="life-actions">{([['feed','ให้อาหาร'],['wash','อาบน้ำ'],['play','เล่นด้วย'],['sleep','พาเข้านอน']] as [Care,string][]).map(([care,name])=><button key={care} type="button" onClick={()=>act({kind:'care',care})}>{name}</button>)}</div><p>ไม่หิวเพิ่มหรือเสียความสุขเมื่อไม่ได้เข้าเว็บ · ดูแลได้ฟรี</p></div>
 <button type="button" onClick={()=>{act({kind:'reset'});setSlot(0)}}>คืนบ้านเริ่มต้น</button><footer>ข้อมูลจำลองในหน่วยความจำเท่านั้น · รีเฟรชแล้วเริ่มใหม่ · ยังไม่มีการเยี่ยมบ้านออนไลน์</footer>
 </section>
}
