import { useEffect, useState } from 'react';
import type { Job, Page } from '../api';
import { useDebounced, useFetch, useUrlFilters } from '../hooks';
import { Empty, JobCard, Pager } from '../components/ui';

const selects = {
  job_type: [['', 'Any type'], ['internship', 'Internship'], ['graduate', 'Graduate'], ['junior', 'Junior']],
  work_mode: [['', 'Any mode'], ['onsite', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']],
} as const;

export default function Jobs() {
  const { values, set, page } = useUrlFilters(['q', 'location', 'job_type', 'work_mode']);
  const [q, setQ] = useState(values.q);
  const [loc, setLoc] = useState(values.location);
  const dq = useDebounced(q), dl = useDebounced(loc);
  useEffect(() => { if (dq !== values.q || dl !== values.location) set({ q: dq, location: dl }); }, [dq, dl]); // eslint-disable-line

  const qs = new URLSearchParams({ ...(values.q && { q: values.q }), ...(values.location && { location: values.location }),
    ...(values.job_type && { job_type: values.job_type }), ...(values.work_mode && { work_mode: values.work_mode }), page: String(page) });
  const { data, loading, error } = useFetch<Page<Job>>(`/jobs?${qs}`);

  return (
    <div>
      <h1 className="text-3xl font-bold">Jobs</h1>
      <p className="mt-1 text-slate-600">Openings at Sri Lankan IT companies.</p>
      <div className="card mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input className="input" placeholder="Role, skill or keyword" aria-label="Search jobs" value={q} onChange={(e) => setQ(e.target.value)} />
        <input className="input" placeholder="Location" aria-label="Location" value={loc} onChange={(e) => setLoc(e.target.value)} />
        {(Object.keys(selects) as (keyof typeof selects)[]).map((k) => (
          <select key={k} className="input" aria-label={k} value={values[k]} onChange={(e) => set({ [k]: e.target.value })}>
            {selects[k].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        ))}
      </div>
      <div className="mt-6 space-y-3" aria-busy={loading}>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        {data && <p className="text-sm text-slate-500">{data.total} {data.total === 1 ? 'job' : 'jobs'}</p>}
        {data?.items.map((j) => <JobCard key={j.id} job={j} />)}
        {data && data.items.length === 0 && <Empty title="No jobs match" hint="Try fewer filters, or check back soon: new openings are added regularly." />}
        {loading && !data && <p className="text-slate-500">Loading…</p>}
      </div>
      {data && <Pager data={data} onPage={(p) => set({ page: String(p) })} />}
    </div>
  );
}
