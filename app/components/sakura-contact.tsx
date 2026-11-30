'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {firebaseServices} from '../../lib/firebase';
import {contactChannels,contactHref,emptyContact,parseContact,type Contact,type Channel} from '../../lib/sakura-contact';
const endpoint='/api/school-contact';
async function adminRequest(method:'POST'|'PUT',uid:string,body?:object,signal?:AbortSignal){
 const auth=firebaseServices().auth,user=auth.currentUser;
 if(!user||user.uid!==uid)throw Error('auth');
 const token=await user.getIdToken();if(auth.currentUser?.uid!==uid)throw Error('auth');
 const response=await fetch(endpoint,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000)});
 if(auth.currentUser?.uid!==uid)throw Error('auth');
 if(!response.ok)throw Error(String(response.status));return response.json();
}
function messageFor(error:unknown){
 const code=error instanceof Error?error.message:'';
 return code==='401'||code==='403'||code==='auth'?'ไม่มีสิทธิ์ผู้ดูแล หรือการเข้าสู่ระบบหมดอายุ':code==='409'?'มีการเปลี่ยนแปลงจากที่อื่น กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก':code==='400'?'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบช่องทางติดต่อ':'เชื่อมต่อการตั้งค่าไม่ได้ กรุณาลองใหม่';
}
export function TeacherContact(){
 const [contact,setContact]=useState<Contact|null>(null);
 useEffect(()=>{const controller=new AbortController();void(async()=>{try{const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});if(!response.ok)throw Error();const data=await response.json();if(!controller.signal.aborted)setContact(parseContact(data.contact))}catch{if(!controller.signal.aborted)setContact(null)}})();return()=>controller.abort()},[]);
 if(!contact||!contactChannels.some(({key})=>contact[key]))return null;
 return <section id="teacher-contact" className="hybrid-contact"><h2>ติดต่อคุณครู</h2>{contact.name&&<strong>{contact.name}</strong>}{contact.hours&&<p>{contact.hours}</p>}<div className="hybrid-contact-grid">{contactChannels.map(({key,label})=>{const href=contactHref(key,contact[key]);return href?<a key={key} href={href} {...(key==='line'||key==='form'?{target:'_blank',rel:'noopener noreferrer'}:{})}>{label} <span aria-hidden="true">↗</span></a>:null})}</div></section>
}
export function TeacherContactSettings({uid}:{uid:string}){
 const [value,setValue]=useState<Contact>(emptyContact),[enabled,setEnabled]=useState<Channel[]>([]),[state,setState]=useState<'loading'|'ready'|'error'>('loading'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[revision,setRevision]=useState<string|null>(null),[repair,setRepair]=useState(false),[reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{const controller=new AbortController();setState('loading');setNotice('');void(async()=>{try{const result=await adminRequest('POST',uid,undefined,controller.signal);const contact=parseContact(result.contact);if(!contact||typeof result.repairRequired!=='boolean'||!(result.revision===null||typeof result.revision==='string'))throw Error();if(!controller.signal.aborted){setValue(contact);setEnabled(contactChannels.filter(({key})=>!!contact[key]).map(({key})=>key));setRevision(result.revision);setRepair(result.repairRequired);setState('ready')}}catch(error){if(!controller.signal.aborted){setNotice(messageFor(error));setState('error')}}})();return()=>controller.abort()},[uid,reload]);
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(lock.current||state!=='ready')return;
 const next={...value,name:value.name.trim(),hours:value.hours.trim()};
 for(const {key} of contactChannels)next[key]=enabled.includes(key)?value[key].trim():'';
 if(!enabled.length){next.name='';next.hours=''}
 if(enabled.some(k=>!next[k])||!parseContact(next)){setNotice('ตรวจสอบข้อมูลและลิงก์ให้ถูกต้อง');return}
 if(!window.confirm(repair?'ข้อมูลเดิมมีรูปแบบไม่ถูกต้อง ต้องการแทนที่ด้วยช่องทางที่เลือกหรือไม่? ช่องที่เปิดจะเผยแพร่สาธารณะ':'บันทึกช่องทางที่เลือกให้ผู้เข้าชมเว็บเห็นได้หรือไม่? ช่องที่ปิดจะถูกล้างจากข้อมูลสาธารณะ'))return;
 lock.current=true;setBusy(true);setNotice('');
 try{await adminRequest('PUT',uid,{contact:next,revision,repair});setValue(next);setRepair(false);const fresh=await adminRequest('POST',uid);const saved=parseContact(fresh.contact);if(!saved||fresh.repairRequired||!(fresh.revision===null||typeof fresh.revision==='string'))throw Error();setValue(saved);setEnabled(contactChannels.filter(({key})=>!!saved[key]).map(({key})=>key));setRevision(fresh.revision);setNotice('บันทึกแล้ว · แสดงช่องทางที่เปิดใช้ในหน้านักเรียน')}
 catch(error){setNotice(messageFor(error));setState('error')}finally{lock.current=false;setBusy(false)}}
 return <section className="panel hybrid-contact"><h2>ติดต่อคุณครู</h2><p>เลือกเผยแพร่เฉพาะช่องทางสำหรับงานสอน ข้อมูลที่เปิดใช้จะเป็นข้อมูลสาธารณะ</p>{state==='loading'?<p role="status">กำลังโหลด…</p>:state==='error'?<><button type="button" disabled={busy} onClick={()=>setReload(v=>v+1)}>โหลดการตั้งค่าอีกครั้ง</button></>:<><button type="button" disabled={busy} onClick={()=>setReload(v=>v+1)}>โหลดข้อมูลล่าสุด</button>{repair&&<p role="alert">ข้อมูลเดิมไม่ตรงรูปแบบ ระบบยังไม่เผยแพร่หรือแก้ไขข้อมูลนั้น กรุณากรอกช่องทางใหม่และยืนยันก่อนแทนที่</p>}<form className="hybrid-contact-form" onSubmit={save}><fieldset disabled={busy}><label>ชื่อที่แสดง<input maxLength={100} value={value.name} onChange={e=>setValue(v=>({...v,name:e.target.value}))}/></label><label>เวลาติดต่อ<input maxLength={160} value={value.hours} onChange={e=>setValue(v=>({...v,hours:e.target.value}))}/></label>{contactChannels.map(({key,label,placeholder})=><div key={key}><label className="hybrid-contact-check"><input type="checkbox" checked={enabled.includes(key)} onChange={e=>setEnabled(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key))}/> เปิด {label}</label>{enabled.includes(key)&&<label>{label}<input required maxLength={key==='phone'?16:key==='email'?160:500} type={key==='email'?'email':key==='phone'?'tel':'url'} placeholder={placeholder} value={value[key]} onChange={e=>setValue(v=>({...v,[key]:e.target.value}))}/></label>}</div>)}<button type="submit" className="primary">{busy?'กำลังบันทึก…':'บันทึกช่องทางติดต่อ'}</button></fieldset></form></>}{notice&&<p role="status">{notice}</p>}</section>
}
