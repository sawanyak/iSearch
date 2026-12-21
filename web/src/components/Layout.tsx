import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { useTitle } from '../hooks';
import NotificationBell from './NotificationBell';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-on-brand">i</span>
      iSearch
    </Link>
  );
}

const TITLES: Record<string, string> = {
  '/login': 'Log in', '/register': 'Sign up', '/forgot': 'Reset password', '/reset': 'New password', '/jobs': 'Jobs', '/companies': 'Companies',
  '/dashboard': 'Dashboard', '/tracker': 'Application tracker', '/notifications': 'Notifications', '/settings': 'Your profile',
  '/onboarding': 'Set up your profile', '/admin': 'Admin', '/unsubscribe': 'Unsubscribe',
};

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function flip() {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* private mode: the choice just lasts for this visit */ }
    setDark(!dark);
  }
  return (
    <button type="button" onClick={flip} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className="grid h-9 w-9 place-items-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

export default function Layout() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [loc.pathname]); // close the mobile menu after choosing a page
  useTitle(TITLES[loc.pathname]); // pages with their own subject (a job, a company) set their own title

  const links: [string, string][] = [
    ...(me ? [['/dashboard', 'Dashboard'], ['/tracker', 'Tracker']] as [string, string][] : []),
    ['/jobs', 'Jobs'], ['/companies', 'Companies'],
    ...(me ? [['/settings', 'Profile']] as [string, string][] : []),
    ...(me?.is_admin ? [['/admin', 'Admin']] as [string, string][] : []),
  ];
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:text-slate-900'}`;
  const doLogout = async () => { await logout(); nav('/'); };

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-30 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">Skip to content</a>
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Logo />
            <nav aria-label="Main" className="hidden gap-1 md:flex">
              {links.map(([to, text]) => <NavLink key={to} to={to} className={link}>{text}</NavLink>)}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {me ? (
              <>
                <NotificationBell />
                <span className="hidden max-w-48 truncate text-sm text-slate-500 lg:inline">{me.email}</span>
                <button className="btn-ghost hidden md:inline-flex" onClick={doLogout}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-ghost hidden sm:inline-flex">Log in</Link>
                <Link to="/register" className="btn-primary hidden sm:inline-flex">Sign up</Link>
              </>
            )}
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-300 bg-white text-slate-600 md:hidden"
              aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} aria-controls="mobile-menu" onClick={() => setMenu((m) => !m)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                {menu ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>
        {menu && (
          <nav id="mobile-menu" aria-label="Main" className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {links.map(([to, text]) => <NavLink key={to} to={to} className={({ isActive }) => `${link({ isActive })} py-2.5 text-base`}>{text}</NavLink>)}
              {me ? (
                <>
                  <p className="truncate px-3 pt-2 text-sm text-slate-500">{me.email}</p>
                  <button className="btn-ghost mt-1" onClick={doLogout}>Log out</button>
                </>
              ) : (
                <div className="mt-2 flex gap-2 sm:hidden">
                  <Link to="/login" className="btn-ghost flex-1">Log in</Link>
                  <Link to="/register" className="btn-primary flex-1">Sign up</Link>
                </div>
              )}
            </div>
          </nav>
        )}
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:py-10"><Outlet /></main>
    </div>
  );
}
