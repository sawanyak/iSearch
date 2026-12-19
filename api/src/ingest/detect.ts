import * as cheerio from 'cheerio';
import { query } from '../db.js';
import { parseJsonLd } from './adapters/jsonld.js';
import { PoliteHttp } from './http.js';
import type { SourceType } from './types.js';

const ATS: [SourceType, RegExp][] = [
  ['greenhouse', /(?:boards|job-boards)\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/gi],
  ['greenhouse', /greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([a-z0-9_-]+)/gi],
  ['lever', /jobs\.lever\.co\/([a-z0-9_-]+)/gi],
  ['workable', /apply\.workable\.com\/([a-z0-9_-]+)/gi],
];
const NOT_A_BOARD = new Set(['embed', 'api', 'v1', 'widget', 'js', 'static']);
const CAREERS_LINK = /career|jobs|vacanc|join[-\s]?us|work[-\s]?with[-\s]?us|opportunit/i;

export type Detected = { type: SourceType; url: string }[];

/** Find hosted job boards (Greenhouse/Lever/Workable) or schema.org JobPosting markup in one page. */
export function detectInHtml(html: string, pageUrl: string): Detected {
  const out = new Map<string, { type: SourceType; url: string }>();
  for (const [type, re] of ATS) {
    for (const m of html.matchAll(re)) {
      const token = m[1].toLowerCase();
      if (NOT_A_BOARD.has(token)) continue;
      out.set(`${type}:${token}`, { type, url: type === 'greenhouse' ? `https://boards.greenhouse.io/${token}` : type === 'lever' ? `https://jobs.lever.co/${token}` : `https://apply.workable.com/${token}` });
    }
  }
  if (!out.size && parseJsonLd(html, pageUrl).length) out.set('jsonld', { type: 'jsonld', url: pageUrl });
  return [...out.values()];
}

export type DetectResult = { company: string; careersUrl: string | null; sources: Detected; note?: string };

export async function detectCompany(company: { id: number; name: string; website: string | null; careers_url: string | null }, http = new PoliteHttp()): Promise<DetectResult> {
  const res: DetectResult = { company: company.name, careersUrl: company.careers_url, sources: [] };
  try {
    let start = company.careers_url ?? company.website;
    if (!start) return { ...res, note: 'no website' };
    let page = await http.getPage(start);
    res.sources = detectInHtml(page.text, page.finalUrl);

    // No careers URL known and nothing found on the homepage: follow one likely careers link on the same site.
    if (!res.sources.length && !company.careers_url) {
      const $ = cheerio.load(page.text);
      const base = new URL(page.finalUrl);
      const link = $('a[href]').toArray().map((a) => {
        try { return { u: new URL($(a).attr('href')!, base), text: $(a).text() }; } catch { return null; }
      }).find((x) => x && x.u.host === base.host && CAREERS_LINK.test(`${x.u.pathname} ${x.text}`))?.u;
      if (link) {
        page = await http.getPage(link.href);
        res.careersUrl = page.finalUrl;
        res.sources = detectInHtml(page.text, page.finalUrl);
        if (!res.sources.length) res.note = 'careers page found, no machine-readable jobs';
      } else res.note = 'no careers page found';
    }
  } catch (e: any) {
    res.note = String(e?.message ?? e).slice(0, 120);
    return res;
  }

  if (res.careersUrl && res.careersUrl !== company.careers_url)
    await query('update companies set careers_url = $2 where id = $1 and careers_url is null', [company.id, res.careersUrl]);
  for (const s of res.sources)
    await query('insert into company_sources (company_id, type, url) values ($1,$2,$3) on conflict do nothing', [company.id, s.type, s.url]);
  return res;
}
