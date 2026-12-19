import { PgBoss } from 'pg-boss';
import { config } from './config.js';
import { ingestAll } from './ingest/runner.js';

const QUEUE = 'ingest-all';

const boss = new PgBoss(config.DATABASE_URL);
boss.on('error', (e) => console.error('pg-boss error:', e.message));
await boss.start();
await boss.createQueue(QUEUE);

// Every 6 hours. pg-boss makes sure only one worker runs a given tick, even with several workers started.
await boss.schedule(QUEUE, '0 */6 * * *');

await boss.work(QUEUE, async () => {
  const started = Date.now();
  const results = await ingestAll();
  const ok = results.filter((r) => r.ok).length;
  console.log(`[ingest] ${ok}/${results.length} sources ok, ${results.reduce((n, r) => n + r.added, 0)} new, ${results.reduce((n, r) => n + r.expired, 0)} expired in ${Math.round((Date.now() - started) / 1000)}s`);
});

console.log('Worker running: ingestion every 6 hours');
const stop = async () => { await boss.stop({ graceful: true }); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
