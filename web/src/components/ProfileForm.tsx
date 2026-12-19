import { useState, type FormEvent } from 'react';
import { api, type Profile } from '../api';
import { ChipInput, ToggleGroup } from './ChipInput';

const ROLES = ['frontend developer', 'backend developer', 'full stack developer', 'mobile developer', 'qa engineer', 'devops engineer', 'data engineer', 'data scientist', 'ui/ux designer', 'business analyst'];
const SKILLS = ['javascript', 'typescript', 'react', 'node.js', 'python', 'java', 'sql', 'c#', 'flutter', 'docker', 'aws', 'git'];
const LOCATIONS = ['colombo', 'malabe', 'kandy', 'jaffna', 'galle', 'remote'];

export const emptyProfile: Profile = {
  full_name: '', university: '', graduation_year: null, experience_level: 'intern', roles: [], skills: [], locations: [],
  work_modes: [], job_types: [], notify_in_app: true, notify_email: true, digest_frequency: 'instant', match_threshold: 60,
};

export default function ProfileForm({ initial, onSaved, submitLabel }: {
  initial: Profile | null; onSaved: (p: Profile) => void; submitLabel: string;
}) {
  const [p, setP] = useState<Profile>({ ...emptyProfile, ...(initial ?? {}), full_name: initial?.full_name ?? '', university: initial?.university ?? '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((s) => ({ ...s, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    if (!p.roles.length) return setError('Choose at least one role you are looking for');
    setBusy(true);
    try {
      const saved = await api<Profile>('/profile', { method: 'PUT', body: { ...p, university: p.university || null } });
      onSaved(saved);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <section className="card space-y-4">
        <h2 className="text-lg font-semibold">About you</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="fn">Full name</label>
            <input id="fn" className="input" required value={p.full_name ?? ''} onChange={(e) => set('full_name', e.target.value)} /></div>
          <div><label className="label" htmlFor="uni">University</label>
            <input id="uni" className="input" value={p.university ?? ''} onChange={(e) => set('university', e.target.value)} /></div>
          <div><label className="label" htmlFor="gy">Graduation year</label>
            <input id="gy" className="input" type="number" min={2000} max={2100} value={p.graduation_year ?? ''}
              onChange={(e) => set('graduation_year', e.target.value ? Number(e.target.value) : null)} /></div>
          <div><span className="label">I am looking for</span>
            <ToggleGroup single value={[p.experience_level]} onChange={(v) => set('experience_level', v[0] as Profile['experience_level'])}
              options={[{ value: 'intern', label: 'Internship' }, { value: 'graduate', label: 'Graduate' }, { value: 'junior', label: 'Junior' }]} /></div>
        </div>
      </section>

      <section className="card space-y-5">
        <h2 className="text-lg font-semibold">What you want</h2>
        <div><span className="label">Job roles <span className="font-normal text-slate-400">(type and press Enter)</span></span>
          <ChipInput value={p.roles} onChange={(v) => set('roles', v)} suggestions={ROLES} placeholder="e.g. backend developer" /></div>
        <div><span className="label">Skills</span>
          <ChipInput value={p.skills} onChange={(v) => set('skills', v)} suggestions={SKILLS} placeholder="e.g. react" /></div>
        <div><span className="label">Preferred locations</span>
          <ChipInput value={p.locations} onChange={(v) => set('locations', v)} suggestions={LOCATIONS} placeholder="e.g. colombo" /></div>
        <div><span className="label">Work mode</span>
          <ToggleGroup value={p.work_modes} onChange={(v) => set('work_modes', v)}
            options={[{ value: 'onsite', label: 'On-site' }, { value: 'hybrid', label: 'Hybrid' }, { value: 'remote', label: 'Remote' }]} /></div>
        <div><span className="label">Job types</span>
          <ToggleGroup value={p.job_types} onChange={(v) => set('job_types', v)}
            options={[{ value: 'internship', label: 'Internship' }, { value: 'graduate', label: 'Graduate programme' }, { value: 'junior', label: 'Junior role' }]} /></div>
      </section>

      <section className="card space-y-5">
        <h2 className="text-lg font-semibold">Notifications</h2>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.notify_in_app} onChange={(e) => set('notify_in_app', e.target.checked)} /> In-app</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.notify_email} onChange={(e) => set('notify_email', e.target.checked)} /> Email</label>
        </div>
        <div><span className="label">Email frequency</span>
          <ToggleGroup single value={[p.digest_frequency]} onChange={(v) => set('digest_frequency', v[0] as Profile['digest_frequency'])}
            options={[{ value: 'instant', label: 'As they match' }, { value: 'daily', label: 'Daily digest' }]} /></div>
        <div><label className="label" htmlFor="thr">Minimum match score: <b>{p.match_threshold}</b></label>
          <input id="thr" type="range" min={0} max={100} step={5} value={p.match_threshold} className="w-full accent-brand-600"
            onChange={(e) => set('match_threshold', Number(e.target.value))} />
          <p className="text-xs text-slate-500">Higher means fewer, closer matches.</p></div>
      </section>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button className="btn-primary px-6 py-3" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  );
}
