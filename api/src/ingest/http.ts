import robotsParser from 'robots-parser';
import { config } from '../config.js';

export class BlockedError extends Error {}

type Robots = ReturnType<typeof robotsParser> | 'deny' | 'allow';

export type HttpOptions = {
  userAgent?: string;
  fetchImpl?: typeof fetch;
  minDelayMs?: number; // minimum gap between requests to the same host
  timeoutMs?: number;
  maxBytes?: number;
  sleep?: (ms: number) => Promise<void>;
};

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$)/i;

/**
 * A deliberately polite HTTP client for crawling.
 *  - identifies itself with a clear User-Agent
 *  - obeys robots.txt for every page it fetches (including each redirect hop)
 *  - never hits the same host more often than minDelayMs (or the site's Crawl-delay if larger)
 *  - caps response size and time, only speaks http(s), refuses private/internal hosts
 */
export class PoliteHttp {
  private ua: string;
  private f: typeof fetch;
  private minDelay: number;
  private timeout: number;
  private maxBytes: number;
  private sleep: (ms: number) => Promise<void>;
  private lastHit = new Map<string, number>();
  private robots = new Map<string, Robots>();

  constructor(o: HttpOptions = {}) {
    this.ua = o.userAgent ?? config.CRAWLER_USER_AGENT;
    this.f = o.fetchImpl ?? fetch;
    this.minDelay = o.minDelayMs ?? 2000;
    this.timeout = o.timeoutMs ?? 15000;
    this.maxBytes = o.maxBytes ?? 2_000_000;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private assertUrl(u: URL) {
    if (!/^https?:$/.test(u.protocol)) throw new BlockedError(`Unsupported scheme: ${u.protocol}`);
    if (PRIVATE_HOST.test(u.hostname)) throw new BlockedError(`Refusing internal host: ${u.hostname}`);
  }

  private async throttle(host: string, extra = 0) {
    const gap = Math.max(this.minDelay, extra);
    const wait = (this.lastHit.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await this.sleep(wait);
    this.lastHit.set(host, Date.now());
  }

  private async raw(url: URL, accept: string, extraDelay = 0): Promise<Response> {
    await this.throttle(url.host, extraDelay);
    return this.f(url, {
      redirect: 'manual',
      headers: { 'User-Agent': this.ua, Accept: accept },
      signal: AbortSignal.timeout(this.timeout),
    });
  }

  private async loadRobots(u: URL): Promise<Robots> {
    const cached = this.robots.get(u.origin);
    if (cached) return cached;
    let r: Robots;
    try {
      const res = await this.raw(new URL('/robots.txt', u.origin), 'text/plain');
      if (res.status >= 500) r = 'deny'; // site trouble: stay away rather than guess
      else if (res.status >= 400) r = 'allow'; // no robots.txt: crawling is allowed
      else if (res.status >= 300) r = 'allow';
      else r = robotsParser(new URL('/robots.txt', u.origin).href, (await res.text()).slice(0, 500_000));
    } catch {
      r = 'deny';
    }
    this.robots.set(u.origin, r);
    return r;
  }

  async robotsAllowed(url: string): Promise<boolean> {
    const u = new URL(url);
    this.assertUrl(u);
    const r = await this.loadRobots(u);
    if (r === 'allow') return true;
    if (r === 'deny') return false;
    return r.isAllowed(u.href, this.ua) !== false;
  }

  private async crawlDelay(u: URL) {
    const r = await this.loadRobots(u);
    if (typeof r === 'string') return 0;
    return Math.min((r.getCrawlDelay(this.ua) ?? 0) * 1000, 30_000);
  }

  /** Fetch a web page. robots.txt is enforced on the page and on every redirect. */
  async getPage(url: string, accept = 'text/html,application/xhtml+xml'): Promise<{ text: string; finalUrl: string; status: number }> {
    let u = new URL(url);
    for (let hop = 0; hop < 4; hop++) {
      this.assertUrl(u);
      if (!(await this.robotsAllowed(u.href))) throw new BlockedError(`robots.txt disallows ${u.href}`);
      const res = await this.raw(u, accept, await this.crawlDelay(u));
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        u = new URL(res.headers.get('location')!, u);
        continue;
      }
      return { text: await this.readCapped(res), finalUrl: u.href, status: res.status };
    }
    throw new Error('Too many redirects');
  }

  /**
   * POST a JSON body and read a JSON answer from a site's own endpoint (the one its careers page calls itself).
   * Not a documented third-party API, so robots.txt applies. No redirects are followed.
   */
  async postJson<T = any>(url: string, body: unknown): Promise<T> {
    const u = new URL(url);
    this.assertUrl(u);
    if (!(await this.robotsAllowed(u.href))) throw new BlockedError(`robots.txt disallows ${u.href}`);
    await this.throttle(u.host, await this.crawlDelay(u));
    const res = await this.f(u, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'User-Agent': this.ua, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeout),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${u.host}`);
    return JSON.parse(await this.readCapped(res)) as T;
  }

  /**
   * Fetch a documented public JSON API (Greenhouse, Lever, Workable job-board endpoints).
   * These exist for third parties to read, so robots.txt does not apply to them, but we still
   * identify ourselves and rate-limit.
   */
  async getJson<T = any>(url: string): Promise<T> {
    let u = new URL(url);
    for (let hop = 0; hop < 3; hop++) {
      this.assertUrl(u);
      const res = await this.raw(u, 'application/json');
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        u = new URL(res.headers.get('location')!, u);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${u.host}`);
      return JSON.parse(await this.readCapped(res)) as T;
    }
    throw new Error('Too many redirects');
  }

  private async readCapped(res: Response): Promise<string> {
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > this.maxBytes) throw new Error('Response too large');
    const text = await res.text();
    if (text.length > this.maxBytes) throw new Error('Response too large');
    return text;
  }
}
