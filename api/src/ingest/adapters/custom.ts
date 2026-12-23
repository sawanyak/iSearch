import * as cheerio from 'cheerio';
import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// Hand-written careers pages with no structured data or job platform behind them. The "custom" source type picks a
// reader by the site's host name, so supporting another such site needs no new source type or migration.

type Reader = (html: string, pageUrl: string) => NormalizedJob[];

/**
 * JRC Software: every opening is an expandable <details class="position-card-expanded" id="..."> on one page. There
 * is no per-job page (people apply by email), so "apply" opens the careers page at that opening.
 */
export const parseJrc: Reader = (html, pageUrl) => {
  const $ = cheerio.load(html); // commented-out markup (such as an old "not hiring" block) is not parsed as elements
  const base = pageUrl.split('#')[0];
  const jobs = $('details.position-card-expanded[id]').toArray().flatMap((el) => {
    const card = $(el);
    const id = card.attr('id')!;
    const title = card.find('.position-title').first().text().replace(/\s+/g, ' ').trim();
    if (!title) return [];
    const tags = card.find('.position-tag').toArray().map((t) => $(t).text().trim()).filter(Boolean);
    const body = card.find('.position-accordion-body').first().clone();
    body.find('.position-meta').remove();
    const text = htmlToText(body.html() ?? '').split('Send Your Resume to')[0].trim();
    return [{
      externalId: id,
      title,
      description: [tags.join(' · '), text].filter(Boolean).join('\n\n') || null,
      location: 'Sri Lanka',
      applyUrl: `${base}#${id}`,
      postedAt: null,
      validThrough: null,
    }];
  });
  // Nothing found is only believable if the page says so. Otherwise the layout changed: fail rather than expire jobs.
  if (!jobs.length && !/not hiring/i.test($('body').text())) throw new Error('No openings found on the JRC Software careers page (has its layout changed?)');
  return jobs;
};

const SITES: Record<string, { url: string; read: Reader }> = {
  'jrcsoftware.com': { url: 'https://www.jrcsoftware.com/careers.html', read: parseJrc },
};

/** The supported site a URL belongs to, if any. */
export function customSite(url: string) {
  try { return SITES[new URL(url).hostname.replace(/^www\./, '')] ?? null; } catch { return null; }
}

export async function fetchCustom(http: PoliteHttp, sourceUrl: string): Promise<NormalizedJob[]> {
  const site = customSite(sourceUrl);
  if (!site) throw new Error('No reader for this site');
  const page = await http.getPage(sourceUrl);
  if (page.status !== 200) throw new Error(`HTTP ${page.status} from ${new URL(sourceUrl).host}`);
  return site.read(page.text, page.finalUrl);
}
