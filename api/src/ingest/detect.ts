import * as cheerio from 'cheerio';
import { query } from '../db.js';
import { fetchJsonLd, parseJsonLd } from './adapters/jsonld.js';
import { parseWorkdayUrl } from './adapters/workday.js';
import { smartRecruitersCompany } from './adapters/smartrecruiters.js';
import { customSite } from './adapters/custom.js';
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
  // MiHCM portals: the company page links out to https://<host>/CareerPortal/Careers?q=<token>
  for (const m of html.matchAll(/https?:\/\/[a-z0-9.-]+\/CareerPortal\/Careers\?q=[^"'\s<>]+/gi)) {
    const url = m[0].replace(/&amp;/g, '&');
    out.set(`mihcm:${url}`, { type: 'mihcm', url });
  }
  // Workday: the saved careers URL may itself be a Workday site, or the company page may link to one.
  const wdLinks = [pageUrl, ...[...html.matchAll(/https?:\/\/[a-z0-9.-]+\.(?:myworkdaysite|myworkdayjobs)\.com\/[^"'\s<>]*/gi)].map((m) => m[0].replace(/&amp;/g, '&'))];
  for (const link of wdLinks) {
    const t = parseWorkdayUrl(link);
    if (t) out.set(`workday:${t.origin}/${t.tenant}/${t.site}`, { type: 'workday', url: link });
  }
  // SmartRecruiters: the saved careers URL may itself be one, or the company page may link to / embed one.
  const srLinks = [pageUrl, ...[...html.matchAll(/https?:\/\/(?:jobs|careers|widget|api)\.smartrecruiters\.com\/[^"'\s<>)]*/gi)].map((m) => m[0].replace(/&amp;/g, '&'))];
  for (const link of srLinks) {
    const id = smartRecruitersCompany(link);
    if (id) out.set(`smartrecruiters:${id.toLowerCase()}`, { type: 'smartrecruiters', url: `https://jobs.smartrecruiters.com/${id}` });
  }
  // Sites with their own hand-written careers page and a reader for it.
  const own = customSite(pageUrl);
  if (own) out.set('custom', { type: 'custom', url: own.url });
  // Rootcode's careers page is a single-page app that loads openings from its own /api/jobs endpoint.
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, '');
    if (host === 'rootcode.ai') out.set('rootcode', { type: 'rootcode', url: 'https://rootcode.ai/api/jobs' });
  } catch { /* unparseable page URL */ }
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
    // A Workday site may redirect and drop the filters (such as the location) in the saved careers URL: keep the saved one.
    const saved = company.careers_url ? parseWorkdayUrl(company.careers_url) : null;
    if (saved) res.sources = res.sources.map((s) => {
      const t = s.type === 'workday' ? parseWorkdayUrl(s.url) : null;
      return t && t.origin === saved.origin && t.tenant === saved.tenant && t.site === saved.site ? { ...s, url: company.careers_url! } : s;
    });

    // A bot check or an error page is not "no jobs": say so, so the admin can add the real job board by hand.
    if (!res.sources.length && (page.status === 429 || page.status === 403 || page.status === 503))
      res.note = `The site answered HTTP ${page.status} (it blocks automated visits), so nothing could be read. If the jobs live on another site, put that link in "Careers page" or add the source by hand.`;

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

    // Many careers sites (Teamtailor, for one) list jobs on one page and put the structured data on each job's own
    // page. Probe a few linked pages; if any holds a real posting, the crawler can use this page as a source.
    if (!res.sources.length && page) {
      const probe = await fetchJsonLd(http, page.finalUrl, 3);
      if (probe.length) { res.sources = [{ type: 'jsonld', url: page.finalUrl }]; delete res.note; }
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
