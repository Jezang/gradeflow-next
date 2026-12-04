import {notFound} from 'next/navigation';
import SakuraRehearsal from './rehearsal';
import '../../staging/exam-manager/exam-manager.css';
import '../../staging/exam-monitor/exam-monitor.css';
import '../../components/evolution.css';
import '../../staging/merit-approval/profile-rehearsal.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Local Sakura Rehearsal',robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.VERCEL==='1'||process.env.NODE_ENV!=='development'||process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='disabled'||process.env.GRADEFLOW_LOCAL_MOBILE_REHEARSAL!=='true')notFound();
 return <SakuraRehearsal/>;
}
