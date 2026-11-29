import type {Firestore, Transaction} from 'firebase-admin/firestore';
import {summarize,rate,place,type Course} from './ranking.ts';

type PodiumEntry = {rank:number;percent:number;own:boolean};
type Board = {rank:number|null;podium:PodiumEntry[];reason?:'empty'|'scope'|'limit'|'room'};
type Hall = {room:Board;overall:Board};
const unavailable = (reason:NonNullable<Board['reason']>):Board => ({rank:null,podium:[],reason});
export function staffHallBoard(courses:Course[],studentId:string):Board {
  const rows=summarize(courses).students;
  const own=rows.findIndex(row=>row.id===studentId);
  if(own<0) return unavailable('empty');
  return {rank:place(rows,own),podium:rows.slice(0,3).map((row,index)=>({
    rank:place(rows,index),percent:Math.round(rate(row)*1000)/10,own:row.id===studentId
  }))};
}

// Match the existing teacher Hall of Fame: current active course, roster and work;
// not historical membership. Never return peer names, identifiers or grades.
// Bounded on-demand reads, no persistent cache, writes or additional indexes.
export async function readStaffHall(db:Firestore,tx:Transaction,studentId:string,termId:string):Promise<Hall> {
  const choices=await tx.get(db.collection('teachingAssignments').where('termId','==',termId).limit(501));
  if(choices.size>500) return {room:unavailable('scope'),overall:unavailable('scope')};
  const active=choices.docs.filter(d=>d.get('active')===true);
  if(!active.length) return {room:unavailable('empty'),overall:unavailable('empty')};
  const ownRooms=new Set<string>();
  for(let i=0;i<active.length;i+=25) {
    const chunk=active.slice(i,i+25);
    const roster=await tx.getAll(...chunk.map(c=>c.ref.collection('roster').doc(studentId)));
    roster.forEach((r,j)=>{if(r.get('active')===true){const room=chunk[j].get('roomId');if(typeof room==='string'&&room)ownRooms.add(room);}});
  }
  const roomId=ownRooms.size===1?[...ownRooms][0]:null;
  const roomCourses=roomId?active.filter(c=>c.get('roomId')===roomId):[];
  let reads=choices.size+active.length;
  const cache=new Map<string,Course>();
  async function board(targets:typeof active):Promise<Board>{
    if(!targets.length)return unavailable('empty');
    if(targets.length>20)return unavailable('scope');
    for(const c of targets){
      if(cache.has(c.id))continue;
      if(reads>=4000)return unavailable('limit');
      const [roster,works]=await Promise.all([tx.get(c.ref.collection('roster').limit(501)),tx.get(c.ref.collection('work').limit(101))]);
      reads+=roster.size+works.size;
      if(roster.size>500||works.size>100||reads>4000)return unavailable('limit');
      const students=roster.docs.filter(d=>d.get('active')===true).map(d=>({id:d.id,name:String(d.get('name'))}));
      const work:Course['work']=[];
      const activeWorks=works.docs.filter(d=>d.get('active')===true);
      for(let i=0;i<activeWorks.length;){
        if(reads>=4000)return unavailable('limit');
        // Reserve the maximum possible reads before issuing parallel queries.
        // Near the cap, fall back to one query with the original remaining limit.
        const count=Math.min(4,activeWorks.length-i,Math.max(1,Math.floor((4001-reads)/501)));
        const batch=activeWorks.slice(i,i+count);
        const cap=Math.min(501,4001-reads);
        const snapshots=await Promise.all(batch.map(w=>tx.get(w.ref.collection('submissions').limit(cap))));
        reads+=snapshots.reduce((sum,s)=>sum+s.size,0);
        if(reads>4000||snapshots.some(s=>s.size>500))return unavailable('limit');
        for(const [index,w] of batch.entries()){
          const subs=snapshots[index];
          const max=Number(w.get('maxScore'));
          if(!Number.isFinite(max)||max<=0)throw Error('Invalid maximum score');
          work.push({id:w.id,maxScore:max,submissions:subs.docs.map(d=>({id:d.id,submitted:d.get('submitted')===true,score:typeof d.get('score')==='number'?d.get('score'):null}))});
        }
        i+=batch.length;
      }
      cache.set(c.id,{id:c.id,roomId:String(c.get('roomId')),students,work});
    }
    return staffHallBoard(targets.map(c=>cache.get(c.id)!),studentId);
  }
  // Complete the room board first; use the same loaded courses for the overall board.
  const room=roomId?await board(roomCourses):unavailable('room');
  const overall=await board(active);
  return {room,overall};
}
