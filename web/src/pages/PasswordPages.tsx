import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api('/auth/forgot', { method: 'POST', body: { email } }); setSent(true); } catch (err: any) { setError(err.message); }
  }
  return (
    <div className="mx-auto max-w-md">
      <div className="card space-y-4">
        <h1 className="text-2xl font-bold">Forgot your password?</h1>
        {sent ? (
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">If an account exists for that email, a reset link is on its way. It works for one hour.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-slate-500">Enter your email and we will send you a link to set a new password.</p>
            <div><label className="label" htmlFor="fe">Email</label><input id="fe" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button className="btn-primary w-full">Send reset link</button>
          </form>
        )}
        <p className="text-center text-sm"><Link className="font-medium text-brand-600" to="/login">Back to log in</Link></p>
      </div>
    </div>
  );
}

export function ResetPassword() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    try { await api('/auth/reset', { method: 'POST', body: { token, password } }); await refresh(); nav('/dashboard'); } catch (err: any) { setError(err.message); }
  }
  return (
    <div className="mx-auto max-w-md">
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-2xl font-bold">Set a new password</h1>
        {!token && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">This link is missing its token. Request a new one.</p>}
        <div><label className="label" htmlFor="np">New password</label>
          <input id="np" type="password" required minLength={8} autoComplete="new-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p></div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error} <Link className="font-medium underline" to="/forgot">Request a new link</Link></p>}
        <button className="btn-primary w-full" disabled={!token}>Save new password</button>
      </form>
    </div>
  );
}

export function Unsubscribe() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const [state, setState] = useState<'ask' | 'done' | 'error'>('ask');
  async function go() {
    try { await api('/notifications/unsubscribe', { method: 'POST', body: { token } }); setState('done'); } catch { setState('error'); }
  }
  return (
    <div className="mx-auto max-w-md">
      <div className="card space-y-4 text-center">
        <h1 className="text-2xl font-bold">Email alerts</h1>
        {state === 'ask' && <><p className="text-sm text-slate-600">Stop receiving job match emails from iSearch? You will still see matches in the app.</p><button className="btn-primary" onClick={go}>Unsubscribe from emails</button></>}
        {state === 'done' && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Done. You will not get match emails any more. You can turn them back on in your <Link className="underline" to="/settings">profile</Link>.</p>}
        {state === 'error' && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">This unsubscribe link is invalid or has expired. Log in and change your email settings in your profile.</p>}
      </div>
    </div>
  );
}
