'use client';
import {useState} from 'react';
import {WeightedGradePreview} from '../../workspace/gradebook-previews';
import AcademicBridge from '../../workspace/academic-bridge';
import {EvolutionThemePicker,useEvolutionTheme} from '../../components/evolution-ui';
import {summarizeWeightedGrades,type GradeWork} from '../../../lib/weighted-grade-preview';
import {TOTAL_ROUNDING_DEFAULT} from '../../../lib/term-total-preview';

const scope={course:'synthetic-demo',term:'DEMO',room:'DEMO',subject:'DEMO'};
const students=[{id:'00001',name:'นักเรียนจำลอง 1'},{id:'00002',name:'นักเรียนจำลอง 2'},{id:'00003',name:'นักเรียนจำลอง 3'}];
const weights=[30,20,30,20];
const works:GradeWork[]=['เก็บก่อนกลางภาค','สอบกลางภาค','เก็บหลังกลางภาค','สอบปลายภาค'].map((title,i)=>({
 id:'demo-work-'+(i+1),title,maxScore:weights[i],
 scores:new Map<string,number>([['00001',[28,18,25,17][i]],['00002',0],...(i===3?[]:[['00003',[24,15,29,20][i]] as [string,number]])])
}));
const rows=summarizeWeightedGrades(students,works,weights.map((weight,i)=>({weight,workIds:[works[i].id]})))!;
export default function AcademicDemo(){
 const {theme,chooseTheme,motion,chooseMotion}=useEvolutionTheme('gradeflow-academic-demo-theme');
 const [view,setView]=useState<'gradebook'|'bridge'>('bridge');
 return <div className={'garden teacher-hub hybrid-workspace '+theme}><main>
  <header className="hub-topbar"><div><small>STAGING ONLY · SYNTHETIC DATA</small><h1>ห้องทดลองวิชาการ Sakura</h1></div></header>
  <section className="panel"><p role="status">ข้อมูลจำลอง 3 คนเท่านั้น · ไม่เข้าสู่ระบบ ไม่อ่านหรือเขียน Firebase ไม่ส่งข้อมูลไป SGS · รีเฟรชแล้วฉบับร่างในหน้านี้จะหาย</p>
   <EvolutionThemePicker theme={theme} onTheme={chooseTheme} motion={motion} onMotion={chooseMotion}/>
   <div className="filters" role="group" aria-label="เลือกหน้าทดลอง"><button type="button" aria-pressed={view==='bridge'} onClick={()=>setView('bridge')}>เครื่องมือ ปพ.5 / SGS</button><button type="button" aria-pressed={view==='gradebook'} onClick={()=>setView('gradebook')}>ตั้งค่าคะแนนและจัดหมวดงาน</button></div>
  </section>
  <div className="academic-view" hidden={view!=='bridge'}><AcademicBridge scope={scope} rows={rows} bonusEnabled={false} bonuses={{}} policy={TOTAL_ROUNDING_DEFAULT} criteria="80,75,70,65,60,55,50"/></div>
  <div className="academic-view" hidden={view!=='gradebook'}><section className="panel"><p>จัดงานจำลองทั้ง 4 งานให้ตรงหมวด 30/20/30/20 เพื่อทดสอบตารางคะแนนและคะแนนเสริม</p><WeightedGradePreview scope={scope} students={students} works={works}/></section></div>
 </main></div>
}
