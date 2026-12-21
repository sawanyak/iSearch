import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import AuthPage from './pages/AuthPage';
import ProfilePage from './pages/Profile';
import Dashboard from './pages/Dashboard';
import Jobs from './pages/Jobs';
import JobDetailPage from './pages/JobDetail';
import Companies from './pages/Companies';
import CompanyDetailPage from './pages/CompanyDetail';
import Notifications from './pages/Notifications';
import Tracker from './pages/Tracker';
import Admin from './pages/Admin';
import NotFound from './pages/NotFound';
import { ForgotPassword, ResetPassword, Unsubscribe } from './pages/PasswordPages';
import type { ReactElement } from 'react';

function Private({ children, needOnboarded = true }: { children: ReactElement; needOnboarded?: boolean }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="text-slate-500">Loading…</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (needOnboarded && !me.onboarded) return <Navigate to="/onboarding" replace />;
  return children;
}

// The server enforces admin rights on every call; this only keeps everyone else from seeing an empty page.
function AdminOnly({ children }: { children: ReactElement }) {
  const { me } = useAuth();
  return me?.is_admin ? children : <Navigate to="/dashboard" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/jobs/:id" element={<JobDetailPage />} />
            <Route path="/companies" element={<Companies />} />
            <Route path="/companies/:slug" element={<CompanyDetailPage />} />
            <Route path="/forgot" element={<ForgotPassword />} />
            <Route path="/reset" element={<ResetPassword />} />
            <Route path="/unsubscribe" element={<Unsubscribe />} />
            <Route path="/admin" element={<Private><AdminOnly><Admin /></AdminOnly></Private>} />
            <Route path="/tracker" element={<Private><Tracker /></Private>} />
            <Route path="/notifications" element={<Private><Notifications /></Private>} />
            <Route path="/onboarding" element={<Private needOnboarded={false}><ProfilePage onboarding /></Private>} />
            <Route path="/dashboard" element={<Private><Dashboard /></Private>} />
            <Route path="/settings" element={<Private><ProfilePage /></Private>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
