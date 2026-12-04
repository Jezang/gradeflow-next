import {notFound} from 'next/navigation';
import SakuraRehearsal from './rehearsal';
import './rehearsal.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Local Sakura Life Rehearsal',robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{view?:string}>}){
 if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.NODE_ENV!=='development'||process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='disabled'||process.env.GRADEFLOW_LOCAL_SAKURA_REHEARSAL!=='true')notFound();
 const {view}=await searchParams;
 return <SakuraRehearsal teacher={view==='teacher'}/>;
}
