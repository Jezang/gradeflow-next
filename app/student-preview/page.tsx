'use client';

import {StudentDashboard} from '../student/student-dashboard';
import type {StudentWork} from '../../lib/student-foundation';
import './student-preview.css';
import '../student/student.css';

const works: StudentWork[] = [
  {id: '1', course: 'ภาษาอังกฤษ', title: 'Unit 6 Worksheet', maxScore: 10, score: 8, submitted: true, deadline: null, revisionDeadline: null},
  {id: '2', course: 'ภาษาอังกฤษ', title: 'Vocabulary', maxScore: 5, score: null, submitted: true, deadline: null, revisionDeadline: null},
  {id: '3', course: 'คณิตศาสตร์', title: 'แบบฝึกหัด 4', maxScore: 10, score: 0, submitted: true, deadline: null, revisionDeadline: null},
];

const readTerms = async () => [{id: 'preview', label: 'ภาคเรียนตัวอย่าง'}];
const readWorks = async () => works;

export default function StudentPreview() {
  return (
    <main className="student-preview student-portal">
      <header>
        <h1>ตัวอย่างหน้าคะแนนนักเรียน</h1>
        <p>ข้อมูลสมมติ</p>
      </header>
      <StudentDashboard readTerms={readTerms} readWorks={readWorks} />
    </main>
  );
}
