import type { PoliteHttp } from '../http.js';
import { htmlToText } from '../classify.js';
import type { NormalizedJob } from '../types.js';

// Documented public Job Board API: https://developers.greenhouse.io/job-board.html
export async function fetchGreenhouse(http: PoliteHttp, boardUrl: string): Promise<NormalizedJob[]> {
  const token = /greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i.exec(boardUrl)?.[1] ?? boardUrl;
  const data = await http.getJson<{ jobs: any[] }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`);
  return (data.jobs ?? []).map((j) => ({
    externalId: String(j.id),
    title: String(j.title ?? '').trim(),
    description: j.content ? htmlToText(decodeEntities(String(j.content))) : null,
    location: j.location?.name ?? null,
    applyUrl: j.absolute_url,
    postedAt: j.first_published ? new Date(j.first_published) : j.updated_at ? new Date(j.updated_at) : null,
    validThrough: null,
  }));
}

// Greenhouse returns the content field HTML-escaped.
const decodeEntities = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
