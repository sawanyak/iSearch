import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { api, type Profile, type Recommended } from '../api';
import { useFetch } from '../hooks';
import { Empty, JobCard } from '../components/ui';

export default function Dashboard() {
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => { api<Profile>('/profile').then(setP).catch(() => {}); }, []);
  const feed = useFetch<{ items: Recommended[]; needsProfile?: boolean }>('/jobs/recommended');
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">Hi{p?.full_name ? `, ${p.full_name.split(' ')[0]}` : ''}</h1>
        <p className="mt-1 text-slate-600">Jobs matched to your profile, best first.</p>
      </div>

      {p && (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[...p.roles, ...p.locations, ...p.work_modes].map((t) => <span key={t} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{t}</span>)}
          </div>
          <Link to="/settings" className="text-sm font-medium text-brand-600">Edit profile</Link>
        </div>
      )}

      <section>
        <h2 className="mb-3 text-xl font-semibold">Recommended for you</h2>
        <div className="space-y-3" aria-busy={feed.loading}>
          {feed.data?.items.map((j) => <JobCard key={j.id} job={j} score={j.score} reasons={j.reasons} />)}
          {feed.data && feed.data.items.length === 0 && (
            <Empty title="No matches yet" hint="We are still collecting openings from Sri Lankan IT companies. You will get a notification as soon as a job fits your profile." />
          )}
          {feed.error && <p role="alert" className="text-red-600">{feed.error}</p>}
          {feed.loading && <p className="text-slate-500">Loading…</p>}
        </div>
        <p className="mt-4 text-sm text-slate-500">Want to look around? <Link className="font-medium text-brand-600" to="/jobs">Browse all jobs</Link>.</p>
      </section>
    </div>
  );
}
