import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import ExamManager from './exam-manager';
import '../../workspace/garden.css';
import './exam-manager.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Exam Manager',robots:{index:false,follow:false}};
export default function Page(){
 if(!hostedStagingDemoReady())notFound();
 return <ExamManager/>;
}
