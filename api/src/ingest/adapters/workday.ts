import type { PoliteHttp } from '../http.js';
import { htmlToText, isSriLankan } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// Workday career sites are single-page apps; the page itself holds no jobs. The site's own script calls
//   POST <origin>/wday/cxs/<tenant>/<site>/jobs          { appliedFacets, limit, offset, searchText }
//   GET  <origin>/wday/cxs/<tenant>/<site>/job/<path>    full posting
// Two public URL shapes exist:
//   https://wd5.myworkdaysite.com/recruiting/<tenant>/<site>[/jobs][?locations=<id>]
//   https://<tenant>.wd3.myworkdayjobs.com/[en-US/]<site>[?locations=<id>]
// Query parameters on the careers URL are Workday's filters (location, job family...) and are passed through, so a
// company that shares one Workday tenant with a big group can be narrowed to its own jobs.
// These are the site's own endpoints, not a documented API: they are fetched like pages, so robots.txt applies.

export type WorkdayTarget = { origin: string; tenant: string; site: string; facets: Record<string, string[]> };

export function parseWorkdayUrl(careersUrl: string): WorkdayTarget | null {
  let u: URL;
  try { u = new URL(careersUrl); } catch { return null; }
  const parts = u.pathname.split('/').filter(Boolean);
  let tenant: string | undefined; let site: string | undefined;
  if (/(^|\.)myworkdaysite\.com$/i.test(u.hostname)) {
    if (parts[0]?.toLowerCase() !== 'recruiting') return null;
    [, tenant, site] = parts;
  } else if (/\.myworkdayjobs\.com$/i.test(u.hostname)) {
    tenant = u.hostname.split('.')[0];
    const rest = /^[a-z]{2}(-[A-Za-z]{2})?$/.test(parts[0] ?? '') ? parts.slice(1) : parts; // optional locale segment
    site = rest[0];
  } else return null;
  if (!tenant || !site) return null;
  const facets: Record<string, string[]> = {};
  for (const [k, v] of u.searchParams) if (v) (facets[k] ??= []).push(v);
  return { origin: u.origin, tenant, site, facets };
}

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const PAGE = 20;       // Workday refuses a larger page
const MAX_LISTED = 400; // postings read from the list (20 per request)
const MAX_JOBS = 100;   // each job also costs a polite, delayed detail request

export async function fetchWorkday(http: PoliteHttp, careersUrl: string): Promise<NormalizedJob[]> {
  const t = parseWorkdayUrl(careersUrl);
  if (!t) throw new Error('Not a recognised Workday careers URL');
  const api = `${t.origin}/wday/cxs/${encodeURIComponent(t.tenant)}/${encodeURIComponent(t.site)}`;

  // Without a location filter in the URL this lists the whole company, so only postings that can be Sri Lankan get a
  // detail request ("2 Locations" style entries are kept: their real places are only on the posting).
  const listed: { externalPath: string; title: string }[] = [];
  const mayBeSriLankan = (text: string) => !text || isSriLankan(text) || /^\d+\s+locations?$/i.test(text);
  let total = 0; // Workday reports the total on the first page only; later pages say 0
  for (let offset = 0; offset < MAX_LISTED; offset += PAGE) {
    const r = await http.postJson<any>(`${api}/jobs`, { appliedFacets: t.facets, limit: PAGE, offset, searchText: '' });
    const batch: any[] = Array.isArray(r?.jobPostings) ? r.jobPostings : [];
    for (const j of batch) if (j?.externalPath && mayBeSriLankan(clean(j.locationsText))) listed.push({ externalPath: String(j.externalPath), title: clean(j.title) });
    if (offset === 0) total = Number(r?.total ?? 0);
    if (batch.length < PAGE || offset + PAGE >= total) break;
  }

  const jobs: NormalizedJob[] = [];
  for (const item of listed.slice(0, MAX_JOBS)) {
    try {
      const page = await http.getPage(`${api}${item.externalPath.startsWith('/') ? '' : '/'}${item.externalPath}`, 'application/json');
      if (page.status !== 200) continue;
      const info = JSON.parse(page.text)?.jobPostingInfo;
      if (!info) continue;
      let location = clean(info.location);
      if (info.jobRequisitionLocation?.country?.alpha2Code === 'LK' && !/sri\s*lanka/i.test(location)) location = `${location ? `${location}, ` : ''}Sri Lanka`;
      const start = info.startDate ? new Date(`${info.startDate}T00:00:00Z`) : null;
      jobs.push({
        externalId: clean(info.jobReqId) || clean(info.jobPostingId) || item.externalPath,
        title: clean(info.title) || item.title,
        description: info.jobDescription ? htmlToText(String(info.jobDescription)) : null,
        location: location || null,
        applyUrl: String(info.externalUrl || `${t.origin}/recruiting/${t.tenant}/${t.site}${item.externalPath}`),
        postedAt: start && !isNaN(+start) ? start : null,
        validThrough: null,
      });
    } catch { /* one failing posting must not lose the rest */ }
  }
  // Jobs were listed but none could be read: that is a failed run, not an empty board (an empty "success" could expire real jobs).
  if (listed.length && !jobs.length) throw new Error('Workday listed jobs but none of their pages could be read');
  return jobs;
}
