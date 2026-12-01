import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import OnlineExamDemo from './exam-demo';
import '../../workspace/garden.css';
import '../../components/evolution.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Sakura Exam Lab',robots:{index:false,follow:false}};
export default function Page(){
 if(!hostedStagingDemoReady())notFound();
 return <OnlineExamDemo/>;
}
