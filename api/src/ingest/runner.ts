import { createHash } from 'node:crypto';
import { query } from '../db.js';
import { classify, isSriLankan } from './classify.js';
import { fetchGreenhouse } from './adapters/greenhouse.js';
import { fetchLever } from './adapters/lever.js';
import { fetchWorkable } from './adapters/workable.js';
import { fetchJsonLd } from './adapters/jsonld.js';
import { fetchMihcm } from './adapters/mihcm.js';
import { fetchRootcode } from './adapters/rootcode.js';
import { fetchWorkday } from './adapters/workday.js';
import { fetchSmartRecruiters } from './adapters/smartrecruiters.js';
import { fetchCustom } from './adapters/custom.js';
import { BlockedError, PoliteHttp } from './http.js';
import type { NormalizedJob, Source } from './types.js';

/** A job is marked expired after being missing from this many consecutive successful runs. */
export const EXPIRE_AFTER_MISSED_RUNS = 2;

export type RunResult = {
  sourceId: number; ok: boolean; found: number; added: number; updated: number; expired: number; skipped: number;
  newJobIds: number[]; error?: string;
};

async function fetchJobs(http: PoliteHttp, s: Source): Promise<NormalizedJob[]> {
  switch (s.type) {
    case 'greenhouse': return fetchGreenhouse(http, s.url);
    case 'lever': return fetchLever(http, s.url);
    case 'workable': return fetchWorkable(http, s.url);
    case 'jsonld': return fetchJsonLd(http, s.url);
    case 'mihcm': return fetchMihcm(http, s.url);
    case 'rootcode': return fetchRootcode(http, s.url);
    case 'workday': return fetchWorkday(http, s.url);
    case 'smartrecruiters': return fetchSmartRecruiters(http, s.url);
    case 'custom': return fetchCustom(http, s.url);
    default: throw new Error(`Source type "${s.type}" is not supported yet`);
  }
}

const httpUrl = (u: unknown) => typeof u === 'string' && /^https?:\/\//i.test(u);
const hash = (...parts: (string | null)[]) => createHash('sha1').update(parts.map((p) => p ?? '').join('\u0001')).digest('hex');

export async function ingestSource(source: Source, http = new PoliteHttp()): Promise<RunResult> {
  const res: RunResult = { sourceId: source.id, ok: false, found: 0, added: 0, updated: 0, expired: 0, skipped: 0, newJobIds: [] };
  const run = await query<{ id: number }>('insert into ingestion_runs (source_id) values ($1) returning id', [source.id]);
  const finish = async (status: string, error?: string) => {
    await query('update ingestion_runs set finished_at = now(), found=$2, new_jobs=$3, updated=$4, expired=$5, error=$6 where id=$1',
      [run.rows[0].id, res.found, res.added, res.updated, res.expired, error ?? null]);
    await query('update company_sources set last_checked_at = now(), last_status = $2 where id = $1', [source.id, status]);
  };

  try {
    if (source.type === 'jsonld' && !(await http.robotsAllowed(source.url))) {
      await query('update company_sources set robots_allowed = false, enabled = false where id = $1', [source.id]);
      res.error = 'Blocked by robots.txt: source disabled';
      await finish('blocked by robots.txt', res.error);
      return res;
    }

    const raw = await fetchJobs(http, source);
    res.found = raw.length;

    const seen = new Map<string, NormalizedJob>();
    for (const j of raw) {
      if (!j.title || !j.externalId || !httpUrl(j.applyUrl) || !isSriLankan(j.location)) { res.skipped++; continue; }
      seen.set(j.externalId, j);
    }

    const existing = await query<{ id: number; external_id: string; content_hash: string; status: string; missed_runs: number }>(
      'select id, external_id, content_hash, status, missed_runs from jobs where source_id = $1', [source.id]);
    const byExt = new Map(existing.rows.map((r) => [r.external_id, r]));
    const activeBefore = existing.rows.filter((r) => r.status === 'active').length;

    // Safety net: a source that suddenly returns nothing is more likely a broken parser than a company with no jobs.
    if (seen.size === 0 && activeBefore >= 3) {
      res.error = `Suspicious empty result (had ${activeBefore} active jobs): nothing was expired`;
      await finish('error: empty result', res.error);
      return res;
    }

    for (const j of seen.values()) {
      const c = classify({ title: j.title, description: j.description, location: j.location, remote: j.remote });
      const h = hash(j.title, j.description, j.location, j.applyUrl);
      const prev = byExt.get(j.externalId);

      if (!prev) {
        // Same posting already listed through another source of this company: don't show it twice.
        const dup = await query(
          `select 1 from jobs where company_id = $1 and source_id <> $2 and status = 'active'
             and lower(title) = lower($3) and coalesce(lower(location),'') = coalesce(lower($4),'') limit 1`,
          [source.company_id, source.id, j.title, j.location]);
        if (dup.rowCount) { res.skipped++; continue; }
      }

      const r = await query<{ id: number }>(
        `insert into jobs (company_id, source_id, external_id, title, normalized_role, description, location, work_mode, job_type, level,
                           skills, apply_url, posted_at, valid_through, content_hash, status, missed_runs, last_seen_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'active',0,now())
         on conflict (source_id, external_id) do update set
           title=excluded.title, normalized_role=excluded.normalized_role, description=excluded.description, location=excluded.location,
           work_mode=excluded.work_mode, job_type=excluded.job_type, level=excluded.level, skills=excluded.skills,
           apply_url=excluded.apply_url, posted_at=coalesce(excluded.posted_at, jobs.posted_at), valid_through=excluded.valid_through,
           content_hash=excluded.content_hash, status='active', missed_runs=0, last_seen_at=now()
         returning id`,
        [source.company_id, source.id, j.externalId, j.title, c.normalizedRole, j.description, j.location, c.workMode, c.jobType, c.level,
         c.skills, j.applyUrl, j.postedAt, j.validThrough, h]);
      if (!prev) { res.added++; res.newJobIds.push(r.rows[0].id); }
      else if (prev.content_hash !== h || prev.status !== 'active') res.updated++;
    }

    // Jobs of this source that were not in this successful run: count a miss, expire after repeated misses.
    const missing = existing.rows.filter((r) => r.status === 'active' && !seen.has(r.external_id)).map((r) => r.id);
    if (missing.length) {
      const e = await query(
        `update jobs set missed_runs = missed_runs + 1,
                status = case when missed_runs + 1 >= $2 then 'expired' else status end
         where id = any($1) returning status`, [missing, EXPIRE_AFTER_MISSED_RUNS]);
      res.expired += e.rows.filter((r) => r.status === 'expired').length;
    }
    // Deadlines that have passed.
    const late = await query(`update jobs set status = 'expired' where source_id = $1 and status = 'active' and valid_through < now()`, [source.id]);
    res.expired += late.rowCount ?? 0;

    res.ok = true;
    await finish(`ok: ${seen.size} jobs`);
    return res;
  } catch (e: any) {
    res.error = e instanceof BlockedError ? `Blocked: ${e.message}` : String(e?.message ?? e);
    // A failed run never expires anything: we only know a job is gone from a successful read.
    await finish(`error: ${res.error}`.slice(0, 200), res.error);
    return res;
  }
}

export async function ingestAll(opts: { companySlug?: string; sourceId?: number } = {}, http = new PoliteHttp()): Promise<RunResult[]> {
  const params: unknown[] = [];
  let where = 's.enabled and c.active';
  if (opts.sourceId) { params.push(opts.sourceId); where += ` and s.id = $${params.length}`; }
  if (opts.companySlug) { params.push(opts.companySlug); where += ` and c.slug = $${params.length}`; }
  const { rows } = await query<Source>(
    `select s.id, s.company_id, s.type, s.url from company_sources s join companies c on c.id = s.company_id
     where ${where} order by s.last_checked_at nulls first, s.id`, params);
  const out: RunResult[] = [];
  for (const s of rows) out.push(await ingestSource(s, http)); // one at a time: politeness over speed
  return out;
}
