'use client';
import {useEffect,useState} from 'react';
import {THEMES,readTheme,type ThemeId} from '../../lib/evolution-ui';
import {SakuraAnimalAvatar} from '../workspace/sakura-animals';
import {EVOLUTION_PLAN} from '../../lib/evolution-plan';
export function useEvolutionTheme(storageKey:string){
 const [theme,setTheme]=useState<ThemeId>('sakura'),[motion,setMotion]=useState(true);
 useEffect(()=>{try{setTheme(readTheme(localStorage.getItem(storageKey)));setMotion(localStorage.getItem(storageKey+'-motion')!=='off')}catch{}},[storageKey]);
 function chooseTheme(value:string){const next=readTheme(value);setTheme(next);try{localStorage.setItem(storageKey,next)}catch{}}
 function chooseMotion(next:boolean){setMotion(next);try{localStorage.setItem(storageKey+'-motion',next?'on':'off')}catch{}}
 return {theme,chooseTheme,motion,chooseMotion};
}
export function EvolutionThemePicker({theme,onTheme,motion,onMotion}:{theme:string;onTheme:(s:string)=>void;motion:boolean;onMotion:(b:boolean)=>void}){
 return <div className="evolution-settings"><label>ธีมส่วนตัว<select value={theme} onChange={e=>onTheme(e.target.value)}>{THEMES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><label className="evolution-motion-check"><input type="checkbox" checked={motion} onChange={e=>onMotion(e.target.checked)}/> เปิดมาสคอตเคลื่อนไหว</label><small>บันทึกในเบราว์เซอร์นี้ · ไม่เปลี่ยนสิทธิ์หรือคะแนน</small></div>;
}
export function EvolutionMascot({theme,motion}:{theme:string;motion:boolean}){
 const t=THEMES.find(t=>t.id===theme)??THEMES[0];
 return <div className={'evolution-mascot'+(motion?' is-moving':'')} aria-hidden="true"><SakuraAnimalAvatar animal={t.animal}/>{t.id==='magic'&&<svg className="evolution-wizard-hat" viewBox="0 0 64 42"><path d="M15 32L31 4Q36 0 38 9L49 32Z" fill="#67518d" stroke="#473566" strokeWidth="2"/><path d="M15 29Q33 35 49 29L52 35Q32 42 12 35Z" fill="#a18ac7"/><path d="M7 35Q31 30 57 35Q60 39 32 41Q4 41 7 35Z" fill="#67518d"/><path d="M33 12l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1Z" fill="#f6da94"/></svg>}<span className="evolution-star">✦</span></div>;
}
export function EvolutionRoadmap(){
 return <div className="evolution-roadmap"><h2>What's New · Sakura Evolution 2.0</h2><p>แผน Version 2.0 · ยังไม่ถือว่าเปิดใช้งานจนกว่าจะประกาศผลทดสอบและเผยแพร่จริง</p>{EVOLUTION_PLAN.map(g=><details key={g.title}><summary>{g.title} <small>{g.title.startsWith('SGS')?'พักการเชื่อมจริง':'Roadmap'}</small></summary><ul>{g.items.map(item=><li key={item}>{item}</li>)}</ul></details>)}</div>;
}