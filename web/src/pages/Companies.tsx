import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Company, Page } from '../api';
import { useDebounced, useFetch, useUrlFilters } from '../hooks';
import { Badge, Empty, Initials, Pager } from '../components/ui';

export default function Companies() {
  const { values, set, page } = useUrlFilters(['q', 'city', 'hiring']);
  const [q, setQ] = useState(values.q);
  const dq = useDebounced(q);
  useEffect(() => { if (dq !== values.q) set({ q: dq }); }, [dq]); // eslint-disable-line
  const cities = useFetch<{ city: string; n: number }[]>('/companies/cities').data ?? [];
  const qs = new URLSearchParams({ ...(values.q && { q: values.q }), ...(values.city && { city: values.city }),
    ...(values.hiring && { hiring: '1' }), page: String(page), limit: '24' });
  const { data, loading, error } = useFetch<Page<Company>>(`/companies?${qs}`);

  return (
    <div>
      <h1 className="text-3xl font-bold">Companies</h1>
      <p className="mt-1 text-slate-600">IT companies in Sri Lanka, from the SLASSCOM member directory.</p>
      <div className="card mt-6 grid items-center gap-3 sm:grid-cols-[1fr_12rem_auto]">
        <input className="input" placeholder="Search companies" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="City" value={values.city} onChange={(e) => set({ city: e.target.value })}>
          <option value="">All cities</option>
          {cities.map((c) => <option key={c.city} value={c.city}>{c.city} ({c.n})</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!values.hiring} onChange={(e) => set({ hiring: e.target.checked ? '1' : '' })} /> Hiring now</label>
      </div>
      {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
      {data && <p className="mt-6 text-sm text-slate-500">{data.total} companies</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy={loading}>
        {data?.items.map((c) => (
          <Link key={c.id} to={`/companies/${c.slug}`} className="card flex items-start gap-3 transition hover:border-brand-500/40">
            <Initials name={c.name} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{c.name}</p>
              <p className="text-sm text-slate-500">{c.headquarters ?? 'Sri Lanka'}</p>
              <div className="mt-2">{c.open_jobs > 0 ? <Badge tone="green">{c.open_jobs} open {c.open_jobs === 1 ? 'job' : 'jobs'}</Badge> : <Badge>No listed openings</Badge>}</div>
            </div>
          </Link>
        ))}
      </div>
      {data && data.items.length === 0 && <Empty title="No companies found" hint="Try a different search." />}
      {data && <Pager data={data} onPage={(p) => set({ page: String(p) })} />}
    </div>
  );
}
