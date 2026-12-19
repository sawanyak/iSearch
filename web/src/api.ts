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
