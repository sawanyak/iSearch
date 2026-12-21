import { Link } from 'react-router-dom';
import { useTitle } from '../hooks';

export default function NotFound() {
  useTitle('Page not found');
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="text-5xl font-extrabold text-brand-600">404</p>
      <h1 className="mt-3 text-2xl font-bold">We couldn't find that page</h1>
      <p className="mt-2 text-slate-600">The link may be old or mistyped.</p>
      <div className="mt-6 flex justify-center gap-3">
        <Link to="/jobs" className="btn-primary">Browse jobs</Link>
        <Link to="/" className="btn-ghost">Go home</Link>
      </div>
    </div>
  );
}
