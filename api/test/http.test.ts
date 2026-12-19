import { describe, expect, it } from 'vitest';
import { BlockedError } from '../src/ingest/http.js';
import { fakeHttp } from './helpers.js';

const robots = (txt: string) => ({ 'https://a.example/robots.txt': { body: txt, status: 200 } });

describe('PoliteHttp', () => {
  it('obeys robots.txt disallow rules', async () => {
    const { http, calls } = fakeHttp({ ...robots('User-agent: *\nDisallow: /private'), 'https://a.example/open': { body: 'ok' }, 'https://a.example/private/x': { body: 'secret' } });
    expect((await http.getPage('https://a.example/open')).text).toBe('ok');
    await expect(http.getPage('https://a.example/private/x')).rejects.toBeInstanceOf(BlockedError);
    expect(calls).not.toContain('https://a.example/private/x');
  });

  it('honours rules aimed at our own user agent', async () => {
    const { http } = fakeHttp({ ...robots('User-agent: TestBot\nDisallow: /'), 'https://a.example/open': { body: 'ok' } });
    await expect(http.getPage('https://a.example/open')).rejects.toBeInstanceOf(BlockedError);
  });

  it('treats a missing robots.txt as allowed, but a server error as a no', async () => {
    const ok = fakeHttp({ 'https://a.example/p': { body: 'ok' } }); // robots.txt -> 404
    expect((await ok.http.getPage('https://a.example/p')).text).toBe('ok');
    const bad = fakeHttp({ 'https://a.example/robots.txt': { status: 503 }, 'https://a.example/p': { body: 'ok' } });
    await expect(bad.http.getPage('https://a.example/p')).rejects.toBeInstanceOf(BlockedError);
  });

  it('re-checks robots.txt on every redirect hop', async () => {
    const { http, calls } = fakeHttp({
      ...robots('User-agent: *\nDisallow: /blocked'),
      'https://a.example/start': { status: 301, headers: { location: '/blocked/page' } },
      'https://a.example/blocked/page': { body: 'nope' },
    });
    await expect(http.getPage('https://a.example/start')).rejects.toBeInstanceOf(BlockedError);
    expect(calls).not.toContain('https://a.example/blocked/page');
  });

  it('refuses internal hosts and non-http schemes', async () => {
    const { http } = fakeHttp({});
    for (const u of ['http://localhost/x', 'http://127.0.0.1/x', 'http://192.168.1.5/x', 'http://169.254.169.254/latest', 'ftp://a.example/x', 'file:///etc/passwd'])
      await expect(http.getPage(u)).rejects.toBeInstanceOf(BlockedError);
  });

  it('rate-limits requests to the same host only', async () => {
    const sleeps: number[] = [];
    const { http } = fakeHttp({ 'https://a.example/1': { body: '1' }, 'https://a.example/2': { body: '2' }, 'https://b.example/1': { body: '3' } },
      { minDelayMs: 2000, sleep: async (ms) => { sleeps.push(ms); } });
    await http.getPage('https://a.example/1');
    const before = sleeps.length;
    await http.getPage('https://a.example/2');
    expect(sleeps.length).toBeGreaterThan(before); // had to wait for host a
    const mid = sleeps.length;
    await http.getPage('https://b.example/1');
    // first request to a new host (robots.txt + page) is the only thing that may wait, and only between those two
    expect(sleeps.length - mid).toBeLessThanOrEqual(1);
  });

  it('applies a site Crawl-delay when it is longer than ours', async () => {
    const sleeps: number[] = [];
    const { http } = fakeHttp({ ...robots('User-agent: *\nCrawl-delay: 5'), 'https://a.example/1': { body: '1' }, 'https://a.example/2': { body: '2' } },
      { minDelayMs: 1000, sleep: async (ms) => { sleeps.push(ms); } });
    await http.getPage('https://a.example/1');
    await http.getPage('https://a.example/2');
    expect(Math.max(...sleeps, 0)).toBeGreaterThan(1000);
  });

  it('does not apply robots.txt to documented JSON APIs but still sends our user agent', async () => {
    const { http, calls } = fakeHttp({ 'https://api.example/jobs': { body: '{"jobs":[1]}' }, 'https://api.example/robots.txt': { body: 'User-agent: *\nDisallow: /' } });
    expect(await http.getJson('https://api.example/jobs')).toEqual({ jobs: [1] });
    expect(calls).toEqual(['https://api.example/jobs']);
  });
});
