import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Profile } from '../api';

export default function Dashboard() {
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => { api<Profile>('/profile').then(setP).catch(() => {}); }, []);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Hi{p?.full_name ? `, ${p.full_name.split(' ')[0]}` : ''}</h1>
        <p className="mt-1 text-slate-600">Your job matches will appear here.</p>
      </div>
      <div className="card border-dashed text-center">
        <p className="font-semibold">No jobs yet</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">We are still collecting openings from Sri Lankan IT companies. Your profile is saved, so you will see matches and get notified as soon as they arrive.</p>
      </div>
      {p && (
        <div className="card">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Looking for</h2>
            <Link to="/settings" className="text-sm font-medium text-brand-600">Edit profile</Link>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {[...p.roles, ...p.locations, ...p.work_modes].map((t) => <span key={t} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{t}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
