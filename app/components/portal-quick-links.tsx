'use client';

import {useRef, useState} from 'react';
import styles from './portal-quick-links.module.css';
import {portalShareDetails, portalNews} from '../../lib/portal-news';

export function PortalQuickLinks({role}: {role: 'teacher' | 'student'}) {
  const [newsOpen, setNewsOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const {title, url} = portalShareDetails(role);

  async function share() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setStatus('');
    setManual(false);
    try {
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({title, text: 'เข้าใช้งาน GradeFlow Next', url});
          setStatus('ส่งลิงก์ไปยังเมนูแชร์แล้ว');
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
      }
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(url);
          setStatus('คัดลอกลิงก์แล้ว');
          return;
        } catch {}
      }
      setManual(true);
      setStatus('คัดลอกลิงก์จากช่องด้านล่างได้เลย');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.actions}>
        <button className={styles.newsButton} type="button" aria-expanded={newsOpen} onClick={() => setNewsOpen(value => !value)}>
          <span aria-hidden="true">✦</span> What’s New
        </button>
        <button className={styles.shareButton} type="button" disabled={busy} onClick={() => void share()}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
          {busy ? 'กำลังแชร์…' : 'แชร์ลิงก์'}
        </button>
      </div>
      {newsOpen && (
        <div className={styles.newsPanel}>
          <div className={styles.newsHeading}><strong>🌸 มีอะไรใหม่ใน GradeFlow</strong><button className={styles.close} type="button" aria-label="ปิดข่าวสาร" onClick={() => setNewsOpen(false)}>×</button></div>
          <ul>{portalNews[role].map(item => <li key={item.title}><strong>{item.title}</strong><p>{item.description}</p></li>)}</ul>
        </div>
      )}
      {status && <p className={styles.status} role="status">{status}</p>}
      {manual && <label className={styles.manual}>ลิงก์เข้าสู่ระบบ<input type="url" readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>}
    </div>
  );
}
