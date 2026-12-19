// DEV ONLY. Inserts clearly labelled fake jobs so the UI can be built and tested before the real
// ingestion pipeline exists. Every title starts with "[DEMO]" and apply_url points at the company's
// own website, never at a real posting. Run `npm run seed:demo -- --clear` to remove them.
import { pool, query } from '../db.js';

if (process.argv.includes('--clear')) {
  const r = await query(`delete from jobs where external_id like 'demo-%'`);
  console.log(`Removed ${r.rowCount} demo jobs`);
  await pool.end();
  process.exit(0);
}

const templates = [
  { title: 'Software Engineering Intern', type: 'internship', mode: 'hybrid', skills: ['javascript', 'react', 'git'], level: 'intern' },
  { title: 'Backend Developer Intern', type: 'internship', mode: 'onsite', skills: ['node.js', 'sql', 'docker'], level: 'intern' },
  { title: 'Associate QA Engineer', type: 'graduate', mode: 'onsite', skills: ['selenium', 'sql', 'git'], level: 'graduate' },
  { title: 'Junior Full Stack Developer', type: 'junior', mode: 'hybrid', skills: ['typescript', 'react', 'node.js'], level: 'junior' },
  { title: 'Graduate Data Engineer', type: 'graduate', mode: 'remote', skills: ['python', 'sql', 'aws'], level: 'graduate' },
  { title: 'Mobile Developer Intern', type: 'internship', mode: 'hybrid', skills: ['flutter', 'dart', 'git'], level: 'intern' },
  { title: 'DevOps Intern', type: 'internship', mode: 'onsite', skills: ['docker', 'aws', 'linux'], level: 'intern' },
  { title: 'UI/UX Design Intern', type: 'internship', mode: 'remote', skills: ['figma', 'ux'], level: 'intern' },
];

const { rows: companies } = await query<{ id: number; headquarters: string | null; website: string | null }>(
  `select id, headquarters, website from companies where active and website is not null and source = 'slasscom' order by id limit 12`,
);

// source_id is NULL for demo rows, so the unique constraint cannot dedupe them: clear first.
await query(`delete from jobs where external_id like 'demo-%'`);

let n = 0;
for (const [ci, c] of companies.entries()) {
  for (let k = 0; k < 2 + (ci % 3); k++) {
    const t = templates[(ci * 3 + k) % templates.length];
    await query(
      `insert into jobs (company_id, external_id, title, description, location, work_mode, job_type, level, skills, apply_url, posted_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now() - ($11 || ' days')::interval)
       on conflict (source_id, external_id) do nothing`,
      [c.id, `demo-${c.id}-${k}`, `[DEMO] ${t.title}`,
       'Demo posting for development. It is not a real vacancy. Follow the company website for real openings.',
       c.headquarters ?? 'Colombo', t.mode, t.type, t.level, t.skills, c.website, String((ci + k * 2) % 14)],
    );
    n++;
  }
}
console.log(`Inserted up to ${n} demo jobs across ${companies.length} companies`);
await pool.end();
