'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {doc,getDocFromServer,setDoc} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {contactChannels,contactHref,emptyContact,parseContact,type Contact,type Channel} from '../../lib/sakura-contact';
function ref(){return doc(firebaseServices().db,'publicSchoolContact','teacher')}
export function TeacherContact(){
 const [contact,setContact]=useState<Contact|null>(null);
 useEffect(()=>{let active=true;void (async()=>{try{const snap=await getDocFromServer(ref());if(active)setContact(parseContact(snap.data()))}catch{if(active)setContact(null)}})();return()=>{active=false}},[]);
 if(!contact||!contactChannels.some(({key})=>contact[key]))return null;
 return <section id="teacher-contact" className="hybrid-contact"><h2>ติดต่อคุณครู</h2>{contact.name&&<strong>{contact.name}</strong>}{contact.hours&&<p>{contact.hours}</p>}<div className="hybrid-contact-grid">{contactChannels.map(({key,label})=>{const href=contactHref(key,contact[key]);return href?<a key={key} href={href} {...(key==='line'||key==='form'?{target:'_blank',rel:'noopener noreferrer'}:{})}>{label} <span aria-hidden="true">↗</span></a>:null})}</div></section>
}
export function TeacherContactSettings(){
 const [value,setValue]=useState<Contact>(emptyContact),[enabled,setEnabled]=useState<Channel[]>([]),[state,setState]=useState<'loading'|'ready'|'error'>('loading'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{let active=true;void (async()=>{try{const snap=await getDocFromServer(ref());const data=snap.exists()?parseContact(snap.data()):emptyContact;if(!data)throw Error();if(active){setValue(data);setEnabled(contactChannels.filter(({key})=>!!data[key]).map(({key})=>key));setState('ready')}}catch{if(active)setState('error')}})();return()=>{active=false}},[]);
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(busy||state!=='ready')return;
 const next={...value,name:value.name.trim(),hours:value.hours.trim()};
 for(const {key} of contactChannels)next[key]=enabled.includes(key)?value[key].trim():'';
 if(!enabled.length){next.name='';next.hours=''}
 if(enabled.some(k=>!next[k])||!parseContact(next)){setNotice('ตรวจสอบข้อมูลและลิงก์ให้ถูกต้อง');return}
 if(!window.confirm('บันทึกช่องทางที่เลือกให้ผู้เข้าชมเว็บเห็นได้หรือไม่? ช่องที่ปิดจะถูกล้างจากข้อมูลสาธารณะ'))return;
 setBusy(true);setNotice('');try{await setDoc(ref(),next);setValue(next);setNotice('บันทึกแล้ว')}catch{setNotice('บันทึกไม่ได้ กรุณาตรวจสอบสิทธิ์และ Rules')}finally{setBusy(false)}}
 return <section className="panel hybrid-contact"><h2>ติดต่อคุณครู</h2><p>เลือกเผยแพร่เฉพาะช่องทางสำหรับงานสอน ข้อมูลที่เปิดใช้จะเป็นข้อมูลสาธารณะ</p>{state==='loading'?<p role="status">กำลังโหลด…</p>:state==='error'?<p role="alert">อ่านการตั้งค่าไม่ได้ ตรวจสอบ Rules หรือโหลดหน้าใหม่</p>:<form className="hybrid-contact-form" onSubmit={save}><fieldset disabled={busy}><label>ชื่อที่แสดง<input maxLength={100} value={value.name} onChange={e=>setValue(v=>({...v,name:e.target.value}))}/></label><label>เวลาติดต่อ<input maxLength={160} value={value.hours} onChange={e=>setValue(v=>({...v,hours:e.target.value}))}/></label>{contactChannels.map(({key,label,placeholder})=><div key={key}><label className="hybrid-contact-check"><input type="checkbox" checked={enabled.includes(key)} onChange={e=>setEnabled(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key))}/> เปิด {label}</label>{enabled.includes(key)&&<label>{label}<input required maxLength={key==='phone'?16:key==='email'?160:500} type={key==='email'?'email':key==='phone'?'tel':'url'} placeholder={placeholder} value={value[key]} onChange={e=>setValue(v=>({...v,[key]:e.target.value}))}/></label>}</div>)}<button type="submit" className="primary">{busy?'กำลังบันทึก…':'บันทึกช่องทางติดต่อ'}</button></fieldset></form>}{notice&&<p role="status">{notice}</p>}</section>
}
