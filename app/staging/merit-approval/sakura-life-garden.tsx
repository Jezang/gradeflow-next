'use client';
import {useState} from 'react';
import {SEEDS,changeGarden,type Gardens,type Plant,type Seed} from '../../../lib/sakura-life-garden';
export function Bloom({plant}:{plant:Plant|null}){
 const seed=SEEDS.find(s=>s.id===plant?.seed),growth=plant?.growth??0;
 return <svg viewBox="0 0 100 100" className="garden-bloom" aria-hidden="true"><ellipse cx="50" cy="83" rx="36" ry="10" fill="#d4c0a5"/><path d="M24 70h52l-9 21H33z" fill="#eac2ac" stroke="#aa8c85" strokeWidth="2"/>{plant&&<>{growth===0?<ellipse cx="50" cy="72" rx="5" ry="3" fill="#947854"/>:<><path d={'M50 72V'+(growth===1?52:34)} stroke="#82a67c" strokeWidth="4" strokeLinecap="round"/><path d="M50 60q-18-16-22-3 8 9 22 3m0-5q18-18 24-5-8 12-24 5" fill="#afd1a3"/>{growth===2?<circle cx="50" cy="30" r="9" fill={seed?.color}/>:growth===3?<>{[0,72,144,216,288].map(a=><ellipse key={a} cx="50" cy="16" rx="10" ry="14" fill={seed?.color} transform={'rotate('+a+' 50 30)'}/>)}<circle cx="50" cy="30" r="8" fill="#f8d68a"/></>:null}</>}</>}</svg>
}
export default function SakuraLifeGarden({student,state,setState}:{student:string;state:Gardens;setState:(fn:(old:Gardens)=>Gardens)=>void}){
 const [seed,setSeed]=useState<Seed>('sakura');
 const garden=state[student],act=(action:Parameters<typeof changeGarden>[2])=>setState(old=>changeGarden(old,student,action));
 return <section className="life-garden" aria-label="สวนซากุระส่วนตัว"><h3>Sakura Garden · สวนของฉัน</h3><p>ปลูกดอกไม้และสะสมดอกไม้ฟรี · รดน้ำ 3 ครั้งในแบบจำลอง · ไม่เหี่ยวเมื่อไม่ได้เข้าเว็บ</p>
 <label>เลือกเมล็ดพันธุ์<select value={seed} onChange={e=>setSeed(e.target.value as Seed)}>{SEEDS.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <div className="life-garden-plots">{garden.plots.map((plant,i)=><article className="life-garden-plot" key={i} aria-label={'แปลง '+(i+1)}><Bloom plant={plant}/><strong>{'แปลง '+(i+1)}</strong><small>{plant?SEEDS.find(s=>s.id===plant.seed)?.name:'ว่าง'}</small>{plant?<><progress aria-label={'การเติบโตแปลง '+(i+1)} value={plant.growth} max={3}/><small>{plant.growth}/3</small><button type="button" disabled={plant.growth===3} onClick={()=>act({kind:'water',plot:i})}>รดน้ำ</button><button type="button" disabled={plant.growth!==3} onClick={()=>act({kind:'harvest',plot:i})}>เก็บดอกไม้</button><button type="button" onClick={()=>act({kind:'clear',plot:i})}>ล้างแปลง</button></>:<button type="button" onClick={()=>act({kind:'plant',plot:i,seed})}>ปลูกเมล็ด</button>}</article>)}</div>
 <h4>สมุดสะสมดอกไม้ {garden.collection.length}/{SEEDS.length}</h4><div className="life-flower-collection">{SEEDS.map(s=><div key={s.id} className={garden.collection.includes(s.id)?'collected':''}><span style={{background:s.color}}/><small>{s.name} · {garden.collection.includes(s.id)?'สะสมแล้ว':'ยังไม่ได้สะสม'}</small></div>)}</div><p>ดอกไม้ไม่มีมูลค่าเป็นคะแนนหรือ Petals และไม่ต้องเข้าเว็บทุกวัน</p></section>
}
