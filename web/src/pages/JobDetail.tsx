import { Link, useParams } from 'react-router-dom';
import { safeUrl, timeAgo, type JobDetail } from '../api';
import { useFetch, useTitle } from '../hooks';
import { Badge, Initials, label } from '../components/ui';
import TrackButton from '../components/TrackButton';

export default function JobDetailPage() {
  const { id } = useParams();
  const { data: j, loading, error } = useFetch<JobDetail>(`/jobs/${id}`);
  useTitle(j ? `${j.title} at ${j.company_name}` : null);
  if (loading) return <p className="text-slate-500">Loading…</p>;
  if (error || !j) return <div className="card text-center"><p className="font-semibold">Job not found</p><Link to="/jobs" className="mt-2 inline-block text-brand-600">Back to jobs</Link></div>;
  const apply = safeUrl(j.apply_url);
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/jobs" className="text-sm text-slate-500 hover:text-slate-900">← All jobs</Link>
      <div className="card mt-3 space-y-5">
        <div className="flex items-start gap-4">
          <Initials name={j.company_name} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold">{j.title}</h1>
            <p className="mt-1 text-slate-600"><Link to={`/companies/${j.company_slug}`} className="font-medium hover:text-brand-600">{j.company_name}</Link>{j.location && ` · ${j.location}`}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {j.job_type && <Badge tone="brand">{label(j.job_type)}</Badge>}
          {j.work_mode && <Badge>{label(j.work_mode)}</Badge>}
          {j.level && <Badge>{j.level}</Badge>}
          {j.posted_at && <Badge>Posted {timeAgo(j.posted_at)}</Badge>}
          {j.status === 'expired' && <Badge>No longer listed</Badge>}
        </div>
        {j.description && <p className="whitespace-pre-line text-slate-700">{j.description}</p>}
        {j.skills.length > 0 && <div><h2 className="mb-2 text-sm font-semibold">Skills</h2><div className="flex flex-wrap gap-1.5">{j.skills.map((s) => <Badge key={s}>{s}</Badge>)}</div></div>}
        <div className="flex flex-wrap items-center gap-3">
          {apply && <a href={apply} target="_blank" rel="noopener noreferrer" className="btn-primary">Apply on company site ↗</a>}
          <TrackButton jobId={j.id} />
        </div>
        <p className="text-xs text-slate-400">You will leave iSearch to apply. Last checked {timeAgo(j.last_seen_at).toLowerCase()}.</p>
      </div>
    </div>
  );
}
