import {notFound} from 'next/navigation';
import ExamManager from './exam-manager';
import '../../workspace/garden.css';
import './exam-manager.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Exam Manager',robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='preview'||process.env.GRADEFLOW_ACADEMIC_UI_DEMO!=='true'||[
  process.env.NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT,process.env.NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT,
  process.env.NEXT_PUBLIC_TERM_BONUS_PILOT,process.env.NEXT_PUBLIC_GRADING_PROFILE_PILOT,
  process.env.NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT
 ].some(flag=>flag==='true'))notFound();
 return <ExamManager/>;
}
