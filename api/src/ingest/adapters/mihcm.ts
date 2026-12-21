import * as cheerio from 'cheerio';
import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// MiHCM career portals (used by Dialog Axiata, for one) render every opening into the listing page, with no
// JSON-LD and no real links. The company's public portal URL looks like
//   https://<host>/CareerPortal/Careers?q=<company token>
// and a single job's public page is  /CareerPortal/Advert?id=<vacancy code>&schema=<company token>.

/** Dates on the portal are dd/mm/yyyy. */
function parseDmy(s: string): Date | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 23, 59, 59));
  return isNaN(+d) ? null : d;
}

export function parseMihcm(html: string, portalUrl: string): NormalizedJob[] {
  const u = new URL(portalUrl);
  const token = u.searchParams.get('q');
  const $ = cheerio.load(html);
  const jobs: NormalizedJob[] = [];
  $('.hcm-jpp-job').each((_, el) => {
    const job = $(el);
    const code = (job.attr('data-rrf-code') ?? '').trim();
    const title = job.find('.hcm-jpp-name').first().text().trim();
    if (!code || !title) return;
    const office = job.find('.hcm-jpp-location').first().text().replace(/\s+/g, ' ').trim();
    const description = job.find('#hcm-jpp-description').attr('value');
    const advert = new URL('/CareerPortal/Advert', u.origin);
    advert.searchParams.set('id', code);
    if (token) advert.searchParams.set('schema', token);
    jobs.push({
      externalId: code,
      title,
      description: description ? htmlToText(description) : null,
      // The portal gives an office/floor, not a country. These are the company's Sri Lankan offices.
      location: office ? `${office}, Sri Lanka` : 'Sri Lanka',
      applyUrl: advert.href,
      postedAt: null,
      validThrough: parseDmy(job.find('.hcm-jpp-closing_date').text()),
    });
  });
  return jobs;
}

export async function fetchMihcm(http: PoliteHttp, portalUrl: string): Promise<NormalizedJob[]> {
  const page = await http.getPage(portalUrl);
  return parseMihcm(page.text, page.finalUrl);
}
