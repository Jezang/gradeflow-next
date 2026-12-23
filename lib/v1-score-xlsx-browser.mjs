// Browser-only, restricted XLSX subset. Never infer numeric student IDs or evaluate formulas.
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
async function boundedInflate(bytes,limit){
 if(typeof DecompressionStream!=='function')throw Error('XLSX decompression not supported');
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
 const out=new Uint8Array(limit);let pos=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(pos+value.length>limit){await reader.cancel();throw Error('ZIP expanded size');}out.set(value,pos);pos+=value.length;}}finally{reader.releaseLock();}
 if(pos!==limit)throw Error('ZIP expanded size');return out;
}
const fail=m=>{throw Error(m)};
const MAX_FILE=2*1024*1024, MAX_PART=4*1024*1024, MAX_TOTAL=16*1024*1024;
const dec=new TextDecoder('utf-8',{fatal:true});
const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
async function parts(input){
 const b=new Uint8Array(input);const view=new DataView(b.buffer,b.byteOffset,b.byteLength);const u16=o=>view.getUint16(o,true),u32=o=>view.getUint32(o,true);
 if(b.length<22||b.length>MAX_FILE)fail('file size');
 const end=b.length-22;if(u32(end)!==0x06054b50||u16(end+20)!==0||u16(end+4)||u16(end+6))fail('unsupported ZIP');
 const count=u16(end+10),size=u32(end+12),start=u32(end+16);
 if(count!==u16(end+8)||!count||count>128||start+size!==end)fail('directory bounds');
 let p=start,total=0;const map=new Map(),ranges=[],seenNames=new Set();
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)fail('directory entry');
  const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),comp=u32(p+20),raw=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),offset=u32(p+42);
  if(p+46+nl+xl+cl>end||flags&~0x80e||![0,8].includes(method)||u16(p+34)||raw>MAX_PART||comp>MAX_FILE||(raw>0&&comp===0)||raw>Math.max(4096,comp*200))fail('unsupported or excessive ZIP entry');
  total+=raw;if(total>MAX_TOTAL)fail('expanded size');
  const name=dec.decode(b.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
  const directory=name.endsWith('/'),normalized=directory?name.slice(0,-1):name,key=normalized.toLowerCase();
  if(!/^[A-Za-z0-9_./\[\]-]+$/.test(normalized)||normalized.startsWith('/')||normalized.split('/').some(x=>!x||x==='.'||x==='..')||seenNames.has(key)||(directory&&(raw!==0||crc!==0)))fail('invalid or duplicate part');
  seenNames.add(key);
  if(offset+30>start||u32(offset)!==0x04034b50||u16(offset+6)!==flags||u16(offset+8)!==method)fail('local header');
  const ln=u16(offset+26),lx=u16(offset+28),data=offset+30+ln+lx;
  if(data+comp>start||dec.decode(b.subarray(offset+30,offset+30+ln))!==name)fail('local bounds');
  if(!(flags&8)&&(u32(offset+14)!==crc||u32(offset+18)!==comp||u32(offset+22)!==raw))fail('local sizes');
  let finish=data+comp;
  if(flags&8){if(finish+12>start)fail('descriptor');if(u32(finish)===0x08074b50)finish+=4;if(finish+12>start||u32(finish)!==crc||u32(finish+4)!==comp||u32(finish+8)!==raw)fail('descriptor');finish+=12;}
  ranges.push([offset,finish]);
  const compressed=b.subarray(data,data+comp);const out=method===0?compressed:await boundedInflate(compressed,raw);
  if(out.length!==raw||crc32(out)!==crc)fail('ZIP integrity');
  if(/(?:^|\/)(?:externalLinks|embeddings|vbaProject\.bin|activeX)(?:\/|$)/i.test(name))fail('active or external content');
  if(!directory)map.set(key,{name,out});
 }
 if(p!==end)fail('directory mismatch');ranges.sort((a,b)=>a[0]-b[0]);if(ranges[0][0]!==0||ranges.some((r,i)=>i&&r[0]!==ranges[i-1][1])||ranges.at(-1)[1]!==start)fail('overlapping or unexpected ZIP data');
 return map;
}
const elems=(node,ns,tag)=>Array.from(node.getElementsByTagNameNS(ns,tag));
const kids=(node,ns,tag)=>Array.from(node.childNodes).filter(n=>n.nodeType===1&&n.namespaceURI===ns&&n.localName===tag);
function xml(bytes){const text=dec.decode(bytes);if(/<!\s*(DOCTYPE|ENTITY)/i.test(text)||text.includes('\0'))fail('unsafe XML');const d=new DOMParser().parseFromString(text,'application/xml');if(d.getElementsByTagNameNS('*','parsererror').length||!d.documentElement)fail('malformed XML');return d;}
function root(doc,ns,name){const r=doc.documentElement;if(r.namespaceURI!==ns||r.localName!==name)fail('unexpected XML root');return r;}
function valueText(n){const t=elems(n,MAIN,'t').map(x=>x.textContent).join('');if(t.length>10000)fail('cell too long');return t;}
function colIndex(s){let n=0;for(const x of s)n=n*26+x.charCodeAt(0)-64;return n-1;}
export async function parseXlsx(input){
 const files=await parts(input);const get=name=>{const f=files.get(name.toLowerCase());if(!f)fail('missing part '+name);return f.out;};
 for(const [key,f] of files)if(/\.(xml|rels)$/i.test(key)){const d=xml(f.out);if(key.endsWith('.rels')){for(const r of elems(d,REL,'Relationship'))if((r.getAttribute('TargetMode')||'').toLowerCase()==='external')fail('external relationship');}}
 const wb=root(xml(get('xl/workbook.xml')),MAIN,'workbook');
 const sheets=elems(wb,MAIN,'sheet');if(!sheets.length)fail('no sheet');
 const rid=sheets[0].getAttributeNS(OFFICE,'id');const rels=root(xml(get('xl/_rels/workbook.xml.rels')),REL,'Relationships');
 const matches=kids(rels,REL,'Relationship').filter(x=>x.getAttribute('Id')===rid);if(!rid||matches.length!==1||matches[0].getAttribute('Type')!==OFFICE+'/worksheet')fail('worksheet relationship');
 let target=matches[0].getAttribute('Target')||'';if(target.startsWith('/xl/'))target=target.slice(4);if(!/^worksheets\/[A-Za-z0-9_-]+\.xml$/.test(target))fail('unsupported worksheet target');
 const ss=files.has('xl/sharedstrings.xml')?kids(root(xml(get('xl/sharedStrings.xml')),MAIN,'sst'),MAIN,'si').map(valueText):[];if(ss.length>50000)fail('shared string limit');
 const sheet=root(xml(get('xl/'+target)),MAIN,'worksheet');if(elems(sheet,MAIN,'f').length||elems(sheet,MAIN,'mergeCell').length)fail('formula or merged cell');
 const data=kids(sheet,MAIN,'sheetData');if(data.length!==1)fail('sheet data');const rows=kids(data[0],MAIN,'row');if(rows.length>501)fail('row limit');
 let width=0,previous=0;const body=[],rowNumbers=[];
 for(const row of rows){const number=Number(row.getAttribute('r'));if(!Number.isInteger(number)||number<1||number>501||number<=previous)fail('row index');previous=number;const cells=Array(100).fill('');const seen=new Set();let last=-1;
  for(const cell of kids(row,MAIN,'c')){const ref=/^([A-Z]{1,3})([1-9]\d*)$/.exec(cell.getAttribute('r'));if(!ref||Number(ref[2])!==number)fail('cell reference');const idx=colIndex(ref[1]);if(idx>=100||seen.has(idx))fail('column limit or duplicate');seen.add(idx);last=Math.max(last,idx);const t=cell.getAttribute('t')||'n',v=kids(cell,MAIN,'v');if(v.length>1)fail('cell value');let x=v[0]?.textContent??'';
   if(t==='inlineStr'){const inline=kids(cell,MAIN,'is');if(inline.length!==1)fail('inline string');x=valueText(inline[0]);}
   else if(t==='s'){if(!/^\d+$/.test(x)||!Number.isSafeInteger(Number(x))||Number(x)>=ss.length)fail('shared string index');x=ss[Number(x)];}
   else if(t==='n'){if(x!==''){if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(x)||!Number.isFinite(Number(x)))fail('invalid numeric cell');x=Number(x);}}
   else fail('unsupported cell type');
   if(typeof x==='string'&&(x.length>10000||/^\s*[=+@]/.test(x)))fail('unsafe cell text');cells[idx]=x;
  }
  if(number===1){width=last+1;if(width<2)fail('header required');const header=cells.slice(0,width);if(header.some(x=>typeof x!=='string'||!x.trim())||new Set(header.map(x=>x.trim().toLowerCase())).size!==width)fail('invalid header');body.push(header);}
  else{if(!width)fail('header must be first row');if(last>=width)fail('data outside header');if(cells.some(x=>x!=='')){body.push(cells.slice(0,width));rowNumbers.push(number);}}
 }
 if(body.length<2)fail('header and data required');return {header:body[0],body:body.slice(1),rowNumbers};
}
