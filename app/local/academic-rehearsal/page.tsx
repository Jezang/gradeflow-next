import {notFound} from 'next/navigation';
import AcademicDemo from '../../staging/academic-demo/academic-demo';
import '../../workspace/garden.css';
import '../../components/evolution.css';

export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Local Academic Persistence Rehearsal',robots:{index:false,follow:false}};
export default function Page(){
 // No hosted access, even with accidentally enabled demo flags.
 if(process.env.VERCEL==='1'||process.env.NODE_ENV!=='development'||process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE!=='emulator'||process.env.GRADEFLOW_LOCAL_ACADEMIC_REHEARSAL!=='true'||process.env.NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT!=='true')notFound();
 return <AcademicDemo emulatorPersistence/>;
}
