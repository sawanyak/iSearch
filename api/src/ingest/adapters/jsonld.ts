import * as cheerio from 'cheerio';
import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

const asArray = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

function collectPostings(node: any, out: any[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((n) => collectPostings(n, out));
  const types = asArray(node['@type']).map(String);
  if (types.includes('JobPosting')) out.push(node);
  collectPostings(node['@graph'], out);
  collectPostings(node.itemListElement, out);
  collectPostings(node.item, out);
}

function locationOf(jp: any): string | null {
  const parts = asArray(jp.jobLocation).map((l: any) => {
    const a = l?.address;
    if (typeof a === 'string') return a;
    return [a?.addressLocality, a?.addressRegion, a?.addressCountry?.name ?? a?.addressCountry].filter(Boolean).join(', ');
  }).filter(Boolean);
  return parts.join(' | ') || null;
}

const toDate = (v: unknown) => { const d = v ? new Date(String(v)) : null; return d && !isNaN(+d) ? d : null; };

/** Parse every schema.org JobPosting found in one HTML page's JSON-LD blocks. */
export function parseJsonLd(html: string, pageUrl: string): NormalizedJob[] {
  const $ = cheerio.load(html);
  const found: any[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try { collectPostings(JSON.parse($(el).contents().text()), found); } catch { /* ignore malformed block */ }
  });
  return found.flatMap((jp) => {
    const title = String(jp.title ?? '').trim();
    const url = String(jp.url ?? jp.sameAs ?? pageUrl);
    if (!title) return [];
    const id = String(asArray(jp.identifier).map((i: any) => (typeof i === 'object' ? i?.value : i)).find(Boolean) ?? url);
    return [{
      externalId: id,
      title,
      description: jp.description ? htmlToText(String(jp.description)) : null,
      location: locationOf(jp),
      applyUrl: url,
      postedAt: toDate(jp.datePosted),
      validThrough: toDate(jp.validThrough),
      remote: String(jp.jobLocationType ?? '').toUpperCase() === 'TELECOMMUTE',
    }];
  });
}

const JOBISH = /job|career|position|vacanc|opening|opportunit|apply|join/i;

/**
 * Careers page crawler: read the careers page, then follow a small number of same-site links that look like
 * individual postings. Every fetch obeys robots.txt through PoliteHttp. Bounded on purpose.
 */
export async function fetchJsonLd(http: PoliteHttp, careersUrl: string, maxPages = 25): Promise<NormalizedJob[]> {
  const root = await http.getPage(careersUrl);
  const jobs = new Map<string, NormalizedJob>();
  const add = (list: NormalizedJob[]) => list.forEach((j) => jobs.set(j.externalId, j));
  add(parseJsonLd(root.text, root.finalUrl));

  const $ = cheerio.load(root.text);
  const base = new URL(root.finalUrl);
  const links = new Set<string>();
  $('a[href]').each((_, a) => {
    try {
      const u = new URL($(a).attr('href')!, base);
      u.hash = '';
      if (u.host === base.host && u.href !== base.href && JOBISH.test(u.pathname) && !/\.(pdf|jpg|png|zip)$/i.test(u.pathname)) links.add(u.href);
    } catch { /* bad href */ }
  });
  for (const link of [...links].slice(0, maxPages)) {
    try {
      const page = await http.getPage(link);
      add(parseJsonLd(page.text, page.finalUrl));
    } catch { /* a blocked or failing page must not stop the rest */ }
  }
  return [...jobs.values()];
}
