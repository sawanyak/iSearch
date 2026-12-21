import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// Rootcode's careers page is a single-page app: the static HTML has no openings. Its own script loads them from
//   https://rootcode.ai/api/jobs   ->  { count, next, previous, results: [...] }
// and links each one to  /careers/<slug of title>-<id>. This is the website's own public endpoint, not a
// documented third-party API, so it is fetched like a page: robots.txt applies.

/** Same slug rule as the site's script: punctuation to spaces, lowercase, spaces to hyphens, then "-<id>". */
export const rootcodeSlug = (title: string, id: string | number) =>
  `${title.replace(/[/\s,.#%&*()+-]/g, ' ').toLowerCase().replace(/\s+/g, '-')}-${id}`;

export function parseRootcode(json: any, origin: string): NormalizedJob[] {
  const results: any[] = Array.isArray(json?.results) ? json.results : [];
  return results.flatMap((j) => {
    const title = String(j?.position_name ?? '').trim();
    if (j?.id == null || !title) return [];
    return [{
      externalId: String(j.id),
      title,
      description: j.description ? htmlToText(String(j.description)) : null,
      location: String(j.location_display ?? '').trim() || [j.city, j.country].filter(Boolean).join(', ') || null,
      applyUrl: `${origin}/careers/${rootcodeSlug(title, j.id)}`,
      postedAt: null,
      validThrough: null,
      remote: j.is_remote === true,
    }];
  });
}

export async function fetchRootcode(http: PoliteHttp, apiUrl: string, maxPages = 5): Promise<NormalizedJob[]> {
  const origin = new URL(apiUrl).origin;
  const out: NormalizedJob[] = [];
  let next: string | null = apiUrl;
  for (let i = 0; i < maxPages && next; i++) {
    const page = await http.getPage(next, 'application/json');
    if (page.status !== 200) throw new Error(`HTTP ${page.status} from ${new URL(next).host}`);
    let json: any;
    try { json = JSON.parse(page.text); } catch { throw new Error('Jobs endpoint did not return JSON'); }
    out.push(...parseRootcode(json, origin));
    // Only follow "next" within the same site.
    next = typeof json?.next === 'string' && new URL(json.next, next).origin === origin ? new URL(json.next, next).href : null;
  }
  return out;
}
