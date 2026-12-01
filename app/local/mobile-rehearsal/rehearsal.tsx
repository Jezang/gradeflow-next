'use client';
import {useEffect,useState} from 'react';
import ExamScoreEntry from '../../workspace/exam-score-entry';
import OnlineExamDemo from '../../staging/online-exam-demo/exam-demo';
export default function MobileRehearsal(){
 const [view,setView]=useState<'entry'|'exam'>('entry');
 const [hydrated,setHydrated]=useState(false);useEffect(()=>setHydrated(true),[]);
 return <div className="garden teacher-hub hybrid-workspace" data-mobile-ready={hydrated?"true":"false"}><main>
 <h1>Mobile rehearsal · synthetic only</h1>
 <div className="filters"><button onClick={()=>setView('entry')}>กรอกคะแนนทดลอง</button><button onClick={()=>setView('exam')}>สอบออนไลน์ทดลอง</button></div>
 {view==='entry'?<div className="teaching-grid sakura-scanner"><ExamScoreEntry people={[{id:'00001',name:'Synthetic One',no:1,previous:null},{id:'00002',name:'Synthetic Two',no:2,previous:{score:10,submitted:true,auditId:'synthetic',updatedAt:1}}]} max={20} title="สอบกลางภาค" scope="Synthetic course" blocked={false} onSave={async()=>{throw Error('Writes disabled in mobile rehearsal')}}/></div>:<OnlineExamDemo/>}
 </main></div>
}
