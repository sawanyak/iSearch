// Usage (from api/):
//   npm run ingest -- detect [--company <slug>] [--limit N]   find job sources on company sites (obeys robots.txt)
//   npm run ingest -- add <company-slug> <greenhouse|lever|workable|jsonld|mihcm|rootcode|workday|smartrecruiters|custom> <url>
//   npm run ingest -- run [--company <slug>] [--source <id>]  fetch jobs from enabled sources
//   npm run ingest -- digest                                   send the daily digest emails now
//   npm run ingest -- reminders                                send due application reminders now
//   npm run ingest -- status                                   show sources and latest run results
import { pool, query } from '../db.js';
import { detectCompany } from '../ingest/detect.js';
import { ingestAll } from '../ingest/runner.js';
import { PoliteHttp } from '../ingest/http.js';
import { processNewJobs, sendPendingEmails } from '../notify/pipeline.js';
import { sendDueReminders } from '../notify/reminders.js';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };

if (cmd === 'detect') {
  const slug = flag('company');
  const limit = Number(flag('limit') ?? 20);
  const { rows } = await query(
    `select c.id, c.name, c.website, c.careers_url from companies c
     where c.active and (c.website is not null or c.careers_url is not null) ${slug ? 'and c.slug = $1' : `and not exists (select 1 from company_sources s where s.company_id = c.id)`}
     order by c.id limit ${slug ? 1 : limit}`, slug ? [slug] : []);
  const http = new PoliteHttp();
  for (const c of rows) {
    const r = await detectCompany(c, http);
    console.log(`${r.company.padEnd(42)} ${r.sources.length ? r.sources.map((s) => `${s.type}:${s.url}`).join(', ') : `-- ${r.note ?? 'nothing found'}`}`);
  }
} else if (cmd === 'add') {
  const [slug, type, url] = rest;
  if (!slug || !type || !url || !/^(greenhouse|lever|workable|jsonld|mihcm|rootcode|workday|smartrecruiters|custom)$/.test(type) || !/^https?:\/\//.test(url)) {
    console.error('Usage: add <company-slug> <greenhouse|lever|workable|jsonld|mihcm|rootcode|workday|smartrecruiters|custom> <https-url>'); process.exit(1);
  }
  const c = await query<{ id: number }>('select id from companies where slug = $1', [slug]);
  if (!c.rows[0]) { console.error('No such company'); process.exit(1); }
  await query('insert into company_sources (company_id, type, url) values ($1,$2,$3) on conflict do nothing', [c.rows[0].id, type, url]);
  console.log('Source added');
} else if (cmd === 'run') {
  const results = await ingestAll({ companySlug: flag('company'), sourceId: flag('source') ? Number(flag('source')) : undefined });
  for (const r of results) console.log(`source ${r.sourceId}: ${r.ok ? 'ok' : 'FAILED'} found=${r.found} new=${r.added} updated=${r.updated} expired=${r.expired} skipped=${r.skipped}${r.error ? ` (${r.error})` : ''}`);
  if (!results.length) console.log('No enabled sources. Run "detect" or "add" first.');
  const n = await processNewJobs(results.flatMap((r) => r.newJobIds));
  console.log(`notifications: ${n.matched} matches, ${n.emails} emails sent, ${n.failed} failed`);
} else if (cmd === 'digest') {
  const d = await sendPendingEmails('daily');
  console.log(`digests: ${d.emails} sent to ${d.users} people, ${d.failed} failed`);
} else if (cmd === 'reminders') {
  const r = await sendDueReminders();
  console.log(`reminders: ${r.due} due, ${r.emails} emails sent, ${r.failed} failed`);
} else if (cmd === 'status') {
  const { rows } = await query(
    `select s.id, c.name, s.type, s.enabled, s.last_status, s.last_checked_at,
            (select count(*) from jobs j where j.source_id = s.id and j.status = 'active')::int as active_jobs
     from company_sources s join companies c on c.id = s.company_id order by s.id`);
  console.table(rows);
} else {
  console.log('Commands: detect | add | run | digest | reminders | status (see the header of this file)');
}
await pool.end();
