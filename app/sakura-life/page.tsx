import {notFound} from 'next/navigation';
import CosmeticsStudio from './studio';
import './studio.css';
export const dynamic='force-dynamic';
export const metadata={title:'GradeFlow Next · Sakura Life | Cosmetic Demo',robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.SAKURA_COSMETICS_DEMO_ENABLED!=='true')notFound();
 return <CosmeticsStudio/>;
}
