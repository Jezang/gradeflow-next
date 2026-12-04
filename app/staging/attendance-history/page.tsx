import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import AttendanceHistory from './attendance-history';
import '../exam-manager/exam-manager.css';
import '../exam-monitor/exam-monitor.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Attendance History',robots:{index:false,follow:false}};
export default function Page(){
 if(!hostedStagingDemoReady())notFound();
 return <AttendanceHistory/>;
}
