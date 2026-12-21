import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type NotificationItem } from '../api';
import { Badge, Empty, Initials, ScoreBadge, label } from '../components/ui';

const changed = () => window.dispatchEvent(new Event('notifications-changed'));

export default function Notifications() {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState('');
  const load = () => api<{ items: NotificationItem[]; unread: number }>('/notifications?limit=50')
    .then((r) => { setItems(r.items); setUnread(r.unread); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function read(id: number) {
    setItems((l) => l?.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: new Date().toISOString() } : n)) ?? null);
    setUnread((u) => Math.max(0, u - (items?.find((n) => n.id === id && !n.read_at) ? 1 : 0)));
    await api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {}); changed();
  }
  async function readAll() {
    await api('/notifications/read-all', { method: 'POST' }); changed(); load();
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex items-end justify-between">
        <div><h1 className="text-3xl font-bold">Notifications</h1><p className="mt-1 text-slate-600">Jobs that match your profile.</p></div>
        {unread > 0 && <button className="btn-ghost" onClick={readAll}>Mark all as read</button>}
      </div>
      {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
      <div className="mt-6 space-y-3">
        {items?.map((n) => (
          <Link key={n.id} to={`/jobs/${n.job_id}`} onClick={() => read(n.id)}
            className={`card flex items-start gap-3 transition hover:border-brand-500/40 ${n.read_at ? '' : 'border-brand-500/40 bg-brand-50/30'}`}>
            <Initials name={n.company_name} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold">{!n.read_at && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-600" aria-label="Unread" />}{n.title}</p>
                <ScoreBadge score={n.score} />
              </div>
              <p className="text-sm text-slate-500">{n.company_name}{n.location && ` · ${n.location}`}</p>
              {n.reasons.length > 0 && <p className="mt-1 text-xs text-slate-500">{n.reasons.join(' · ')}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {n.job_type && <Badge tone="brand">{label(n.job_type)}</Badge>}
                {!n.job_active && <Badge>No longer listed</Badge>}
              </div>
            </div>
          </Link>
        ))}
        {items && items.length === 0 && <Empty title="No notifications yet" hint="When a new job matches your profile, you will see it here. You can fine-tune matches in your profile." />}
        {!items && !error && <p className="text-slate-500">Loading…</p>}
      </div>
    </div>
  );
}
