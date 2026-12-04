'use client';
import {useEffect,useRef,useState} from 'react';
import {type AvatarConfig,parseAvatar} from '../../../lib/avatar-studio';
import {type HouseShape} from '../../../lib/sakura-life';
type CardKind='avatar'|'house'|'champions';
type CardSize='story'|'square';
const colors={rose:'#e6a6bf',mint:'#9cc6ad',lavender:'#b9a3dd',wizard:'#745b99',uniform:'#faf5e9',hoodie:'#81b6a8',royal:'#bb779d'};
const titles={avatar:'My Sakura Avatar',house:'My Sakura Home',champions:'Every Effort Matters'};
function draw(canvas:HTMLCanvasElement,kind:CardKind,size:CardSize,config:AvatarConfig,shape:HouseShape,preview=false){
 const w=1080,h=size==='story'?1920:1080,scale=preview?1/3:1;
 canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
 const ctx=canvas.getContext('2d');if(!ctx)return false;
 ctx.setTransform(scale,0,0,scale,0,0);
 const mid=h/2,c=parseAvatar(config);
 const circle=(x:number,y:number,r:number,fill:string)=>{ctx.fillStyle=fill;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()};
 const oval=(x:number,y:number,rx:number,ry:number,fill:string)=>{ctx.fillStyle=fill;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill()};
 const poly=(points:number[][],fill:string)=>{ctx.fillStyle=fill;ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill()};
 const label=(text:string,y:number,size:number,weight=400)=>{ctx.fillStyle='#503b50';ctx.font=weight+' '+size+'px sans-serif';ctx.textAlign='center';ctx.fillText(text,w/2,y,w-100)};
 ctx.fillStyle='#fff0f5';ctx.fillRect(0,0,w,h);
 ctx.fillStyle='#fffaf7';ctx.fillRect(70,70,w-140,h-140);
 for(const [x,y] of [[135,160],[945,210],[155,h-220],[930,h-160]]){for(let i=0;i<5;i++){const angle=i*Math.PI*2/5;circle(x+28*Math.cos(angle),y+28*Math.sin(angle),22,'#eeb9ce')}circle(x,y,12,'#f5d88c')}
 label('GRADEFLOW NEXT',mid-365,38,700);
 label(titles[kind],mid-275,65,700);
 circle(540,mid+15,220,'#f6e2ec');
 if(kind==='avatar'){
  const fur=c.animal==='bear'?'#c49b80':c.animal==='panda'?'#f9f6f2':'#fff7e9';
  const ears=c.animal==='panda'?'#635767':fur;
  if(c.animal==='rabbit'){oval(472,mid-105,35,110,fur);oval(608,mid-105,35,110,fur);oval(472,mid-105,15,73,'#efbdd0');oval(608,mid-105,15,73,'#efbdd0')}
  else if(c.animal==='cat'){poly([[395,mid-10],[432,mid-155],[506,mid-48]],fur);poly([[574,mid-48],[648,mid-155],[685,mid-10]],fur)}
  else{circle(420,mid-65,58,ears);circle(660,mid-65,58,ears)}
  oval(540,mid+22,160,126,fur);
  if(c.animal==='panda'){oval(475,mid+7,35,40,'#635767');oval(605,mid+7,35,40,'#635767')}
  circle(475,mid+9,11,c.animal==='panda'?'#fff':'#503b50');circle(605,mid+9,11,c.animal==='panda'?'#fff':'#503b50');
  circle(540,mid+38,10,'#8c6478');oval(432,mid+53,24,13,'#edb1c6');oval(648,mid+53,24,13,'#edb1c6');
  oval(540,mid+155,113,55,colors[c.outfit]);
  if(c.hat==='wizard')poly([[403,mid-66],[540,mid-217],[677,mid-66]],'#745b99');
  if(c.hat==='crown')poly([[442,mid-65],[430,mid-150],[492,mid-113],[540,mid-171],[588,mid-113],[650,mid-150],[638,mid-65]],'#f5d88c');
 }else if(kind==='house'){
  ctx.fillStyle='#fff0d9';ctx.fillRect(420,mid-12,240,181);
  if(shape==='mushroom'){oval(540,mid-53,179,86,'#e6a6bf')}
  else if(shape==='castle'){ctx.fillStyle='#b9a3dd';ctx.fillRect(401,mid-126,278,130);for(let i=0;i<4;i++)ctx.fillRect(401+i*75,mid-160,48,50)}
  else poly([[363,mid-12],[shape==='witch'?575:540,mid-168],[717,mid-12]],'#e6a6bf');
  ctx.fillStyle='#b3d6df';ctx.fillRect(451,mid+34,57,57);ctx.fillRect(572,mid+34,57,57);
  ctx.fillStyle='#ad8977';ctx.fillRect(513,mid+96,54,73);
  if(shape==='treehouse'){ctx.fillRect(525,mid+169,30,48)}
 }else{
  poly([[435,mid-160],[515,mid-160],[565,mid-18],[487,mid+20]],'#baa3dd');
  poly([[645,mid-160],[565,mid-160],[515,mid-18],[593,mid+20]],'#baa3dd');
  circle(540,mid+62,125,'#c69851');circle(540,mid+62,114,'#ffe7a8');
  poly(Array.from({length:10},(_,i)=>{const a=i*Math.PI/5-Math.PI/2,r=i%2?34:76;return [540+r*Math.cos(a),mid+62+r*Math.sin(a)]}),'#d89c42');
 }
 label(kind==='champions'?'Celebration sample - not an award':'Decorative sample',mid+305,34,700);
 label('SAKURA LIFE  /  LOCAL REHEARSAL',mid+365,27);
 return true;
}
export default function ShareStudio({config,shape}:{config:AvatarConfig;shape:HouseShape}){
 const [kind,setKind]=useState<CardKind>('avatar'),[size,setSize]=useState<CardSize>('story'),[status,setStatus]=useState('');
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{if(ref.current)draw(ref.current,kind,size,config,shape,true)},[kind,size,config,shape]);
 function download(){
  if(!ref.current)return;
  const canvas=document.createElement('canvas');
  try{
   if(!draw(canvas,kind,size,config,shape))throw Error('Canvas unavailable');
   const a=document.createElement('a');a.download='sakura-'+kind+'-'+size+'.png';a.href=canvas.toDataURL('image/png');document.body.appendChild(a);try{a.click()}finally{a.remove()}
   setStatus('ส่งคำขอบันทึกรูป PNG แล้ว');
  }catch{setStatus('ไม่สามารถสร้างรูปได้ในเบราว์เซอร์นี้')}
  finally{canvas.width=0;canvas.height=0}
 }
 return <fieldset className="sr-card" id="sr-share" tabIndex={-1} data-testid="share-studio"><legend>Instagram Share Studio</legend>
 <p>การ์ดตัวอย่าง · ไม่มีชื่อ รหัสนักเรียน คะแนน หรืออันดับ · ไม่โพสต์อัตโนมัติ</p>
 <label>ประเภทการ์ด<select aria-label="ประเภทการ์ด" value={kind} onChange={e=>{setKind(e.target.value as CardKind);setStatus('')}}><option value="avatar">ตัวละคร</option><option value="house">บ้าน</option><option value="champions">Champions ตัวอย่าง</option></select></label>
 <label>ขนาดการ์ด<select aria-label="ขนาดการ์ด" value={size} onChange={e=>{setSize(e.target.value as CardSize);setStatus('')}}><option value="story">Story 9:16</option><option value="square">Square 1:1</option></select></label>
 <canvas className="sr-share-canvas" ref={ref} role="img" aria-label={titles[kind]+' - sample'} data-testid="share-card" data-kind={kind} data-size={size}/>
 <button type="button" onClick={download}>บันทึกรูป PNG</button><p role="status" data-testid="share-status">{status}</p>
 </fieldset>
}
