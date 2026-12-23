import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, timeAgo, type AdminCompany, type AdminRun, type AdminSource, type AdminStats } from '../api';
import { Badge } from '../components/ui';

type Tab = 'overview' | 'sources' | 'companies';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['sources', 'Sources'], ['companies', 'Companies']];
const SOURCE_TYPES = ['greenhouse', 'lever', 'workable', 'jsonld', 'mihcm', 'rootcode', 'workday', 'smartrecruiters', 'custom'];
const failing = (s: AdminSource) => !!s.last_status && !s.last_status.startsWith('ok');
const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

export default function Admin() {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight">Admin</h1>
      <p className="mt-1 text-slate-600">Keep the company list and job sources healthy.</p>
      <div role="tablist" className="mt-5 flex gap-1 border-b border-slate-200">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-900'}`}>{l}</button>
        ))}
      </div>
      <div className="mt-6">
        {tab === 'overview' && <Overview goto={setTab} />}
        {tab === 'sources' && <Sources />}
        {tab === 'companies' && <Companies />}
      </div>
    </div>
  );
}

function Stat({ label, value, tone = 'slate' }: { label: string; value: React.ReactNode; tone?: 'slate' | 'red' | 'amber' }) {
  const c = { slate: 'text-slate-900', red: 'text-red-600', amber: 'text-amber-600' }[tone];
  return <div className="card !p-4"><div className={`text-2xl font-bold ${c}`}>{value}</div><div className="text-sm text-slate-500">{label}</div></div>;
}

function Overview({ goto }: { goto: (t: Tab) => void }) {
  const [s, setS] = useState<AdminStats | null>(null);
  const [problems, setProblems] = useState<AdminSource[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setS(await api<AdminStats>('/admin/stats'));
      setProblems((await api<{ items: AdminSource[] }>('/admin/sources?problems=1')).items);
    } catch (e) { setError(msg(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (error) return <p role="alert" className="text-red-600">{error}</p>;
  if (!s || !problems) return <p className="text-slate-500">Loading…</p>;
  return (
    <div className="space-y-6">
      {s.demo_jobs > 0 && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <b>{s.demo_jobs} demo jobs are live.</b> They are fake and show up for everyone. Remove them before real use:
          <code className="ml-1 rounded bg-white px-1.5 py-0.5">npm run seed:demo -- --clear</code>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="People signed up" value={s.users} />
        <Stat label="Companies listed" value={s.companies} />
        <Stat label="Companies with a source" value={`${s.companies_with_sources} / ${s.companies}`} tone={s.companies_with_sources === 0 ? 'amber' : 'slate'} />
        <Stat label="Live jobs" value={s.active_jobs} />
        <Stat label="Verified companies" value={`${s.verified_companies} / ${s.companies}`} />
        <Stat label="Sources" value={s.sources} />
        <Stat label="Failing sources" value={s.failing_sources} tone={s.failing_sources ? 'red' : 'slate'} />
        <Stat label="Last fetch" value={s.last_run_at ? timeAgo(s.last_run_at) : 'Never'} />
      </div>
      <section>
        <h2 className="mb-2 text-lg font-semibold">Needs attention</h2>
        {problems.length === 0 ? (
          <p className="card text-sm text-slate-600">{s.sources === 0 ? 'No sources yet. Open Companies and use "Find sources" or add one by hand.' : 'Every source is working.'}</p>
        ) : (
          <div className="space-y-2">
            {problems.slice(0, 8).map((p) => (
              <div key={p.id} className="card !p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><b>{p.company_name}</b> <span className="text-slate-500">· {p.type} · {p.enabled ? p.last_status : 'disabled'}</span></span>
                <Badge>{p.enabled ? 'Failing' : 'Disabled'}</Badge>
              </div>
            ))}
            <button className="text-sm font-medium text-brand-600 hover:underline" onClick={() => goto('sources')}>Open sources{problems.length > 8 ? ` (${problems.length - 8} more)` : ''}</button>
          </div>
        )}
      </section>
    </div>
  );
}

function Sources() {
  const [items, setItems] = useState<AdminSource[] | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<{ id: number; text: string; bad?: boolean } | null>(null);
  const [runsOf, setRunsOf] = useState<{ id: number; runs: AdminRun[] } | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setItems((await api<{ items: AdminSource[] }>(`/admin/sources${onlyProblems ? '?problems=1' : ''}`)).items); setError(''); }
    catch (e) { setError(msg(e)); }
  }, [onlyProblems]);
  useEffect(() => { load(); }, [load]);

  async function run(s: AdminSource) {
    setBusy(s.id); setNote(null);
    try {
      const r = await api<{ ok: boolean; found: number; added: number; updated: number; expired: number; error?: string }>(`/admin/sources/${s.id}/run`, { method: 'POST' });
      setNote({ id: s.id, bad: !r.ok, text: r.ok ? `Found ${r.found} · ${r.added} new · ${r.updated} updated · ${r.expired} expired` : r.error ?? 'Failed' });
    } catch (e) { setNote({ id: s.id, bad: true, text: msg(e) }); }
    setBusy(null); load();
  }
  async function toggle(s: AdminSource) {
    try { await api(`/admin/sources/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } }); load(); } catch (e) { setError(msg(e)); }
  }
  async function remove(id: number) {
    try { await api(`/admin/sources/${id}`, { method: 'DELETE' }); setConfirm(null); load(); } catch (e) { setError(msg(e)); }
  }
  async function showRuns(id: number) {
    if (runsOf?.id === id) return setRunsOf(null);
    try { setRunsOf({ id, runs: (await api<{ items: AdminRun[] }>(`/admin/sources/${id}/runs`)).items }); } catch (e) { setError(msg(e)); }
  }

  if (!items) return <p className={error ? 'text-red-600' : 'text-slate-500'}>{error || 'Loading…'}</p>;
  return (
    <div>
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only show problems</label>
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {items.length === 0 ? <p className="card text-sm text-slate-600">{onlyProblems ? 'No problems.' : 'No sources yet. Add one from the Companies tab.'}</p> : (
        <div className="space-y-2">
          {items.map((s) => (
            <div key={s.id} className="card !p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{s.company_name} <span className="font-normal text-slate-500">· {s.type}</span></p>
                  <p className="truncate text-sm text-slate-500" title={s.url}>{s.url}</p>
                  <p className={`mt-1 text-sm ${failing(s) ? 'text-red-600' : 'text-slate-600'}`}>
                    {!s.enabled ? 'Disabled' : s.last_status ?? 'Not fetched yet'} · {s.active_jobs} live jobs{s.last_checked_at && ` · checked ${timeAgo(s.last_checked_at).toLowerCase()}`}
                  </p>
                  {note?.id === s.id && <p role="status" className={`mt-1 text-sm ${note.bad ? 'text-red-600' : 'text-emerald-700'}`}>{note.text}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn-ghost" disabled={busy !== null || !s.enabled} onClick={() => run(s)}>{busy === s.id ? 'Fetching…' : 'Fetch now'}</button>
                  <button className="btn-ghost" onClick={() => toggle(s)}>{s.enabled ? 'Disable' : 'Enable'}</button>
                  <button className="btn-ghost" onClick={() => showRuns(s.id)}>History</button>
                  {confirm === s.id ? (
                    <span className="flex items-center gap-1 text-sm">Delete and close its jobs?
                      <button className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-on-brand" onClick={() => remove(s.id)}>Delete</button>
                      <button className="btn-ghost" onClick={() => setConfirm(null)}>Keep</button></span>
                  ) : <button className="text-sm text-red-600 hover:underline" onClick={() => setConfirm(s.id)}>Delete…</button>}
                </div>
              </div>
              {runsOf?.id === s.id && (
                <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="text-slate-500"><tr><th className="py-1">When</th><th>Found</th><th>New</th><th>Updated</th><th>Expired</th><th>Result</th></tr></thead>
                  <tbody>{runsOf.runs.length === 0 ? <tr><td colSpan={6} className="py-2 text-slate-500">Never fetched.</td></tr> : runsOf.runs.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100"><td className="py-1">{new Date(r.started_at).toLocaleString()}</td><td>{r.found}</td><td>{r.new_jobs}</td><td>{r.updated}</td><td>{r.expired}</td>
                      <td className={r.error ? 'text-red-600' : 'text-emerald-700'}>{r.error ?? 'OK'}</td></tr>))}</tbody>
                </table></div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Companies() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [data, setData] = useState<{ items: AdminCompany[]; total: number } | null>(null);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(page) });
    if (q.trim()) p.set('q', q.trim());
    if (filter) p.set('filter', filter);
    try { setData(await api(`/admin/companies?${p}`)); setError(''); } catch (e) { setError(msg(e)); }
  }, [q, filter, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setPage(1); }, [q, filter]);

  async function patch(c: AdminCompany, body: Record<string, unknown>) {
    try { await api(`/admin/companies/${c.id}`, { method: 'PATCH', body }); load(); } catch (e) { setError(msg(e)); }
  }
  const pages = data ? Math.max(1, Math.ceil(data.total / 25)) : 1;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="input !w-64" placeholder="Search companies" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input !w-auto" aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All active</option><option value="no_source">No source yet</option><option value="unverified">Not verified</option><option value="inactive">Hidden</option>
        </select>
        <span className="text-sm text-slate-500">{data ? `${data.total} ${data.total === 1 ? 'company' : 'companies'}` : ''}</span>
        <button className="btn-primary ml-auto" onClick={() => setAdding((a) => !a)}>Add company</button>
      </div>
      {adding && <AddCompany onDone={() => { setAdding(false); load(); }} />}
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {!data ? <p className="text-slate-500">Loading…</p> : data.items.length === 0 ? <p className="card text-sm text-slate-600">No companies match.</p> : (
        <div className="space-y-2">
          {data.items.map((c) => (
            <div key={c.id} className="card !p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{c.name} {!c.active && <Badge>Hidden</Badge>}</p>
                  <p className="text-sm text-slate-500">{c.sources} sources · {c.active_jobs} live jobs{c.review_note && ` · ${c.review_note}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={c.verified} onChange={(e) => patch(c, { verified: e.target.checked })} /> Verified</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={c.active} onChange={(e) => patch(c, { active: e.target.checked })} /> Visible</label>
                  <button className="btn-ghost" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? 'Close' : 'Manage'}</button>
                </div>
              </div>
              {open === c.id && <Manage c={c} onChanged={load} />}
            </div>
          ))}
        </div>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

function AddCompany({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', website: '', careers_url: '', headquarters: '' });
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try { await api('/admin/companies', { method: 'POST', body: { name: f.name, website: f.website || null, careers_url: f.careers_url || null, headquarters: f.headquarters || null } }); onDone(); }
    catch (x) { setErr(msg(x)); }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={submit} className="card mb-4 grid gap-3 md:grid-cols-2">
      <div><label className="label" htmlFor="ac-n">Name</label><input id="ac-n" className="input" required maxLength={160} value={f.name} onChange={set('name')} /></div>
      <div><label className="label" htmlFor="ac-h">Headquarters</label><input id="ac-h" className="input" maxLength={100} value={f.headquarters} onChange={set('headquarters')} /></div>
      <div><label className="label" htmlFor="ac-w">Website</label><input id="ac-w" type="url" className="input" placeholder="https://" value={f.website} onChange={set('website')} /></div>
      <div><label className="label" htmlFor="ac-c">Careers page</label><input id="ac-c" type="url" className="input" placeholder="https://" value={f.careers_url} onChange={set('careers_url')} /></div>
      {err && <p role="alert" className="text-sm text-red-600 md:col-span-2">{err}</p>}
      <div className="md:col-span-2"><button className="btn-primary">Save company</button></div>
    </form>
  );
}

function Manage({ c, onChanged }: { c: AdminCompany; onChanged: () => void }) {
  const [f, setF] = useState({ name: c.name, website: c.website ?? '', careers_url: c.careers_url ?? '', headquarters: c.headquarters ?? '', review_note: c.review_note ?? '' });
  const [type, setType] = useState('greenhouse');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault(); setNote(null);
    try {
      await api(`/admin/companies/${c.id}`, { method: 'PATCH', body: { name: f.name.trim(), website: f.website || null, careers_url: f.careers_url || null, headquarters: f.headquarters || null, review_note: f.review_note || null } });
      setNote({ text: 'Saved.' }); onChanged();
    } catch (x) { setNote({ text: msg(x), bad: true }); }
  }
  async function addSource(e: React.FormEvent) {
    e.preventDefault(); setNote(null);
    try { await api(`/admin/companies/${c.id}/sources`, { method: 'POST', body: { type, url } }); setUrl(''); setNote({ text: 'Source added. Fetch it from the Sources tab.' }); onChanged(); }
    catch (x) { setNote({ text: msg(x), bad: true }); }
  }
  async function detect() {
    setBusy(true); setNote(null);
    try {
      const r = await api<{ sources: { type: string; url: string }[]; note?: string }>(`/admin/companies/${c.id}/detect`, { method: 'POST' });
      setNote({ text: r.sources.length ? `Found ${r.sources.length}: ${r.sources.map((s) => s.type).join(', ')}. Added to Sources.` : `Nothing found${r.note ? `: ${r.note.replace(/\.$/, '')}` : ''}.`, bad: !r.sources.length });
      onChanged();
    } catch (x) { setNote({ text: msg(x), bad: true }); }
    setBusy(false);
  }

  return (
    <div className="mt-4 grid gap-6 border-t border-slate-100 pt-4 md:grid-cols-2">
      <form onSubmit={save} className="space-y-3">
        <div><label className="label" htmlFor={`nm${c.id}`}>Company name</label><input id={`nm${c.id}`} className="input" required maxLength={160} value={f.name} onChange={set('name')} />
          <p className="mt-1 text-xs text-slate-500">The page address stays the same when you rename, so existing links keep working.</p></div>
        <div><label className="label" htmlFor={`w${c.id}`}>Website</label><input id={`w${c.id}`} type="url" className="input" value={f.website} onChange={set('website')} /></div>
        <div><label className="label" htmlFor={`c${c.id}`}>Careers page</label><input id={`c${c.id}`} type="url" className="input" value={f.careers_url} onChange={set('careers_url')} /></div>
        <div><label className="label" htmlFor={`h${c.id}`}>Headquarters</label><input id={`h${c.id}`} className="input" value={f.headquarters} onChange={set('headquarters')} /></div>
        <div><label className="label" htmlFor={`n${c.id}`}>Review note</label><input id={`n${c.id}`} className="input" maxLength={1000} value={f.review_note} onChange={set('review_note')} /></div>
        <button className="btn-primary">Save details</button>
      </form>
      <div className="space-y-4">
        <div>
          <p className="label">Find job sources automatically</p>
          <p className="mb-2 text-xs text-slate-500">Reads the careers page and obeys robots.txt. Greenhouse, Lever, Workable, SmartRecruiters, Workday, MiHCM and structured job data are recognised.</p>
          <button className="btn-ghost" disabled={busy || (!c.website && !c.careers_url)} onClick={detect}>{busy ? 'Looking…' : 'Find sources'}</button>
        </div>
        <form onSubmit={addSource}>
          <p className="label">Add a source by hand</p>
          <div className="flex gap-2">
            <select aria-label="Source type" className="input !w-auto" value={type} onChange={(e) => setType(e.target.value)}>{SOURCE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <input aria-label="Source URL" type="url" required className="input" placeholder="https://boards.greenhouse.io/company" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button className="btn-ghost">Add</button>
          </div>
        </form>
        {note && <p role="status" className={`text-sm ${note.bad ? 'text-red-600' : 'text-emerald-700'}`}>{note.text}</p>}
      </div>
    </div>
  );
}
