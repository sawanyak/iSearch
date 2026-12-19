import { readFileSync } from 'node:fs';
import { pool, query } from '../db.js';

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const read = (f: string) => readFileSync(new URL(`../../data/${f}`, import.meta.url), 'utf8').trim().split('\n');

// Members that are clearly not IT employers (banks, campuses, audit firms, BPO/outsourcing, etc).
// They are still imported, but inactive, so an admin can review and switch them on.
const NON_IT = /\b(bank|campus|college|university|institute|finance|tuition|legal|masks|advisory|kpmg|bpo|outsourc|resourcing|intrepid|advantis|donnelley|carsons|ceeid|keells holdings|learn\b|acbt|esoft|prima management|proaccount|domain registry|lankapay|tata)/i;
const CITIES = ['Colombo', 'Malabe', 'Kandy', 'Jaffna', 'Galle', 'Rajagiriya', 'Moratuwa', 'Battaramulla', 'Nugegoda', 'Dehiwala', 'Kotte', 'Gampaha', 'Maharagama', 'Piliyandala'];

const cleanSite = (w: string) => {
  w = w.trim();
  if (!w || /^no website$/i.test(w) || /linkedin\.com/i.test(w)) return null;
  return /^https?:\/\//i.test(w) ? w : `https://${w}`;
};
const cityOf = (addr: string) => CITIES.find((c) => addr.toLowerCase().includes(c.toLowerCase())) ?? (/sri lanka/i.test(addr) ? 'Sri Lanka' : null);

type Row = { name: string; website: string | null; hq: string | null; source: string; note: string | null; active: boolean };
const rows: Row[] = [];

for (const line of read('slasscom-members.raw.txt')) {
  const [name, site, ...addr] = line.split('|');
  const a = addr.join('|');
  const hq = /usa|sweden|dubai/i.test(a) ? null : cityOf(a);
  const nonIt = NON_IT.test(name);
  rows.push({ name: name.trim(), website: cleanSite(site), hq, source: 'slasscom',
    note: nonIt ? 'Likely not an IT employer: review before activating' : null, active: !nonIt });
}

const [h, ...extra] = read('companies.extra.csv').map((l) => l.split(','));
for (const r of extra) {
  const c = Object.fromEntries(h.map((k, i) => [k, r[i]?.trim() ?? '']));
  rows.push({ name: c.name, website: c.website || null, hq: c.headquarters || null, source: 'manual-draft',
    note: 'Added from general knowledge, not in the SLASSCOM list. Website unverified', active: true });
}

let n = 0;
for (const r of rows) {
  await query(
    `insert into companies (name, slug, website, headquarters, source, review_note, active, verified)
     values ($1,$2,$3,$4,$5,$6,$7,false)
     on conflict (slug) do update set website = excluded.website, headquarters = excluded.headquarters,
       source = excluded.source, review_note = excluded.review_note`,
    [r.name, slugify(r.name), r.website, r.hq, r.source, r.note, r.active],
  );
  n++;
}
const inactive = rows.filter((r) => !r.active).length;
console.log(`Seeded ${n} companies (${n - inactive} active, ${inactive} flagged inactive, all unverified)`);
await pool.end();
