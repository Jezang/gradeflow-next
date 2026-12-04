import {shareSpec,type ShareFormat,type ShareKind} from './sakura-share';
const ALLOWED_TAGS=new Set(['svg','g','path','circle','ellipse','rect','line','polygon','polyline']);
const ALLOWED_ATTRS=new Set(['viewBox','width','height','x','y','x1','x2','y1','y2','cx','cy','r','rx','ry','d','points','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','opacity','transform']);
function safeSvg(source:SVGSVGElement){
 const ns='http://www.w3.org/2000/svg';
 function clone(el:Element):Element{
  if(!ALLOWED_TAGS.has(el.localName)||el.namespaceURI!==ns)throw Error('ไม่รองรับองค์ประกอบภาพ');
  const result=document.createElementNS(ns,el.localName);
  for(const a of Array.from(el.attributes)){
   if(!ALLOWED_ATTRS.has(a.name))continue;
   if(/url\s*\(|javascript:|data:|https?:/i.test(a.value))throw Error('ไม่รองรับทรัพยากรภายนอก');
   result.setAttribute(a.name,a.value);
  }
  for(const child of Array.from(el.children))result.appendChild(clone(child));
  return result;
 }
 const svg=clone(source);
 const box=source.viewBox.baseVal;
 if(!(box.width>0&&box.height>0&&box.width<=1000&&box.height<=1000))throw Error('ขนาดภาพไม่ถูกต้อง');
 svg.setAttribute('width',String(box.width));svg.setAttribute('height',String(box.height));
 return new XMLSerializer().serializeToString(svg);
}
async function imageFromSvg(svg:SVGSVGElement){
 // Keep the sanitized, self-contained SVG available until Canvas has drawn it.
 const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(safeSvg(svg));
 const image=new Image();
 await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('สร้างภาพไม่ได้'));image.src=url});
 return image;
}
function draw(ctx:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,w:number,h:number){
 const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight),dw=img.naturalWidth*ratio,dh=img.naturalHeight*ratio;
 ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
}
export async function renderSharePng(root:HTMLElement,kind:ShareKind,format:ShareFormat){
 const spec=shareSpec(kind,format),canvas=document.createElement('canvas');canvas.width=spec.width;canvas.height=spec.height;const ctx=canvas.getContext('2d');
 if(!ctx)throw Error('อุปกรณ์ไม่รองรับ Canvas');
 const {width:w,height:h}=spec,story=format==='story';
 const grad=ctx.createLinearGradient(0,0,w,h);grad.addColorStop(0,'#fbe3ee');grad.addColorStop(1,'#e7ddfa');ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
 ctx.fillStyle='#fff9f5';ctx.fillRect(65,story?200:65,950,story?1520:950);
 ctx.strokeStyle='#dcb2cd';ctx.lineWidth=5;ctx.strokeRect(85,story?220:85,910,story?1480:910);
 ctx.textAlign='center';ctx.fillStyle='#6d527f';ctx.font='bold 64px system-ui, sans-serif';ctx.fillText(spec.title,540,story?375:190,880);
 ctx.fillStyle='#8d708c';ctx.font='32px system-ui, sans-serif';ctx.fillText(spec.caption,540,story?438:245,880);
 const y=story?550:300,size=story?780:560;
 if(kind==='avatar'){
  const base=root.querySelector<SVGSVGElement>('.avatar-studio-character > .sakura-animal'),layer=root.querySelector<SVGSVGElement>('.avatar-studio-layer'),pet=root.querySelector<SVGSVGElement>('.avatar-studio-pet'),scene=root.querySelector<HTMLElement>('.avatar-studio-scene');
  if(!base||!layer||!scene)throw Error('ไม่พบตัวละคร');
  const appearance=getComputedStyle(scene);ctx.fillStyle=appearance.backgroundColor;ctx.fillRect(150,y,780,size);ctx.strokeStyle=appearance.borderTopColor;ctx.lineWidth=9;ctx.strokeRect(150,y,780,size);
  const [b,l]=await Promise.all([imageFromSvg(base),imageFromSvg(layer)]);draw(ctx,b,235,y+15,610,size-30);draw(ctx,l,235,y+15,610,size-30);
  if(pet)draw(ctx,await imageFromSvg(pet),740,y+size-185,150,150);
 }else if(kind==='life'){
  // Only explicitly selected, sanitized decorative SVGs. No DOM text or student data.
  const house=root.querySelector<SVGSVGElement>('.life-share-house svg'),avatar=root.querySelector<SVGSVGElement>('.life-share-avatar .sakura-animal'),outfit=root.querySelector<SVGSVGElement>('.life-share-avatar .avatar-studio-layer'),pet=root.querySelector<SVGSVGElement>('.life-share-pet .sakura-animal');
  const flowers=Array.from(root.querySelectorAll<SVGSVGElement>('.life-share-garden svg'));
  if(!house||!avatar||!outfit||!pet||flowers.length!==3)throw Error('ไม่พบภาพบ้าน');
  const [houseImage,avatarImage,outfitImage,petImage,...gardenImages]=await Promise.all([house,avatar,outfit,pet,...flowers].map(imageFromSvg));
  const top=story?500:285,area=story?910:590;
  ctx.fillStyle='#e5efd9';ctx.fillRect(140,top,800,area);ctx.fillStyle='#d3e6c4';ctx.fillRect(140,top+area*.55,800,area*.45);
  draw(ctx,houseImage,255,top+8,570,area*.50);
  draw(ctx,avatarImage,205,top+area*.42,340,area*.37);draw(ctx,outfitImage,205,top+area*.42,340,area*.37);
  draw(ctx,petImage,600,top+area*.45,205,area*.30);
  gardenImages.forEach((image,i)=>draw(ctx,image,275+i*180,top+area*.77,170,area*.21));
 }else if(kind==='garden'){
  const svg=root.querySelector<SVGSVGElement>('.sakura-garden-scene');if(!svg)throw Error('ไม่พบสวน');
  draw(ctx,await imageFromSvg(svg),135,y,810,size);
 }else{
  // Generic celebration art. No student name, rank, grade or attendance input.
  const svg=root.querySelector<SVGSVGElement>('.sakura-share-champion');if(!svg)throw Error('ไม่พบภาพตัวอย่าง');
  draw(ctx,await imageFromSvg(svg),220,y,640,size);
 }
 ctx.fillStyle='#8d708c';ctx.font='28px system-ui, sans-serif';ctx.fillText(spec.footer,540,story?1590:950,880);
 return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('ส่งออก PNG ไม่สำเร็จ')),'image/png'));
}
