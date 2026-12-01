'use client';
import {useState} from 'react';
import {WeightedGradePreview} from '../../workspace/gradebook-previews';
import AcademicBridge from '../../workspace/academic-bridge';
import {EvolutionThemePicker,EvolutionMascot,useEvolutionTheme} from '../../components/evolution-ui';
import {summarizeWeightedGrades,type GradeWork} from '../../../lib/weighted-grade-preview';
import {TOTAL_ROUNDING_DEFAULT} from '../../../lib/term-total-preview';
import {THEMES} from '../../../lib/evolution-ui';
import './academic-demo.css';

const scope={course:'synthetic-demo',term:'DEMO',room:'DEMO',subject:'DEMO'};
const students=[{id:'00001',name:'นักเรียนจำลอง 1'},{id:'00002',name:'นักเรียนจำลอง 2'},{id:'00003',name:'นักเรียนจำลอง 3'}];
const weights=[30,20,30,20];
const works:GradeWork[]=['เก็บก่อนกลางภาค','สอบกลางภาค','เก็บหลังกลางภาค','สอบปลายภาค'].map((title,i)=>({
 id:'demo-work-'+(i+1),title,maxScore:weights[i],
 scores:new Map<string,number>([['00001',[28,18,25,17][i]],['00002',0],...(i===3?[]:[['00003',[24,15,29,20][i]] as [string,number]])])
}));
const rows=summarizeWeightedGrades(students,works,weights.map((weight,i)=>({weight,workIds:[works[i].id]})))!;
function DemoIcon({name}:{name:'book'|'chart'|'settings'|'shield'|'sparkle'}){
 return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name==='book'?<><path d="M12 5c-3-2-7-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-3-1-7-1-10 1Z"/><path d="M12 5v15M5 8h4m-4 4h4m6-4h4m-4 4h4"/></>:name==='chart'?<><path d="M4 3v17h17M8 16v-4m5 4V8m5 8V5"/><path d="m7 8 5-4 5 1 4-3"/></>:name==='settings'?<><circle cx="12" cy="12" r="3"/><path d="m10 3 4 0 1 3 3 1 3 0 1 4-3 2-1 3 1 3-3 2-3-2-3 0-3 2-3-2 1-3-1-3-3-2 1-4 3 0 3-1Z"/></>:name==='shield'?<><path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6Z"/><path d="m8 12 3 3 5-6"/></>:<><path d="M12 2 14.5 9.5 22 12 14.5 14.5 12 22 9.5 14.5 2 12 9.5 9.5Z"/><path d="M20 2v4m-2-2h4"/></>}</svg>
}
export default function AcademicDemo({emulatorPersistence=false}:{emulatorPersistence?:boolean}){
 const {theme,chooseTheme,motion,chooseMotion}=useEvolutionTheme('gradeflow-academic-demo-theme');
 const [view,setView]=useState<'gradebook'|'bridge'>('bridge');
 const ready=rows.filter(r=>r.percent!==null).length;
 return <div className={'garden teacher-hub hybrid-workspace academic-demo '+theme}><main className="demo-main">
  <header className="demo-brandbar"><div className="demo-brand"><span className="demo-mark"><DemoIcon name="sparkle"/></span><div><strong>GradeFlow</strong><small>ACADEMIC STUDIO</small></div></div><span className="demo-stage">{emulatorPersistence?'EMULATOR':'DEMO'}</span></header>
  <section className="demo-hero">
   <div className="demo-hero-copy"><small>{THEMES.find(t=>t.id===theme)?.label??'Sakura Light'}</small><h1>ห้องเรียนวิชาการ</h1><p>จัดคะแนน ประเมินผล และเตรียม SGS</p></div>
   <div className="demo-hero-art"><span className="demo-orbit"/><span className="demo-orbit second"/><span className="demo-star one">✧</span><span className="demo-star two">✦</span><EvolutionMascot theme={theme} motion={motion}/></div>
  </section>
  <div className="demo-metrics" aria-label="ภาพรวมข้อมูลจำลอง">
   <div><small>นักเรียน</small><strong>{students.length}<span> คน</span></strong></div>
   <div><small>รายการคะแนน</small><strong>{works.length}<span> งาน</span></strong></div>
   <div><small>คะแนนครบ</small><strong>{ready}<span>/{students.length}</span></strong></div>
  </div>
  <div className="demo-tools">
   <div className="demo-notice"><DemoIcon name="shield"/><span><strong>พื้นที่ทดลอง</strong><small>{emulatorPersistence?'ข้อมูลจำลอง · บันทึกเฉพาะ Firebase Emulator':'ข้อมูลจำลอง · ไม่บันทึก Firebase หรือ SGS'}</small></span></div>
   <details className="demo-preferences"><summary aria-label="ตั้งค่าธีม"><DemoIcon name="settings"/><span>ธีม</span></summary><div className="demo-preferences-panel"><EvolutionThemePicker theme={theme} onTheme={chooseTheme} motion={motion} onMotion={chooseMotion}/></div></details>
  </div>
  <div className="demo-section-heading"><h2>เครื่องมือวิชาการ</h2><small>เลือกงานที่ต้องการ</small></div>
  <div className="demo-nav" role="group" aria-label="เลือกหน้าทดลอง">
   <button type="button" aria-pressed={view==='bridge'} onClick={()=>setView('bridge')}><span className="demo-nav-icon"><DemoIcon name="book"/></span><span><strong>ปพ.5 / SGS</strong><small>ประเมินและส่งออก</small></span></button>
   <button type="button" aria-pressed={view==='gradebook'} onClick={()=>setView('gradebook')}><span className="demo-nav-icon"><DemoIcon name="chart"/></span><span><strong>จัดการคะแนน</strong><small>หมวดงานและเกรด</small></span></button>
  </div>
  <div className="academic-view" hidden={view!=='bridge'}><AcademicBridge scope={scope} rows={rows} bonusEnabled={false} bonuses={{}} policy={TOTAL_ROUNDING_DEFAULT} criteria="80,75,70,65,60,55,50"/></div>
  <div className="academic-view" hidden={view!=='gradebook'}><section className="panel demo-grade-panel"><p className="demo-instruction">จัดงานจำลองทั้ง 4 งานให้ตรงหมวด 30 / 20 / 30 / 20 เพื่อทดสอบตารางคะแนน</p><WeightedGradePreview scope={scope} students={students} works={works}/></section></div>
  <footer className="demo-footer">Sakura Academic Studio · {emulatorPersistence?'ทดสอบการบันทึกใน Emulator เท่านั้น':'ฉบับร่างในห้องทดลองจะหายเมื่อรีเฟรช'}</footer>
 </main></div>
}
