'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {shareSpec,type ShareFormat,type ShareKind} from '../../lib/sakura-share';
import {renderSharePng} from '../../lib/sakura-share-canvas';
export function ChampionArt(){return <svg className="sakura-share-champion" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="89" fill="#efdafa"/><path d="M60 39h27l13 48-29-10zM140 39h-27l-13 48 29-10z" fill="#a995cb"/><circle cx="100" cy="110" r="43" fill="#efcb78" stroke="#b18d51" strokeWidth="3"/><circle cx="100" cy="110" r="34" fill="none" stroke="#fff5d0" strokeWidth="3"/><path d="m100 86 7 16 17 2-13 12 4 17-15-9-15 9 4-17-13-12 17-2z" fill="#fff9e4"/><path d="m42 94 4 9 10 2-8 7 2 10-8-6-8 6 2-10-8-7 10-2zM158 70l4 9 10 2-8 7 2 10-8-6-8 6 2-10-8-7 10-2z" fill="#e8b6cf"/></svg>}
function previewDataUrl(blob:Blob):Promise<string>{
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>typeof reader.result==='string'&&reader.result.startsWith('data:image/png;base64,')?resolve(reader.result):reject(Error('Invalid PNG preview'));reader.onerror=()=>reject(Error('Cannot read PNG'));reader.readAsDataURL(blob)});
}
export default function ShareStudio({kind,children}:{kind:ShareKind;children?:ReactNode}){
 const [format,setFormat]=useState<ShareFormat>('story'),[result,setResult]=useState<{blob:Blob;url:string;preview:string;filename:string}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const root=useRef<HTMLDivElement>(null),revision=useRef(0),lock=useRef(false);
 useEffect(()=>()=>{revision.current++;},[]);
 useEffect(()=>()=>{if(result)URL.revokeObjectURL(result.url)},[result]);
 async function generate(){
  if(lock.current||!root.current)return;lock.current=true;setBusy(true);setMessage('');setResult(null);const id=++revision.current;
  try{const blob=await renderSharePng(root.current,kind,format),preview=await previewDataUrl(blob);if(id!==revision.current)return;setResult({blob,url:URL.createObjectURL(blob),preview,filename:shareSpec(kind,format).filename});setMessage('สร้างภาพ PNG แล้ว · ตรวจภาพก่อนแชร์')}
  catch{if(id===revision.current)setMessage('สร้างภาพไม่ได้ กรุณาลองใหม่หรือใช้เบราว์เซอร์อื่น')}
  finally{lock.current=false;if(id===revision.current)setBusy(false)}
 }
 async function share(){
  if(!result)return;
  try{const file=new File([result.blob],result.filename,{type:'image/png'});if(!navigator.share||!navigator.canShare?.({files:[file]})){setMessage('อุปกรณ์นี้ไม่รองรับแชร์ไฟล์โดยตรง ใช้ปุ่มบันทึก PNG แล้วเลือกภาพใน Instagram');return}await navigator.share({files:[file],title:'Sakura Evolution'});setMessage('เปิดเมนูแชร์แล้ว')}
  catch(e){setMessage(e instanceof DOMException&&e.name==='AbortError'?'ยกเลิกการแชร์แล้ว':'แชร์ไม่ได้ ใช้ปุ่มบันทึก PNG แทน')}
 }
 const spec=shareSpec(kind,format);
 return <details className="avatar-studio"><summary>Share Studio · {spec.title}</summary><p>สร้างภาพตกแต่งตัวอย่างในอุปกรณ์เท่านั้น ไม่ใส่ชื่อ รหัส ห้อง คะแนน อันดับจริง หรือยอดแต้ม ไม่ส่งไปยังเซิร์ฟเวอร์</p><div ref={root} className="sakura-share-source">{kind==='champions'?<ChampionArt/>:children}</div><label>ขนาดภาพ<select value={format} disabled={busy} onChange={e=>{setFormat(e.target.value==='post'?'post':'story');setResult(null);setMessage('')}}><option value="story">Story · 1080 × 1920</option><option value="post">Post · 1080 × 1080</option></select></label><button type="button" disabled={busy} onClick={()=>void generate()}>{busy?'กำลังสร้างภาพ…':'สร้างภาพ PNG'}</button>{result&&<div><img src={result.preview} alt="ภาพตัวอย่างสำหรับแชร์" className="sakura-share-preview"/><p><a href={result.url} download={result.filename}>บันทึก PNG</a> · <button type="button" onClick={()=>void share()}>แชร์ผ่านอุปกรณ์</button></p><small>เป็นภาพที่สร้างล่าสุด หากเปลี่ยนของตกแต่งให้สร้างใหม่ก่อนแชร์ · ไม่โพสต์ Instagram อัตโนมัติ</small></div>}<p role="status">{message}</p></details>
}
