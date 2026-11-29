import type { Metadata } from 'next';
import './globals.css';
import { Anuphan } from 'next/font/google';
const anuphan = Anuphan({subsets:['thai','latin'],display:'swap'});
export const metadata: Metadata = {title:'GradeFlow Next | Sakura Hybrid',description:'ระบบตรวจงาน BY T.Je สำหรับครูและนักเรียน'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="th"><body className={anuphan.className}>{children}</body></html>}