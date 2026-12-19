import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth';

const features = [
  ['Matched to you', 'Tell us your target role, skills, location and work mode. We rank openings against your profile.'],
  ['Every Sri Lankan IT company', 'Browse companies from the SLASSCOM directory with their current openings in one place.'],
  ['Alerts that matter', 'Get notified in the app and by email when a job fits your profile, never for the rest.'],
  ['Track your applications', 'Save roles, mark applied, note interviews and offers, all in one board.'],
];

export default function Landing() {
  const { me } = useAuth();
  if (me) return <Navigate to={me.onboarded ? '/dashboard' : '/onboarding'} replace />;
  return (
    <div>
      <section className="py-12 text-center sm:py-20">
        <p className="mx-auto mb-4 w-fit rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">For IT undergraduates in Sri Lanka</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-extrabold tracking-tight text-slate-900 sm:text-6xl">
          Find the IT job that <span className="text-brand-600">fits you</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
          One place for internships and junior roles at Sri Lanka's IT companies, matched to your profile and tracked from first click to offer.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link to="/register" className="btn-primary px-6 py-3 text-base">Create your profile</Link>
          <Link to="/login" className="btn-ghost px-6 py-3 text-base">I have an account</Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {features.map(([t, d]) => (
          <div key={t} className="card"><h3 className="font-semibold">{t}</h3><p className="mt-2 text-sm text-slate-600">{d}</p></div>
        ))}
      </section>
    </div>
  );
}
