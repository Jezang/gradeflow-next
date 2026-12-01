import {notFound} from 'next/navigation';
import AcademicDemo from './academic-demo';
import '../../workspace/garden.css';
import '../../components/evolution.css';

export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Academic UI Demo',robots:{index:false,follow:false}};
export default function Page(){
 // Deliberately unavailable in production, and when any academic database pilot is enabled.
 if(process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='preview'||process.env.GRADEFLOW_ACADEMIC_UI_DEMO!=='true'||[
  process.env.NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT,process.env.NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT,
  process.env.NEXT_PUBLIC_TERM_BONUS_PILOT,process.env.NEXT_PUBLIC_GRADING_PROFILE_PILOT,
  process.env.NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT
 ].some(flag=>flag==='true'))notFound();
 return <AcademicDemo/>;
}
