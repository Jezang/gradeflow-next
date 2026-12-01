'use client';
import {useState} from 'react';
import {DAILY_MISSIONS,DEMO_DAYS,DEMO_QUEST,questAggregate,personalYearbook,type DemoDay} from '../../lib/sakura-quests';
import {passportBadges} from '../../lib/sakura-garden';
import type {WorldState} from '../../lib/student-world-demo';
import {AvatarScene} from './avatar-studio';
import {GardenScene} from './garden-passport';
export function DailyQuestDemo({state,onClaim}:{state:WorldState;onClaim:(day:string,id:string)=>void}){
 const [day,setDay]=useState<DemoDay>(DEMO_DAYS[0]);
 const count=state.dailyClaims.filter(c=>c.day===day).length;
 const quest=questAggregate(DEMO_QUEST.completed,DEMO_QUEST.total);
 return <section><h3>Daily Mission</h3><p>ทดลองภารกิจใน 3 วันสมมติ · ไม่ใช่วันที่จากเซิร์ฟเวอร์ · ไม่ต้องรักษาสตรีก ไม่มีหักแต้มถ้าพลาดวัน</p><label>วันจำลอง<select value={day} onChange={e=>{const d=DEMO_DAYS.find(v=>v===e.target.value);if(d)setDay(d)}}>{DEMO_DAYS.map(d=><option key={d} value={d}>{d}</option>)}</select></label><p>{count}/{DAILY_MISSIONS.length} ภารกิจ</p>{DAILY_MISSIONS.map(m=>{const done=state.dailyClaims.some(c=>c.day===day&&c.mission===m.id);return <div className="world-demo-item" key={m.id}><span>{m.label}<small>+{m.coin} Coin · +{m.xp} XP</small></span><button type="button" disabled={done} onClick={()=>onClaim(day,m.id)}>{done?'รับแล้ว':'ทดลองรับ'}</button></div>})}
 <h3>Classroom Quest</h3><p>{DEMO_QUEST.title} · {DEMO_QUEST.description}</p>{quest&&<><progress value={quest.progress} max={100} aria-label="ช่วงความก้าวหน้าภารกิจห้องสมมติ"/><p>{quest.band==='complete'?'ถึงเป้าหมายแล้ว':quest.band==='near'?'ใกล้เป้าหมาย':quest.band==='half'?'ผ่านครึ่งทาง':quest.band==='growing'?'กำลังเติบโต':'เริ่มต้น'}</p></>}<small>ข้อมูลห้องสมมติเท่านั้น · แสดงช่วงความก้าวหน้า ไม่แสดงรายชื่อ จำนวนผู้ไม่ส่งงาน หรือสถานะรายบุคคล</small></section>;
}
export function YearbookDemo({state}:{state:WorldState}){
 const y=personalYearbook(state),badges=passportBadges(state).filter(b=>b.earned);
 return <section><h3>Sakura Yearbook · บันทึกการเติบโตของฉัน</h3><p>สมุดความทรงจำตัวอย่างจากกิจกรรมในหน้านี้ ไม่ใช่ข้อมูลผลการเรียนจริงหรือหนังสือรุ่นรวมรายชื่อ</p><AvatarScene config={state.avatar}/><GardenScene state={state}/><div className="world-demo-stats"><strong>Lv. {y.level}</strong><span>{y.xp} XP</span><span>{y.activities} กิจกรรม</span><span>{y.days} วันจำลอง</span><span>{y.items} ไอเทม</span></div><h4>ตราที่ได้รับ</h4>{badges.length?badges.map(b=><div className="world-demo-item" key={b.id}>{b.label}</div>):<p>เริ่มทดลองทำภารกิจเพื่อสะสมความทรงจำ</p>}<small>ไม่มีชื่อ รหัสนักเรียน ผลสอบ หรือข้อมูลของเพื่อน · ไม่บันทึกหรือเผยแพร่อัตโนมัติ</small></section>;
}
