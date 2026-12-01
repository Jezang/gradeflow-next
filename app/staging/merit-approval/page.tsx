import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import MeritApproval from './merit-approval';
import '../exam-manager/exam-manager.css';
import '../exam-monitor/exam-monitor.css';
import '../../components/evolution.css';
import './profile-rehearsal.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Merit Approval',robots:{index:false,follow:false}};
export default function Page(){
 if(!hostedStagingDemoReady())notFound();
 return <MeritApproval/>;
}
