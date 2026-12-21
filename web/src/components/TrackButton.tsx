import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, ApiError, APP_STATUSES, STATUS_LABEL, type AppStatus } from '../api';
import { useAuth } from '../auth';

type Tracked = { job_id: number; id: number; status: AppStatus };

/** Save a job, or record that you applied, without leaving the job page. */
export default function TrackButton({ jobId }: { jobId: number }) {
  const { me } = useAuth();
  const loc = useLocation();
  const [tracked, setTracked] = useState<Tracked | null | undefined>(undefined); // undefined = still loading
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!me) return;
    let live = true;
    api<{ items: Tracked[] }>('/applications/by-job')
      .then((r) => live && setTracked(r.items.find((t) => t.job_id === jobId) ?? null))
      .catch(() => live && setTracked(null));
    return () => { live = false; };
  }, [me, jobId]);

  if (!me) {
    return <Link to="/login" state={{ from: loc.pathname }} className="btn-ghost">Log in to save this job</Link>;
  }
  if (tracked === undefined) return null;

  async function create(status: AppStatus) {
    setBusy(true); setError('');
    try {
      const a = await api<{ id: number; status: AppStatus }>('/applications', { method: 'POST', body: { job_id: jobId, status } });
      setTracked({ job_id: jobId, id: a.id, status: a.status });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { // already tracked in another tab: show what is there
        const r = await api<{ items: Tracked[] }>('/applications/by-job').catch(() => ({ items: [] as Tracked[] }));
        setTracked(r.items.find((t) => t.job_id === jobId) ?? null);
      } else setError(e instanceof ApiError ? e.message : 'Could not save. Try again.');
    } finally { setBusy(false); }
  }
  async function move(status: AppStatus) {
    if (!tracked) return;
    setBusy(true); setError('');
    try {
      await api(`/applications/${tracked.id}`, { method: 'PATCH', body: { status } });
      setTracked({ ...tracked, status });
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not update. Try again.'); }
    finally { setBusy(false); }
  }

  if (!tracked) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" disabled={busy} onClick={() => create('saved')}>Save for later</button>
        <button className="btn-ghost" disabled={busy} onClick={() => create('applied')}>I applied</button>
        {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <span className="text-slate-600">In your tracker:</span>
      <select aria-label="Application status" className="input !w-auto !py-1" value={tracked.status} disabled={busy} onChange={(e) => move(e.target.value as AppStatus)}>
        {APP_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      <Link to="/tracker" className="font-medium text-brand-600 hover:underline">Open tracker</Link>
      {error && <span role="alert" className="text-red-600">{error}</span>}
    </div>
  );
}
