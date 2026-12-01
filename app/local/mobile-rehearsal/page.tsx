import {notFound} from 'next/navigation';
import MobileRehearsal from './rehearsal';
import '../../workspace/garden.css';
import '../../components/evolution.css';
import '../../staging/exam-manager/exam-manager.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Local Mobile Rehearsal',robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.VERCEL==='1'||process.env.NODE_ENV!=='development'||process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='disabled'||process.env.GRADEFLOW_LOCAL_MOBILE_REHEARSAL!=='true')notFound();
 return <MobileRehearsal/>;
}
