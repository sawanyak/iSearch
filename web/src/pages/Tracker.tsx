import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  api, ApiError, APP_STATUSES, STATUS_LABEL, safeUrl, timeAgo,
  type AppStatus, type Application, type ApplicationDetail,
} from '../api';
import { Badge } from '../components/ui';

const COLUMN_TONE: Record<AppStatus, string> = {
  saved: 'bg-slate-100', applied: 'bg-brand-50', interview: 'bg-amber-50', offer: 'bg-emerald-50', rejected: 'bg-red-50', withdrawn: 'bg-slate-100',
};

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const isDue = (a: Application) => !!a.reminder_at && new Date(a.reminder_at).getTime() <= Date.now() && !['rejected', 'withdrawn'].includes(a.status);

export default function Tracker() {
  const [items, setItems] = useState<Application[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropOn, setDropOn] = useState<AppStatus | null>(null);

  const load = useCallback(async () => {
    try { setItems((await api<{ items: Application[] }>('/applications')).items); setError(''); }
    catch { setError('Could not load your applications. Refresh to try again.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function move(a: Application, status: AppStatus) {
    if (a.status === status) return;
    const before = items;
    setItems((cur) => cur && cur.map((x) => (x.id === a.id ? { ...x, status } : x))); // optimistic, rolled back on failure
    try { await api(`/applications/${a.id}`, { method: 'PATCH', body: { status } }); load(); }
    catch (e) { setItems(before); setError(e instanceof ApiError ? e.message : 'Could not move that application.'); }
  }

  if (!items) return <p className={error ? 'text-red-600' : 'text-slate-500'} role={error ? 'alert' : undefined}>{error || 'Loading…'}</p>;

  const due = items.filter(isDue);
  const byStatus = (s: AppStatus) => items.filter((a) => a.status === s);
  const active = items.filter((a) => ['applied', 'interview', 'offer'].includes(a.status)).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Application tracker</h1>
          <p className="mt-1 text-slate-600">{items.length === 0 ? 'Keep every application in one place.' : `${items.length} tracked · ${active} in progress`}</p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(true)}>Add application</button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {due.length > 0 && (
        <div role="status" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="font-semibold text-amber-900">{due.length === 1 ? '1 reminder is due' : `${due.length} reminders are due`}</p>
          <ul className="mt-1 space-y-0.5 text-sm text-amber-900">
            {due.map((a) => <li key={a.id}><button className="underline" onClick={() => setOpen(a.id)}>{a.job_title} at {a.company_name}</button></li>)}
          </ul>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card mt-8 text-center">
          <p className="font-semibold">Nothing tracked yet</p>
          <p className="mt-1 text-sm text-slate-600">Save a job from its page, or add an application you already sent.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Link to="/jobs" className="btn-primary">Browse jobs</Link>
            <button className="btn-ghost" onClick={() => setAdding(true)}>Add application</button>
          </div>
        </div>
      ) : (
        <div className="-mx-4 mt-6 overflow-x-auto px-4 pb-4">
          {/* Phones: columns stack, and empty ones are hidden. From md up it is a six-column board that scrolls sideways if needed. */}
          <div className="grid grid-cols-1 gap-3 md:min-w-[1080px] md:grid-cols-6">
            {APP_STATUSES.map((s) => (
              <section key={s} aria-label={STATUS_LABEL[s]}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setDropOn(s); } }}
                onDragLeave={() => setDropOn((d) => (d === s ? null : d))}
                onDrop={(e) => { e.preventDefault(); const a = items.find((x) => x.id === dragId); setDropOn(null); setDragId(null); if (a) move(a, s); }}
                className={`rounded-xl p-2 ${COLUMN_TONE[s]} ${dropOn === s ? 'ring-2 ring-brand-500' : ''} ${byStatus(s).length === 0 ? 'hidden md:block' : ''}`}>
                <h2 className="flex items-center justify-between px-1 py-1 text-sm font-semibold text-slate-700">
                  {STATUS_LABEL[s]} <span className="rounded-full bg-white px-2 text-xs text-slate-500">{byStatus(s).length}</span>
                </h2>
                <ul className="mt-1 space-y-2">
                  {byStatus(s).map((a) => (
                    <li key={a.id} draggable onDragStart={() => setDragId(a.id)} onDragEnd={() => { setDragId(null); setDropOn(null); }}
                      className={`rounded-lg border border-slate-200 bg-white p-3 shadow-sm ${dragId === a.id ? 'opacity-50' : ''}`}>
                      <button className="block w-full text-left" onClick={() => setOpen(a.id)}>
                        <span className="block text-sm font-semibold text-slate-900">{a.job_title}</span>
                        <span className="block text-xs text-slate-500">{a.company_name}</span>
                      </button>
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {a.job_status === 'expired' && <Badge>Job closed</Badge>}
                        {isDue(a) && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Reminder due</span>}
                        {!isDue(a) && a.reminder_at && !a.reminder_sent_at && <span className="text-xs text-slate-500">Remind {fmtDateTime(a.reminder_at)}</span>}
                      </div>
                      <select aria-label={`Move ${a.job_title} to`} className="input mt-2 !py-1 !text-xs" value={a.status} onChange={(e) => move(a, e.target.value as AppStatus)}>
                        {APP_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}

      {adding && <AddDialog onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
      {open !== null && <DetailDialog id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-20 grid place-items-center overflow-y-auto bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="card w-full max-w-lg">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">{title}</h2>
          <button className="text-slate-400 hover:text-slate-700" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState({ company_name: '', job_title: '', apply_url: '', status: 'applied' as AppStatus, applied_at: '', notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await api('/applications', { method: 'POST', body: { ...f, apply_url: f.apply_url || null, applied_at: f.applied_at || null, notes: f.notes || null } });
      onAdded();
    } catch (x) { setErr(x instanceof ApiError ? x.message : 'Could not save.'); setBusy(false); }
  }
  return (
    <Dialog title="Add application" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div><label className="label" htmlFor="a-co">Company</label><input id="a-co" className="input" required maxLength={160} value={f.company_name} onChange={set('company_name')} /></div>
        <div><label className="label" htmlFor="a-ti">Job title</label><input id="a-ti" className="input" required maxLength={200} value={f.job_title} onChange={set('job_title')} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="a-st">Status</label>
            <select id="a-st" className="input" value={f.status} onChange={set('status')}>{APP_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
          <div><label className="label" htmlFor="a-da">Date applied</label><input id="a-da" type="date" className="input" value={f.applied_at} onChange={set('applied_at')} /></div>
        </div>
        <div><label className="label" htmlFor="a-ur">Link (optional)</label><input id="a-ur" type="url" className="input" placeholder="https://" value={f.apply_url} onChange={set('apply_url')} /></div>
        <div><label className="label" htmlFor="a-no">Notes (optional)</label><textarea id="a-no" className="input" rows={3} maxLength={5000} value={f.notes} onChange={set('notes')} /></div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>Save</button></div>
      </form>
    </Dialog>
  );
}

function DetailDialog({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const [a, setA] = useState<ApplicationDetail | null>(null);
  const [notes, setNotes] = useState('');
  const [reminder, setReminder] = useState('');
  const [appliedAt, setAppliedAt] = useState('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Fill the edit boxes from the server only on first load. After a save, refresh the read-only parts
  // (history, status) but leave whatever the person has typed in the other boxes alone.
  const load = useCallback(async (fillDrafts: boolean) => {
    try {
      const d = await api<ApplicationDetail>(`/applications/${id}`);
      setA(d);
      if (fillDrafts) { setNotes(d.notes ?? ''); setReminder(toLocalInput(d.reminder_at)); setAppliedAt(d.applied_at ?? ''); }
      return d;
    } catch { setErr('Could not load this application.'); return null; }
  }, [id]);
  useEffect(() => { load(true); }, [load]);

  async function save(body: Record<string, unknown>) {
    setErr(''); setSaved(false);
    try {
      await api(`/applications/${id}`, { method: 'PATCH', body });
      const d = await load(false);
      // Moving a job out of "saved" stamps today's date on the server: show it unless the person typed their own.
      if (d && 'status' in body && appliedAt === (a?.applied_at ?? '')) setAppliedAt(d.applied_at ?? '');
      if ('reminder_at' in body) setReminder(toLocalInput((body.reminder_at as string | null) ?? null));
      if ('applied_at' in body && !body.applied_at) setAppliedAt('');
      onChanged(); setSaved(true);
    }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not save.'); }
  }
  async function remove() {
    try { await api(`/applications/${id}`, { method: 'DELETE' }); onChanged(); onClose(); }
    catch { setErr('Could not delete.'); }
  }

  if (!a) return <Dialog title="Application" onClose={onClose}><p className={err ? 'text-red-600' : 'text-slate-500'}>{err || 'Loading…'}</p></Dialog>;
  const link = safeUrl(a.apply_url);
  return (
    <Dialog title={a.job_title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-slate-600">
          {a.company_slug ? <Link to={`/companies/${a.company_slug}`} className="font-medium hover:text-brand-600">{a.company_name}</Link> : a.company_name}
          {a.job_id && <> · <Link to={`/jobs/${a.job_id}`} className="text-brand-600 hover:underline">View job</Link></>}
          {link && <> · <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">Apply link ↗</a></>}
        </p>
        {a.job_status === 'expired' && <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">This job is no longer listed by the company.</p>}

        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="d-st">Status</label>
            <select id="d-st" className="input" value={a.status} onChange={(e) => save({ status: e.target.value })}>{APP_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
          <div><label className="label" htmlFor="d-da">Date applied</label>
            <input id="d-da" type="date" className="input" value={appliedAt} onChange={(e) => setAppliedAt(e.target.value)} onBlur={() => appliedAt !== (a.applied_at ?? '') && save({ applied_at: appliedAt || null })} /></div>
        </div>

        <div>
          <label className="label" htmlFor="d-re">Remind me by email</label>
          <div className="flex gap-2">
            <input id="d-re" type="datetime-local" className="input" value={reminder} onChange={(e) => setReminder(e.target.value)} />
            <button className="btn-ghost" onClick={() => save({ reminder_at: reminder ? new Date(reminder).toISOString() : null })}>Set</button>
            {a.reminder_at && <button className="btn-ghost" onClick={() => save({ reminder_at: null })}>Clear</button>}
          </div>
          {a.reminder_at && <p className="mt-1 text-xs text-slate-500">{a.reminder_sent_at ? 'Sent' : 'Will send'} {fmtDateTime(a.reminder_at)}. Turn emails off in your profile to see reminders here only.</p>}
        </div>

        <div>
          <label className="label" htmlFor="d-no">Notes</label>
          <textarea id="d-no" className="input" rows={4} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (a.notes ?? '') && save({ notes })} placeholder="Contacts, interview dates, questions to ask…" />
        </div>

        <div>
          <h3 className="mb-1 text-sm font-semibold">History</h3>
          <ol className="space-y-1 text-sm text-slate-600">
            {a.events.map((e, i) => <li key={i}>{STATUS_LABEL[e.status]} <span className="text-slate-400">· {fmtDate(e.created_at)} ({timeAgo(e.created_at).toLowerCase()})</span></li>)}
          </ol>
        </div>

        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        {saved && !err && <p role="status" className="text-sm text-emerald-700">Saved.</p>}

        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          {confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">Delete this application and its history?
              <button className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-on-brand" onClick={remove}>Delete</button>
              <button className="btn-ghost" onClick={() => setConfirmDelete(false)}>Keep</button></span>
          ) : <button className="text-sm text-red-600 hover:underline" onClick={() => setConfirmDelete(true)}>Delete…</button>}
          <button className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </Dialog>
  );
}
