import {notFound} from 'next/navigation';
import {hostedStagingDemoReady} from '../../../lib/staging-demo-gate';
import AcademicDemo from './academic-demo';
import '../../workspace/garden.css';
import '../../components/evolution.css';

export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow · Academic UI Demo',robots:{index:false,follow:false}};
export default function Page(){
 // Deliberately unavailable in production, and when any academic database pilot is enabled.
 if(!hostedStagingDemoReady())notFound();
 return <AcademicDemo/>;
}
