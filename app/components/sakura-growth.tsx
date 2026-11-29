import type {ReactNode} from 'react';
export function SakuraGrowth({submitted,total,children}:{submitted:number;total:number;children?:ReactNode}){
 const ratio=total?Math.max(0,Math.min(1,submitted/total)):0;
 const count=ratio===1?8:ratio>=.5?4:ratio>0?1:0;
 const points=[[26,36],[50,20],[74,36],[37,50],[65,49],[17,55],[85,54],[51,39]];
 const title=total===0?'ยังไม่มีงาน':ratio===1?'ส่งครบแล้ว!':ratio===0?'เริ่มต้นไปด้วยกัน':'กำลังเติบโต';
 return <section className="hybrid-growth" id="progress" aria-label="ความคืบหน้าการส่งงาน"><div><small>ความคืบหน้า</small><h2>{title}</h2><strong className="hybrid-progress-number">{total?Math.round(ratio*100)+'%':'–'}</strong><p>{submitted} / {total} งาน</p><progress aria-label="สัดส่วนงานที่ส่ง" value={submitted} max={total||1}/>{children}</div><svg className="hybrid-tree" viewBox="0 0 100 108" role="img" aria-label={title}><ellipse cx="50" cy="94" rx="34" ry="7" fill="#c4dfcc"/>{ratio===0?<ellipse cx="50" cy="86" rx="7" ry="9" fill="#a17a65"/>:<><path d="M50 94Q45 68 50 36M49 63L26 39M50 53L74 37" stroke="#9e7568" strokeWidth={ratio>.5?5:3} strokeLinecap="round" fill="none"/><ellipse cx="39" cy="63" rx="12" ry="5" fill="#91ba9b" transform="rotate(30 39 63)"/><ellipse cx="62" cy="58" rx="12" ry="5" fill="#a1c5a9" transform="rotate(-30 62 58)"/>{points.slice(0,count).map(([x,y],i)=><g key={i} transform={'translate('+x+' '+y+')'}><g className="hybrid-bloom">{[0,72,144,216,288].map(a=><ellipse key={a} cy="-7" rx="5" ry="7" fill="#efaac8" transform={'rotate('+a+')'}/>)}<circle r="3" fill="#f9dfa2"/></g></g>)}</>}</svg></section>
}
