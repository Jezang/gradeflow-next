'use client';

import {useEffect,useState} from 'react';
import {collection,getDocsFromServer,limit,orderBy,query,type DocumentData} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';

type Entry={id:string;data:DocumentData};
type HistoryState={status:'loading'|'error'}|{status:'ready';entries:Entry[]};

function scoreLabel(submitted:boolean, score:number|null) {
 if (!submitted) return 'ยังไม่ส่ง';
 return score===null ? 'ส่งแล้ว รอคะแนน' : `${score} คะแนน`;
}

export default function ScoreHistory({course,task,student,onClose}:{
 course:string; task:string; student:string; onClose:()=>void;
}) {
 const [history,setHistory]=useState<HistoryState>({status:'loading'});
 const [attempt,setAttempt]=useState(0);

 useEffect(()=>{
  let active=true;
  const entries=collection(firebaseServices().db,'teachingAssignments',course,'work',task,'submissions',student,'history');
  void getDocsFromServer(query(entries,orderBy('at','desc'),limit(30))).then(snapshot=>{
   if (!active) return;
   if (snapshot.metadata.hasPendingWrites) {
    setHistory({status:'error'});
    return;
   }
   setHistory({status:'ready',entries:snapshot.docs.map(entry=>({id:entry.id,data:entry.data()}))});
  }).catch(()=>{
   if (active) setHistory({status:'error'});
  });
  return ()=>{active=false};
 },[course,task,student,attempt]);

 return <section className="panel" aria-label="ประวัติการแก้ไขคะแนน">
  <h3>ประวัติการแก้ไขคะแนน · {student}</h3>
  <button type="button" onClick={onClose}>ปิดประวัติ</button>
  {history.status==='loading'&&<p role="status">กำลังโหลดประวัติ…</p>}
  {history.status==='error'&&<>
   <p role="alert">อ่านประวัติจากเซิร์ฟเวอร์ไม่ได้</p>
   <button type="button" onClick={()=>{setHistory({status:'loading'});setAttempt(value=>value+1)}}>ลองอีกครั้ง</button>
  </>}
  {history.status==='ready'&&(history.entries.length===0?<p>ยังไม่มีประวัติการแก้ไข</p>:<>
   <p>แสดงการแก้ไขล่าสุดสูงสุด 30 รายการ</p>
   <ol>{history.entries.map(({id,data})=><li key={id}>
    {scoreLabel(data.beforeSubmitted,data.beforeScore)} → {scoreLabel(data.afterSubmitted,data.afterScore)}
    <br/><small>{data.at?.toDate?.().toLocaleString('th-TH')} · บัญชีผู้แก้ไข {data.actor}</small>
   </li>)}</ol>
  </>)}
 </section>;
}
