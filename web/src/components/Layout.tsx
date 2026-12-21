import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import NotificationBell from './NotificationBell';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">i</span>
      iSearch
    </Link>
  );
}

export default function Layout() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:text-slate-900'}`;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Logo />
            <nav className="flex gap-1">
              {me && <NavLink to="/dashboard" className={link}>Dashboard</NavLink>}
              {me && <NavLink to="/tracker" className={link}>Tracker</NavLink>}
              <NavLink to="/jobs" className={link}>Jobs</NavLink>
              <NavLink to="/companies" className={link}>Companies</NavLink>
              {me && <NavLink to="/settings" className={link}>Profile</NavLink>}
              {me?.is_admin && <NavLink to="/admin" className={link}>Admin</NavLink>}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            {me ? (
              <>
                <NotificationBell />
                <span className="hidden text-sm text-slate-500 md:inline">{me.email}</span>
                <button className="btn-ghost" onClick={async () => { await logout(); nav('/'); }}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-ghost">Log in</Link>
                <Link to="/register" className="btn-primary">Sign up</Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-10"><Outlet /></main>
    </div>
  );
}
