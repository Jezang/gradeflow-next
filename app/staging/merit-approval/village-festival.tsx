'use client';
import {useState,type ReactNode} from 'react';
import type {VillageFestivalId} from '../../../lib/sakura-village';

const FESTIVALS=[
 {id:'sakura',name:'Sakura Spring',description:'ดอกซากุระบานและกลีบดอกไม้'},
 {id:'christmas',name:'Christmas Village',description:'ต้นสน ของขวัญ และหิมะ'},
 {id:'halloween',name:'Halloween Night',description:'ฟักทองน่ารักและแสงจันทร์'},
 {id:'magic',name:'Magic Academy',description:'ดาวเวทมนตร์และปราสาทในฝัน'}
] as const;
type Festival=typeof FESTIVALS[number]['id'];
function FestivalArt({festival}:{festival:Festival}){
 return <svg viewBox="0 0 320 92" className="festival-art" aria-hidden="true" fill="none">
 <path d="M0 75Q80 46 160 70T320 64V92H0z" fill="currentColor" opacity=".14"/>
 {festival==='sakura'?<>{[40,280].map(x=><g key={x} transform={'translate('+x+' 0)'}><path d="M0 82V33m0 27-18-17m18 13 17-19" stroke="#ab8875" strokeWidth="6" strokeLinecap="round"/><circle cx="-18" cy="35" r="20" fill="#f6c4d9"/><circle cx="19" cy="33" r="22" fill="#edb3d0"/><circle cy="21" r="24" fill="#f4cedf"/></g>)}<path d="M120 79q40-28 80 0" stroke="#e1b7bd" strokeWidth="6" strokeLinecap="round"/><circle cx="160" cy="24" r="14" fill="#fae4aa"/></>:festival==='christmas'?<>{[39,281].map(x=><g key={x} transform={'translate('+x+' 0)'}><rect x="-4" y="64" width="8" height="19" rx="2" fill="#b18b76"/><path d="M0 12-25 43h12l-23 27h72L13 43h12z" fill="#9bc6ae" stroke="#729c8a" strokeWidth="1.5"/><path d="M0 9-5 17h10z" fill="#f7d887"/><circle cx="-13" cy="47" r="4" fill="#efb4cb"/><circle cx="13" cy="58" r="4" fill="#ffe3a6"/></g>)}<rect x="136" y="54" width="23" height="24" rx="3" fill="#ecb1c8"/><rect x="164" y="62" width="20" height="16" rx="3" fill="#b5d4bd"/><path d="M148 54v24m-12-12h23m15-4v16" stroke="#fff2dd" strokeWidth="3"/><circle cx="160" cy="24" r="14" fill="#f7f4ff"/></>:festival==='halloween'?<>{[43,277].map(x=><g key={x} transform={'translate('+x+' 0)'}><path d="M0 49V34l8-5" stroke="#93ab80" strokeWidth="5" strokeLinecap="round"/><ellipse cy="64" rx="26" ry="19" fill="#f0bb91" stroke="#c18b78"/><ellipse cy="64" rx="13" ry="19" fill="#f7c7a3" stroke="#c18b78"/><path d="m-13 59 5-7 5 7m6 0 5-7 5 7m-21 11q8 6 16 0" fill="none" stroke="#9e7584" strokeWidth="2.5" strokeLinecap="round"/></g>)}<path d="M169 8a21 21 0 1 0 12 35 22 22 0 0 1-12-35z" fill="#ffdda0"/><path d="m112 35 5 5 5-5m76 5 5 5 5-5" stroke="#b3a0ce" strokeWidth="3" strokeLinecap="round"/></>:<>{[40,280].map(x=><g key={x} transform={'translate('+x+' 0)'}><rect x="-15" y="45" width="30" height="36" rx="4" fill="#e6daf5" stroke="#bca3d7"/><path d="M-22 47 0 12l22 35z" fill="#c1a7e7" stroke="#a88bd2"/><rect x="-6" y="61" width="12" height="20" rx="6" fill="#ba9de1"/><circle cy="35" r="4" fill="#f9de91"/></g>)}<path d="M160 8l6 15 16 1-12 10 4 16-14-9-14 9 4-16-12-10 16-1z" fill="#f8d994" stroke="#d4b66c"/><path d="M118 72q42-35 84 0" stroke="#b8a4df" strokeWidth="5" strokeLinecap="round" strokeDasharray="3 8"/></>}
 </svg>
}
function Particles({festival}:{festival:Festival}){
 return <div className={'festival-particles festival-particles-'+festival} aria-hidden="true">{Array.from({length:8},(_,i)=><span className="festival-particle" key={i} style={{left:(7+i*12)+'%',top:((i*17)%82)+'%',animationDelay:(-i*.7)+'s'}}/>)}</div>
}
export default function VillageFestival({children,assigned}:{children:ReactNode;assigned:VillageFestivalId|null}){
 const [personal,setFestival]=useState<Festival>('sakura'),[motion,setMotion]=useState(false);
 const festival=assigned??personal;
 const entry=FESTIVALS.find(f=>f.id===festival)!;
 return <section className="village-festival" aria-label="เทศกาลหมู่บ้าน">
 <div className="festival-settings"><label>เทศกาลหมู่บ้าน<select aria-label="เทศกาลหมู่บ้าน" disabled={assigned!==null} value={festival} onChange={e=>{const value=FESTIVALS.find(f=>f.id===e.target.value);if(value)setFestival(value.id)}}>{FESTIVALS.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label className="village-opt"><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/> เปิดแอนิเมชันเทศกาล</label></div>
 <div className={'festival-scene festival-'+festival} data-festival={festival} data-motion={motion?'on':'off'}><div className="festival-banner"><h4>{entry.name}</h4><p>{entry.description}</p><FestivalArt festival={festival}/></div>{children}<Particles festival={festival}/></div>
 <p>ทดลองเปลี่ยนบรรยากาศได้ฟรีทุกเทศกาล ไม่ใช้ Petals · ไม่เปลี่ยนบ้านหรือคะแนน · ระบบเคารพการตั้งค่าลดการเคลื่อนไหวของอุปกรณ์</p></section>
}
