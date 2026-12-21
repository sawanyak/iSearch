import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// SmartRecruiters' documented public Posting API (no key needed):
//   GET https://api.smartrecruiters.com/v1/companies/<id>/postings?country=lk&limit=100&offset=0
//   GET https://api.smartrecruiters.com/v1/companies/<id>/postings/<postingId>     (full description)
// Source URLs look like https://jobs.smartrecruiters.com/<id>. Only Sri Lankan postings are requested, so a
// company that posts worldwide on one account (IFS, for one) yields just its Sri Lankan jobs.

const NOT_A_COMPANY = new Set(['oneclick-ui', 'company', 'api', 'v1', 'widget', 'static', 'assets', 'sitemap.xml', 'robots.txt']);

/** Pull the SmartRecruiters company id out of a jobs/careers/api URL, or return null. */
export function smartRecruitersCompany(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const parts = u.pathname.split('/').filter(Boolean);
  let id: string | undefined;
  if (/^api\.smartrecruiters\.com$/i.test(u.hostname)) id = parts[0] === 'v1' && parts[1] === 'companies' ? parts[2] : undefined;
  else if (/^(jobs|careers|widget)\.smartrecruiters\.com$/i.test(u.hostname)) id = parts[0] === 'oneclick-ui' && parts[1] === 'company' ? parts[2] : parts[0];
  else return null;
  return id && /^[A-Za-z0-9_-]+$/.test(id) && !NOT_A_COMPANY.has(id.toLowerCase()) ? id : null;
}

const PAGE = 100;
const MAX_JOBS = 200;
const toDate = (v: unknown) => { const d = v ? new Date(String(v)) : null; return d && !isNaN(+d) ? d : null; };

export async function fetchSmartRecruiters(http: PoliteHttp, sourceUrl: string): Promise<NormalizedJob[]> {
  const company = smartRecruitersCompany(sourceUrl);
  if (!company) throw new Error('Not a recognised SmartRecruiters company URL');
  const api = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings`;

  const listed: any[] = [];
  for (let offset = 0; offset < MAX_JOBS; offset += PAGE) {
    const r = await http.getJson<any>(`${api}?country=lk&limit=${PAGE}&offset=${offset}`);
    const batch: any[] = Array.isArray(r?.content) ? r.content : [];
    listed.push(...batch);
    if (batch.length < PAGE || offset + PAGE >= Number(r?.totalFound ?? 0)) break;
  }

  const jobs: NormalizedJob[] = [];
  for (const p of listed.slice(0, MAX_JOBS)) {
    const id = String(p?.id ?? '');
    const title = String(p?.name ?? '').trim();
    if (!id || !title) continue;
    let description: string | null = null;
    let postingUrl = `https://jobs.smartrecruiters.com/${company}/${id}`;
    try {
      const d = await http.getJson<any>(`${api}/${encodeURIComponent(id)}`);
      const s = d?.jobAd?.sections ?? {};
      // The role and what is asked of the candidate; the company blurb and boilerplate add noise to skill matching.
      const html = [s.jobDescription?.text, s.qualifications?.text].filter(Boolean).join('\n');
      description = html ? htmlToText(html) : null;
      if (typeof d?.postingUrl === 'string' && /^https?:\/\//.test(d.postingUrl)) postingUrl = d.postingUrl;
    } catch { /* keep the job from the list data: a failing detail page must not hide it */ }
    const loc = p.location ?? {};
    jobs.push({
      externalId: id,
      title,
      description,
      location: String(loc.fullLocation ?? '').trim() || [loc.city, loc.country === 'lk' ? 'Sri Lanka' : loc.country].filter(Boolean).join(', ') || null,
      applyUrl: postingUrl,
      postedAt: toDate(p.releasedDate),
      validThrough: null,
      remote: loc.remote === true,
    });
  }
  return jobs;
}
