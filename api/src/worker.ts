import { PgBoss } from 'pg-boss';
import { config } from './config.js';
import { ingestAll } from './ingest/runner.js';
import { processNewJobs, sendPendingEmails } from './notify/pipeline.js';
import { sendDueReminders } from './notify/reminders.js';

const QUEUE = 'ingest-all';
const DIGEST = 'daily-digest';
const REMINDERS = 'app-reminders';

const boss = new PgBoss(config.DATABASE_URL);
boss.on('error', (e) => console.error('pg-boss error:', e.message));
await boss.start();
await boss.createQueue(QUEUE);
await boss.createQueue(DIGEST);
await boss.createQueue(REMINDERS);

// Once every 24 hours, at 02:00 Sri Lanka time (done well before the 08:00 digest). pg-boss makes sure only one
// worker runs a given tick, even with several workers started.
await boss.schedule(QUEUE, '0 2 * * *', null, { tz: 'Asia/Colombo' });
// Daily digest at 08:00 Sri Lanka time.
await boss.schedule(DIGEST, '0 8 * * *', null, { tz: 'Asia/Colombo' });
// Application reminders: checked hourly.
await boss.schedule(REMINDERS, '15 * * * *');

await boss.work(QUEUE, async () => {
  const started = Date.now();
  const results = await ingestAll();
  const ok = results.filter((r) => r.ok).length;
  console.log(`[ingest] ${ok}/${results.length} sources ok, ${results.reduce((n, r) => n + r.added, 0)} new, ${results.reduce((n, r) => n + r.expired, 0)} expired in ${Math.round((Date.now() - started) / 1000)}s`);
  // Match new jobs to people and send instant alerts (this also retries earlier emails that failed to send).
  const n = await processNewJobs(results.flatMap((r) => r.newJobIds));
  console.log(`[notify] ${n.matched} matches, ${n.emails} emails sent, ${n.failed} failed`);
});

await boss.work(DIGEST, async () => {
  const d = await sendPendingEmails('daily');
  console.log(`[digest] ${d.emails} digests sent to ${d.users} people, ${d.failed} failed`);
});

await boss.work(REMINDERS, async () => {
  const r = await sendDueReminders();
  if (r.due) console.log(`[reminders] ${r.due} due, ${r.emails} emails sent, ${r.failed} failed`);
});

console.log('Worker running: ingestion daily at 02:00 Asia/Colombo, daily digest at 08:00 Asia/Colombo, reminders hourly');
const stop = async () => { await boss.stop({ graceful: true }); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
