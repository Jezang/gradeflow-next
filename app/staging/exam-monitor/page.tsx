import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import ExamMonitor from './exam-monitor';
import '../exam-manager/exam-manager.css';
import './exam-monitor.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Exam Monitor',robots:{index:false,follow:false}};
export default function Page(){
 if(!hostedStagingDemoReady())notFound();
 return <ExamMonitor/>;
}
