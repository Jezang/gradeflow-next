import Link from 'next/link';
const modules=[
 {href:'/staging/academic-demo',title:'Academic Studio',detail:'คะแนนสอบ · เกณฑ์ · ZipGrade'},
 {href:'/staging/attendance-history',title:'Attendance History',detail:'ประวัติการเช็กชื่อ'},
 {href:'/staging/qr-merit',title:'QR Merit',detail:'เช็กชื่อและแต้มจำลอง'},
 {href:'/staging/exam-manager',title:'Exam Manager',detail:'จัดการข้อสอบ'},
 {href:'/staging/online-exam-demo',title:'Exam Lab',detail:'ทดลองสอบออนไลน์'},
 {href:'/staging/exam-monitor',title:'Exam Monitor',detail:'ติดตามการสอบ'},
 {href:'/staging/exam-results',title:'Exam Results',detail:'วิเคราะห์ผลสอบ'}
] as const;
export default function SakuraLaunchpad(){
 return <details className="sakura-launchpad"><summary>GradeFlow 2.1 · ศูนย์รวมเครื่องมือทดลอง</summary><p>เลือกเครื่องมือใน Protected QA · ทุกหน้าข้อมูลจำลอง · SGS ยังไม่เปิดใช้จริง</p><nav aria-label="เครื่องมือ GradeFlow 2.1">{modules.map(m=><Link key={m.href} href={m.href} prefetch={false}><strong>{m.title}</strong><small>{m.detail}</small></Link>)}</nav><p>การเปลี่ยนหน้าอาจเริ่มข้อมูลจำลองใหม่ ไม่บันทึกคะแนนหรือบัญชี</p></details>;
}
