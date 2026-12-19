import type { PoliteHttp } from '../http.js';
import type { NormalizedJob } from '../types.js';

// Documented public Postings API: https://github.com/lever/postings-api
export async function fetchLever(http: PoliteHttp, boardUrl: string): Promise<NormalizedJob[]> {
  const site = /lever\.co\/([a-z0-9_-]+)/i.exec(boardUrl)?.[1] ?? boardUrl;
  const data = await http.getJson<any[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`);
  return (Array.isArray(data) ? data : []).map((j) => ({
    externalId: String(j.id),
    title: String(j.text ?? '').trim(),
    description: (j.descriptionPlain ?? '').toString().slice(0, 8000) || null,
    location: j.categories?.location ?? null,
    applyUrl: j.hostedUrl ?? j.applyUrl,
    postedAt: j.createdAt ? new Date(j.createdAt) : null,
    validThrough: null,
    remote: j.workplaceType === 'remote',
  }));
}
