import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

export default function NotificationBell() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => api<{ unread: number }>('/notifications/unread-count').then((r) => live && setN(r.unread)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    const onChange = () => load();
    window.addEventListener('notifications-changed', onChange);
    return () => { live = false; clearInterval(t); window.removeEventListener('notifications-changed', onChange); };
  }, []);
  return (
    <Link to="/notifications" aria-label={n ? `Notifications, ${n} unread` : 'Notifications'}
      className="relative grid h-9 w-9 place-items-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
      </svg>
      {n > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-[11px] font-bold leading-5 text-on-brand">{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}
