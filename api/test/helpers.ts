import { PoliteHttp } from '../src/ingest/http.js';

export type Route = { status?: number; body?: string; headers?: Record<string, string> };

/** Offline fetch: serves the given routes, 404 for everything else, and records every URL requested. */
export function fakeHttp(routes: Record<string, Route | (() => Route)>, opts: { minDelayMs?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (input: any) => {
    const url = String(input instanceof URL ? input.href : input);
    calls.push(url);
    const r = routes[url];
    const route = typeof r === 'function' ? r() : r;
    if (!route) return new Response('not found', { status: 404 });
    return new Response(route.body ?? '', { status: route.status ?? 200, headers: route.headers });
  }) as typeof fetch;
  const http = new PoliteHttp({ fetchImpl, minDelayMs: opts.minDelayMs ?? 0, sleep: opts.sleep ?? (async () => {}), userAgent: 'TestBot/1.0' });
  return { http, calls };
}
