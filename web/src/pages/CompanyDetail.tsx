import { Link, useParams } from 'react-router-dom';
import { safeUrl, type CompanyDetail } from '../api';
import { useFetch, useTitle } from '../hooks';
import { Badge, Empty, Initials, JobCard } from '../components/ui';

export default function CompanyDetailPage() {
  const { slug } = useParams();
  const { data: c, loading, error } = useFetch<CompanyDetail>(`/companies/${slug}`);
  useTitle(c?.name);
  if (loading) return <p className="text-slate-500">Loading…</p>;
  if (error || !c) return <div className="card text-center"><p className="font-semibold">Company not found</p><Link to="/companies" className="mt-2 inline-block text-brand-600">Back to companies</Link></div>;
  const site = safeUrl(c.website), careers = safeUrl(c.careers_url);
  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/companies" className="text-sm text-slate-500 hover:text-slate-900">← All companies</Link>
      <div className="card mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
        <Initials name={c.name} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{c.name}</h1>
          <p className="text-slate-600">{c.headquarters ?? 'Sri Lanka'}{c.size && ` · ${c.size}`}{c.founded_year && ` · Founded ${c.founded_year}`}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{[...c.industries, ...c.tech_stack].map((t) => <Badge key={t}>{t}</Badge>)}</div>
        </div>
        <div className="flex gap-2">
          {careers && <a className="btn-primary" href={careers} target="_blank" rel="noopener noreferrer">Careers ↗</a>}
          {site && <a className="btn-ghost" href={site} target="_blank" rel="noopener noreferrer">Website ↗</a>}
        </div>
      </div>
      {c.description && <p className="mt-4 text-slate-700">{c.description}</p>}
      {!c.verified && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Details for this company come from the SLASSCOM directory and have not been verified yet.</p>}
      <h2 className="mb-3 mt-8 text-xl font-semibold">Open positions</h2>
      <div className="space-y-3">
        {c.jobs.map((j) => <JobCard key={j.id} job={j} showCompany={false} />)}
        {c.jobs.length === 0 && <Empty title="No listed openings right now" hint={careers || site ? 'Check the company site for the latest roles.' : undefined} />}
      </div>
    </div>
  );
}
