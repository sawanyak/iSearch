import { Link } from 'react-router-dom';
import { safeUrl, timeAgo, type Job, type Page } from '../api';

export const Badge = ({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'brand' | 'green' }) => {
  const c = { slate: 'bg-slate-100 text-slate-700', brand: 'bg-brand-50 text-brand-700', green: 'bg-emerald-50 text-emerald-700' }[tone];
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${c}`}>{children}</span>;
};

export const Initials = ({ name }: { name: string }) => (
  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-sm font-bold text-brand-700">
    {name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
  </span>
);

const labels: Record<string, string> = { onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote', internship: 'Internship', graduate: 'Graduate', junior: 'Junior', other: 'Other' };
export const label = (v: string | null) => (v ? labels[v] ?? v : '');

export function ScoreBadge({ score }: { score: number }) {
  const tone = score >= 80 ? 'bg-emerald-50 text-emerald-700' : score >= 60 ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700';
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{score}% match</span>;
}

export function JobCard({ job, showCompany = true, score, reasons }: { job: Job; showCompany?: boolean; score?: number; reasons?: string[] }) {
  const apply = safeUrl(job.apply_url);
  return (
    <div className="card flex flex-col gap-3 transition hover:border-brand-500/40 sm:flex-row sm:items-center">
      {showCompany && <Initials name={job.company_name} />}
      <div className="min-w-0 flex-1">
        <Link to={`/jobs/${job.id}`} className="block truncate font-semibold text-slate-900 hover:text-brand-600">{job.title}</Link>
        <p className="mt-0.5 text-sm text-slate-500">
          {showCompany && <Link to={`/companies/${job.company_slug}`} className="hover:text-brand-600">{job.company_name}</Link>}
          {showCompany && job.location && ' · '}{job.location}
          {job.posted_at && ` · ${timeAgo(job.posted_at)}`}
        </p>
        {reasons && reasons.length > 0 && <p className="mt-1 text-xs text-slate-500">{reasons.join(' · ')}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {score !== undefined && <ScoreBadge score={score} />}
          {job.job_type && <Badge tone="brand">{label(job.job_type)}</Badge>}
          {job.work_mode && <Badge>{label(job.work_mode)}</Badge>}
          {job.skills.slice(0, 4).map((s) => <Badge key={s}>{s}</Badge>)}
        </div>
      </div>
      {apply && <a href={apply} target="_blank" rel="noopener noreferrer" className="btn-ghost shrink-0">Apply ↗</a>}
    </div>
  );
}

export function Pager<T>({ data, onPage }: { data: Page<T>; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  if (pages <= 1) return null;
  return (
    <div className="mt-6 flex items-center justify-between text-sm">
      <button className="btn-ghost" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>← Previous</button>
      <span className="text-slate-500">Page {data.page} of {pages}</span>
      <button className="btn-ghost" disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}>Next →</button>
    </div>
  );
}

export const Empty = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="card border-dashed py-12 text-center"><p className="font-semibold">{title}</p>{hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}</div>
);
