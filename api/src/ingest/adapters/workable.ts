import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// Workable's public widget endpoint, the same one used by their embeddable careers widget.
export async function fetchWorkable(http: PoliteHttp, boardUrl: string): Promise<NormalizedJob[]> {
  const account = /workable\.com\/(?:api\/v1\/widget\/accounts\/)?([a-z0-9_-]+)/i.exec(boardUrl)?.[1] ?? boardUrl;
  const data = await http.getJson<{ jobs: any[] }>(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(account)}?details=true`);
  return (data.jobs ?? []).map((j) => ({
    externalId: String(j.shortcode ?? j.id),
    title: String(j.title ?? '').trim(),
    description: j.description ? htmlToText(String(j.description)) : null,
    location: [j.city, j.state, j.country].filter(Boolean).join(', ') || null,
    applyUrl: j.application_url ?? j.url,
    postedAt: j.published_on ? new Date(j.published_on) : j.created_at ? new Date(j.created_at) : null,
    validThrough: null,
    remote: j.telecommuting === true,
  }));
}
