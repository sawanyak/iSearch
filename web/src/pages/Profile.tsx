import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, type Profile } from '../api';
import { useAuth } from '../auth';
import ProfileForm from '../components/ProfileForm';

export default function ProfilePage({ onboarding }: { onboarding?: boolean }) {
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  useEffect(() => { api<Profile>('/profile').then(setProfile).catch(() => setProfile(null)); }, []);
  if (onboarding && me?.onboarded) return <Navigate to="/dashboard" replace />;
  if (profile === undefined) return <p className="text-slate-500">Loading…</p>;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">{onboarding ? "Let's set up your profile" : 'Your profile'}</h1>
      <p className="mb-6 mt-2 text-slate-600">{onboarding ? 'This is how we match jobs to you. You can change it any time.' : 'Changes apply to future matches.'}</p>
      {saved && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Profile saved.</p>}
      <ProfileForm initial={profile} submitLabel={onboarding ? 'Save and continue' : 'Save changes'}
        onSaved={async (p) => { setProfile(p); await refresh(); window.dispatchEvent(new Event('notifications-changed')); if (onboarding) nav('/dashboard'); else { setSaved(true); window.scrollTo({ top: 0 }); } }} />
    </div>
  );
}
