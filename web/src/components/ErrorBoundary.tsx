import { Component, type ReactNode } from 'react';

/** Last line of defence: a crash in one page shows this instead of a blank screen. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('UI crashed:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-slate-600">Reloading the page usually fixes it. Your data is safe.</p>
        <button className="btn-primary mt-6" onClick={() => location.assign('/')}>Reload iSearch</button>
      </div>
    );
  }
}
