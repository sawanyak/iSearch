import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (me) return <Navigate to={me.onboarded ? '/dashboard' : '/onboarding'} replace />;
  const isReg = mode === 'register';

  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await api(`/auth/${mode}`, { method: 'POST', body: { email, password } });
      await refresh();
      nav(isReg ? '/onboarding' : '/dashboard');
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md">
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <h1 className="text-2xl font-bold">{isReg ? 'Create your account' : 'Welcome back'}</h1>
          <p className="mt-1 text-sm text-slate-500">{isReg ? 'It takes about two minutes to set up your profile.' : 'Log in to see your matches.'}</p>
        </div>
        <div><label className="label" htmlFor="email">Email</label>
          <input id="email" className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label className="label" htmlFor="password">Password</label>
          <input id="password" className="input" type="password" required minLength={8} value={password}
            autoComplete={isReg ? 'new-password' : 'current-password'} onChange={(e) => setPassword(e.target.value)} />
          {isReg ? <p className="mt-1 text-xs text-slate-500">At least 8 characters.</p>
                 : <p className="mt-1 text-right text-xs"><Link className="font-medium text-brand-600" to="/forgot">Forgot password?</Link></p>}</div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : isReg ? 'Sign up' : 'Log in'}</button>
        <p className="text-center text-sm text-slate-500">
          {isReg ? <>Already have an account? <Link className="font-medium text-brand-600" to="/login">Log in</Link></>
                 : <>New here? <Link className="font-medium text-brand-600" to="/register">Create an account</Link></>}
        </p>
      </form>
    </div>
  );
}
