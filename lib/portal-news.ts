type PortalRole = 'teacher' | 'student';

// Deliberately do not derive URLs from window.location: no session,
// account, query string, preview host or student record can be shared.
export function portalShareDetails(role: PortalRole) {
  return role === 'teacher'
    ? {title: 'GradeFlow Next สำหรับครู', url: 'https://gradeflow-next.vercel.app/login/teacher'}
    : {title: 'GradeFlow Next สำหรับนักเรียน', url: 'https://gradeflow-next.vercel.app/student'};
}

export const portalNews: Record<PortalRole, readonly {title:string; description:string}[]> = {
  teacher: [
    {title:'แชร์ลิงก์เข้าสู่ระบบ', description:'ส่งลิงก์สำหรับครูให้เพื่อนร่วมงานได้โดยตรง'},
    {title:'Smart Scanner', description:'ตรวจงานด้วยรหัส กล้อง หรือ USB และติดตามคะแนนในพื้นที่ทำงาน'},
    {title:'รายวิชาและรายงาน', description:'ติดตามงานที่ส่ง คะแนน และจัดทำรายงานในระบบเดียว'},
  ],
  student: [
    {title:'แชร์ลิงก์เข้าสู่ระบบ', description:'ส่งลิงก์หน้าล็อกอินให้เพื่อนโดยไม่แชร์ข้อมูลบัญชี'},
    {title:'Student Portal', description:'ดูงานและคะแนนที่เผยแพร่ของตนเอง แยกตามภาคเรียน'},
    {title:'กำหนดส่งและแก้งาน', description:'ติดตามงานและกำหนดส่ง พร้อมเลือกธีม Sakura หรือ Mint'},
  ],
};
