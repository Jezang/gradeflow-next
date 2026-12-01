'use client';
import {useEffect,useState} from 'react';
import ExamScoreEntry from '../../workspace/exam-score-entry';
import OnlineExamDemo from '../../staging/online-exam-demo/exam-demo';
import ExamManager from '../../staging/exam-manager/exam-manager';
import ExamMonitor from '../../staging/exam-monitor/exam-monitor';
import '../../staging/exam-monitor/exam-monitor.css';
import ExamResultCenter from '../../staging/exam-results/exam-results';
export default function MobileRehearsal(){
 const [view,setView]=useState<'entry'|'exam'|'manager'|'monitor'|'results'>('entry');
 const [hydrated,setHydrated]=useState(false);useEffect(()=>setHydrated(true),[]);
 return <div className="garden teacher-hub hybrid-workspace" data-mobile-ready={hydrated?"true":"false"}>
 <h1>Mobile rehearsal · synthetic only</h1>
 <div className="filters"><button onClick={()=>setView('entry')}>กรอกคะแนนทดลอง</button><button onClick={()=>setView('exam')}>สอบออนไลน์ทดลอง</button><button onClick={()=>setView('manager')}>จัดข้อสอบทดลอง</button><button onClick={()=>setView('monitor')}>ติดตามสอบทดลอง</button><button onClick={()=>setView('results')}>ผลสอบทดลอง</button></div>
 {view==='entry'?<div className="teaching-grid sakura-scanner"><ExamScoreEntry people={[{id:'00001',name:'Synthetic One',no:1,previous:null},{id:'00002',name:'Synthetic Two',no:2,previous:{score:10,submitted:true,auditId:'synthetic',updatedAt:1}}]} max={20} title="สอบกลางภาค" scope="Synthetic course" blocked={false} onSave={async()=>{throw Error('Writes disabled in mobile rehearsal')}}/></div>:view==='exam'?<OnlineExamDemo/>:view==='manager'?<ExamManager/>:view==='monitor'?<ExamMonitor/>:<ExamResultCenter/>}
 </div>
}
