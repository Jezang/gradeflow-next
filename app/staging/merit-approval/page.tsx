import {notFound} from 'next/navigation';
import MeritApproval from './merit-approval';
import '../exam-manager/exam-manager.css';
import '../exam-monitor/exam-monitor.css';
import '../../components/evolution.css';
import './profile-rehearsal.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Merit Approval',robots:{index:false,follow:false}};
export default function Page(){
 if((process.env.VERCEL==='1'&&process.env.VERCEL_ENV!=='preview')||process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='preview'||process.env.GRADEFLOW_ACADEMIC_UI_DEMO!=='true'||[
 process.env.NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT,process.env.NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT,
 process.env.NEXT_PUBLIC_TERM_BONUS_PILOT,process.env.NEXT_PUBLIC_GRADING_PROFILE_PILOT,
 process.env.NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT
 ].some(flag=>flag==='true'))notFound();
 return <MeritApproval/>;
}
