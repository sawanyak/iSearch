import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from './api';

// Filters live in the URL so searches can be shared and the back button works.
export function useUrlFilters(keys: string[]) {
  const [sp, setSp] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, sp.get(k) ?? '']));
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!('page' in patch)) next.delete('page');
    setSp(next, { replace: true });
  };
  return { values, set, page: Number(sp.get('page') ?? 1) || 1 };
}

const DEFAULT_TITLE = 'iSearch | Jobs for Sri Lankan IT undergraduates';
/** Sets the browser tab title while a page is showing. Pass nothing to leave it alone. */
export function useTitle(title?: string | null) {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} | iSearch`;
    return () => { document.title = DEFAULT_TITLE; };
  }, [title]);
}

export function useFetch<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    api<T>(path).then((data) => live && setState({ data, loading: false }))
      .catch((e) => live && setState({ error: e.message, loading: false }));
    return () => { live = false; };
  }, [path]);
  return state;
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
