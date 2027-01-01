import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Anuphan } from 'next/font/google';
import { PwaStatusBanner } from './components/pwa-status-banner';

const anuphan = Anuphan({subsets:['thai','latin'],display:'swap'});

export const metadata: Metadata = {
 title:'GradeFlow Next | Sakura Hybrid',
 description:'ระบบตรวจงาน BY T.Je สำหรับครูและนักเรียน',
 applicationName:'GradeFlow Next',
 appleWebApp:{
  capable:true,
  statusBarStyle:'default',
  title:'GradeFlow',
 },
 icons:{
  icon:[
   {url:'/icons/icon-192.png',sizes:'192x192',type:'image/png'},
   {url:'/icons/icon-512.png',sizes:'512x512',type:'image/png'},
  ],
  apple:[{url:'/icons/apple-touch-icon.png',sizes:'180x180',type:'image/png'}],
 },
};

export const viewport: Viewport = {
 width:'device-width',
 initialScale:1,
 viewportFit:'cover',
 themeColor:'#a34165',
};

export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="th"><body className={anuphan.className}><PwaStatusBanner/>{children}</body></html>;
}
