export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? 'GET',
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong');
  return data as T;
}

export type Profile = {
  full_name: string | null; university: string | null; graduation_year: number | null;
  experience_level: 'intern' | 'graduate' | 'junior'; roles: string[]; skills: string[]; locations: string[];
  work_modes: string[]; job_types: string[]; notify_in_app: boolean; notify_email: boolean;
  digest_frequency: 'instant' | 'daily'; match_threshold: number;
};
export type Me = { id: number; email: string; is_admin: boolean; onboarded: boolean };

export type Job = {
  id: number; title: string; location: string | null; work_mode: 'onsite' | 'hybrid' | 'remote' | null;
  job_type: string | null; level: string | null; skills: string[]; apply_url: string; posted_at: string | null;
  first_seen_at: string; last_seen_at: string; company_id: number; company_name: string; company_slug: string;
};
export type JobDetail = Job & { status: 'active' | 'expired'; description: string | null; valid_through: string | null; company_website: string | null; company_hq: string | null };
export type Company = {
  id: number; name: string; slug: string; website: string | null; careers_url: string | null; headquarters: string | null;
  industries: string[]; verified: boolean; open_jobs: number;
};
export type CompanyDetail = Omit<Company, 'open_jobs'> & {
  description: string | null; size: string | null; founded_year: number | null; tech_stack: string[]; jobs: Job[];
};
export type Page<T> = { items: T[]; total: number; page: number; limit: number };

// Only ever link out to http(s) URLs, whatever the data says.
export const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

export function timeAgo(iso: string | null) {
  if (!iso) return '';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? '1 day ago' : d < 30 ? `${d} days ago` : `${Math.floor(d / 30)} mo ago`;
}

export type Recommended = Job & { score: number; reasons: string[] };
export type NotificationItem = {
  id: number; score: number; reasons: string[]; read_at: string | null; created_at: string; job_id: number; title: string;
  location: string | null; work_mode: string | null; job_type: string | null; job_active: boolean; company_name: string; company_slug: string;
};

export const APP_STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
export type AppStatus = (typeof APP_STATUSES)[number];
export const STATUS_LABEL: Record<AppStatus, string> = {
  saved: 'Saved', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected', withdrawn: 'Withdrawn',
};
export type Application = {
  id: number; job_id: number | null; company_name: string; job_title: string; apply_url: string | null; status: AppStatus;
  applied_at: string | null; notes: string | null; reminder_at: string | null; reminder_sent_at: string | null;
  created_at: string; updated_at: string; job_status: 'active' | 'expired' | null; company_slug: string | null;
};
export type ApplicationDetail = Application & { events: { status: AppStatus; created_at: string }[] };

export type AdminStats = {
  users: number; companies: number; verified_companies: number; companies_with_sources: number; active_jobs: number; demo_jobs: number;
  sources: number; disabled_sources: number; failing_sources: number; last_run_at: string | null;
};
export type AdminSource = {
  id: number; company_id: number; company_name: string; company_slug: string; type: string; url: string; enabled: boolean;
  robots_allowed: boolean | null; last_checked_at: string | null; last_status: string | null; active_jobs: number;
};
export type AdminCompany = {
  id: number; name: string; slug: string; website: string | null; careers_url: string | null; headquarters: string | null;
  description: string | null; verified: boolean; active: boolean; source: string | null; review_note: string | null; sources: number; active_jobs: number;
};
export type AdminRun = { id: number; started_at: string; finished_at: string | null; found: number; new_jobs: number; updated: number; expired: number; error: string | null };
