import { describe, expect, it } from 'vitest';
import { classify, htmlToText, isSriLankan } from '../src/ingest/classify.js';
import { parseJsonLd } from '../src/ingest/adapters/jsonld.js';
import { fetchGreenhouse } from '../src/ingest/adapters/greenhouse.js';
import { fetchLever } from '../src/ingest/adapters/lever.js';
import { fetchWorkable } from '../src/ingest/adapters/workable.js';
import { parseMihcm } from '../src/ingest/adapters/mihcm.js';
import { fetchSmartRecruiters, smartRecruitersCompany } from '../src/ingest/adapters/smartrecruiters.js';
import { fetchWorkday, parseWorkdayUrl } from '../src/ingest/adapters/workday.js';
import { fetchRootcode, parseRootcode, rootcodeSlug } from '../src/ingest/adapters/rootcode.js';
import { fetchCustom, parseJrc } from '../src/ingest/adapters/custom.js';
import { detectInHtml } from '../src/ingest/detect.js';
import { fakeHttp } from './helpers.js';

describe('classify', () => {
  it('detects job type and level from the title', () => {
    expect(classify({ title: 'Software Engineering Intern' })).toMatchObject({ jobType: 'internship', level: 'intern' });
    expect(classify({ title: 'Associate QA Engineer' })).toMatchObject({ jobType: 'graduate', normalizedRole: 'qa engineer' });
    expect(classify({ title: 'Junior Backend Developer' })).toMatchObject({ jobType: 'junior', normalizedRole: 'backend developer' });
    expect(classify({ title: 'Senior Staff Engineer' })).toMatchObject({ jobType: 'other', level: 'senior' });
  });
  it('detects work mode and skills', () => {
    expect(classify({ title: 'Dev', description: 'This is a hybrid role' }).workMode).toBe('hybrid');
    expect(classify({ title: 'Dev', remote: true }).workMode).toBe('remote');
    const s = classify({ title: 'Full Stack Dev', description: 'React, Node.js, PostgreSQL, C#, CI/CD and Java (not JavaScript-only)' }).skills;
    expect(s).toEqual(expect.arrayContaining(['react', 'node.js', 'postgresql', 'c#', 'ci/cd', 'java', 'javascript']));
    expect(classify({ title: 'Dev', description: 'We love Javascript' }).skills).not.toContain('java'); // no partial-word matches
  });
  it('keeps only Sri Lankan locations', () => {
    expect(isSriLankan('Colombo, Sri Lanka')).toBe(true);
    expect(isSriLankan(null)).toBe(true);
    expect(isSriLankan('London, UK')).toBe(false);
    expect(isSriLankan('Austin, TX')).toBe(false);
  });
  it('turns HTML into readable text without scripts', () => {
    const t = htmlToText('<p>Hello</p><script>alert(1)</script><ul><li>One</li><li>Two</li></ul>');
    expect(t).toContain('Hello'); expect(t).toContain('One'); expect(t).not.toContain('alert');
  });
});

describe('adapters', () => {
  it('parses Greenhouse', async () => {
    const { http } = fakeHttp({ 'https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true': { body: JSON.stringify({ jobs: [
      { id: 1, title: 'Intern', absolute_url: 'https://boards.greenhouse.io/acme/jobs/1', location: { name: 'Colombo' }, content: '&lt;p&gt;Build &amp;amp; ship&lt;/p&gt;', first_published: '2026-12-01T00:00:00Z' }] }) } });
    const [j] = await fetchGreenhouse(http, 'https://boards.greenhouse.io/acme');
    expect(j).toMatchObject({ externalId: '1', title: 'Intern', location: 'Colombo', applyUrl: 'https://boards.greenhouse.io/acme/jobs/1' });
    expect(j.description).toContain('Build & ship');
  });
  it('parses Lever', async () => {
    const { http } = fakeHttp({ 'https://api.lever.co/v0/postings/acme?mode=json': { body: JSON.stringify([
      { id: 'abc', text: 'QA Trainee', hostedUrl: 'https://jobs.lever.co/acme/abc', categories: { location: 'Sri Lanka' }, descriptionPlain: 'Test things', workplaceType: 'remote', createdAt: 1764547200000 }]) } });
    const [j] = await fetchLever(http, 'https://jobs.lever.co/acme');
    expect(j).toMatchObject({ externalId: 'abc', title: 'QA Trainee', remote: true, location: 'Sri Lanka' });
    expect(j.postedAt?.getUTCFullYear()).toBe(2025);
  });
  it('parses Workable', async () => {
    const { http } = fakeHttp({ 'https://apply.workable.com/api/v1/widget/accounts/acme?details=true': { body: JSON.stringify({ jobs: [
      { shortcode: 'XY12', title: 'Dev', city: 'Colombo', country: 'Sri Lanka', application_url: 'https://apply.workable.com/acme/j/XY12/apply', description: '<p>Hi</p>' }] }) } });
    const [j] = await fetchWorkable(http, 'https://apply.workable.com/acme');
    expect(j).toMatchObject({ externalId: 'XY12', location: 'Colombo, Sri Lanka' });
  });
  it('parses JSON-LD JobPosting in @graph, lists, and ignores junk', () => {
    const html = `<html><script type="application/ld+json">{"@graph":[{"@type":"Organization","name":"X"},{"@type":"JobPosting","title":"Dev Intern","url":"https://x.example/j/1","identifier":{"value":"J1"},"datePosted":"2026-12-10","validThrough":"2027-01-10","jobLocation":{"address":{"addressLocality":"Colombo","addressCountry":"LK"}},"description":"<p>Hello</p>"}]}</script>
      <script type="application/ld+json">[{"@type":"JobPosting","title":"QA","url":"https://x.example/j/2"}]</script>
      <script type="application/ld+json">{ not json</script></html>`;
    const jobs = parseJsonLd(html, 'https://x.example/careers');
    expect(jobs.map((j) => j.externalId)).toEqual(['J1', 'https://x.example/j/2']);
    expect(jobs[0]).toMatchObject({ title: 'Dev Intern', location: 'Colombo, LK', description: 'Hello' });
    expect(jobs[0].validThrough?.getUTCFullYear()).toBe(2027);
  });
  it('detects job boards in page HTML', () => {
    const html = '<a href="https://boards.greenhouse.io/acme/jobs/1">x</a><iframe src="https://apply.workable.com/zed/"></iframe><a href="https://jobs.lever.co/embed">e</a>';
    expect(detectInHtml(html, 'https://x.example')).toEqual([
      { type: 'greenhouse', url: 'https://boards.greenhouse.io/acme' },
      { type: 'workable', url: 'https://apply.workable.com/zed' },
    ]); // "jobs.lever.co/embed" is not a real board, so it is ignored
  });
});

describe('MiHCM career portal', () => {
  const PORTAL = 'https://hcm.example.lk/CareerPortal/Careers?q=tok%2Babc%3D%3D';
  const card = (code: string, name: string, office: string, closing: string, desc = '') => `
    <div class="hcm-jpp-job" id="vacant-${code}" data-rrf-code="${code}" data-id="x">
      <div class="hcm-jpp-position"><div class="hcm-jpp-name"><span>${name}</span></div><div class="hcm-jpp-count">01</div></div>
      <div class="hcm-jpp-location"><div><span>${office}</span></div></div>
      <div class="hcm-jpp-closing_date"><span>Closing Date :</span><span>${closing}</span></div>
      <div class="hcm-jpp-view">View Details</div>
      <input type="hidden" id="hcm-jpp-description" value="${desc}" />
    </div>`;

  it('reads every card: code, title, office, closing date, description and a per-job advert link', () => {
    const html = `<div class="hcm-jpp-jobs">${card('5195', 'Senior Engineer - DevOps', 'HO/ Software Floor', '31/12/2026', '&lt;p&gt;Run &amp;amp; scale&lt;/p&gt;')}${card('77', 'Intern - Finance', 'Corporate H/O', '05/01/2027')}</div>`;
    const jobs = parseMihcm(html, PORTAL);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      externalId: '5195', title: 'Senior Engineer - DevOps', location: 'HO/ Software Floor, Sri Lanka', description: 'Run & scale',
      applyUrl: 'https://hcm.example.lk/CareerPortal/Advert?id=5195&schema=tok%2Babc%3D%3D',
    });
    expect(jobs[0].validThrough?.toISOString()).toBe('2026-12-31T23:59:59.000Z');
    expect(jobs[1].description).toBeNull();
    expect(jobs[1].validThrough?.toISOString()).toBe('2027-01-05T23:59:59.000Z');
  });

  it('ignores a page with no cards, and keeps offices that are already recognisably Sri Lankan', () => {
    expect(parseMihcm('<html><body>No vacancies</body></html>', PORTAL)).toEqual([]);
    expect(isSriLankan(parseMihcm(card('1', 'Dev', 'Kandy', '01/01/2027'), PORTAL)[0].location)).toBe(true);
  });

  it('is detected from the company careers page, which links out to the portal', () => {
    const html = `<a href="https://hcm.example.lk/CareerPortal/Careers?q=tok%2Babc%3D%3D">Apply</a><a href="/about">About</a>`;
    expect(detectInHtml(html, 'https://co.example/careers')).toEqual([{ type: 'mihcm', url: PORTAL }]);
  });
});

describe('Rootcode careers endpoint', () => {
  const job = (o: any) => ({ id: 4591126, position_name: 'Intern - Marketing', description: '<p>Help <b>us</b></p>', location_display: 'Colombo, Sri Lanka', is_remote: null, ...o });

  it('builds the same job-page slug as the site (punctuation dropped, hyphenated, id appended; a trailing bracket leaves a double hyphen, as on the site)', () => {
    expect(rootcodeSlug('Intern - Marketing', 4591126)).toBe('intern-marketing-4591126');
    expect(rootcodeSlug('Associate Manager - People & Administration', 1)).toBe('associate-manager-people-administration-1');
    expect(rootcodeSlug('Full-Stack Software Engineer (In Estonia)', 2)).toBe('full-stack-software-engineer-in-estonia--2');
  });

  it('maps results to jobs, skipping entries with no title or id', () => {
    const jobs = parseRootcode({ results: [job({}), job({ id: 9, is_remote: true, location_display: '' , city: 'Colombo', country: 'Sri Lanka' }), job({ position_name: ' ' }), { position_name: 'No id' }] }, 'https://rootcode.ai');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ externalId: '4591126', title: 'Intern - Marketing', description: 'Help us', location: 'Colombo, Sri Lanka', applyUrl: 'https://rootcode.ai/careers/intern-marketing-4591126', remote: false });
    expect(jobs[1]).toMatchObject({ externalId: '9', location: 'Colombo, Sri Lanka', remote: true });
    expect(parseRootcode(null, 'https://rootcode.ai')).toEqual([]);
  });

  it('follows "next" only within the same site, and fails clearly on a non-JSON answer', async () => {
    const json = { 'content-type': 'application/json' };
    const { http } = fakeHttp({
      'https://rootcode.ai/api/jobs': { body: JSON.stringify({ results: [job({ id: 1 })], next: 'https://rootcode.ai/api/jobs?page=2' }), headers: json },
      'https://rootcode.ai/api/jobs?page=2': { body: JSON.stringify({ results: [job({ id: 2 })], next: 'https://evil.example/x' }), headers: json },
    });
    expect((await fetchRootcode(http, 'https://rootcode.ai/api/jobs')).map((j) => j.externalId)).toEqual(['1', '2']);
    const bad = fakeHttp({ 'https://rootcode.ai/api/jobs': { body: '<html>oops</html>', headers: { 'content-type': 'text/html' } } }).http;
    await expect(fetchRootcode(bad, 'https://rootcode.ai/api/jobs')).rejects.toThrow(/did not return JSON/);
  });

  it('is detected from the Rootcode careers page only', () => {
    expect(detectInHtml('<html></html>', 'https://rootcode.ai/careers')).toEqual([{ type: 'rootcode', url: 'https://rootcode.ai/api/jobs' }]);
    expect(detectInHtml('<html></html>', 'https://www.rootcode.ai/careers')).toHaveLength(1);
    expect(detectInHtml('<html></html>', 'https://notrootcode.ai/careers')).toEqual([]);
  });
});

describe('Workday career sites', () => {
  const SITE = 'https://wd5.myworkdaysite.com/recruiting/acme/careers/jobs?locations=abc123';
  const API = 'https://wd5.myworkdaysite.com/wday/cxs/acme/careers';
  const json = { 'content-type': 'application/json' };
  const detail = (req: string, extra: any = {}) => ({ body: JSON.stringify({ jobPostingInfo: { jobReqId: req, title: `Role ${req}`, jobDescription: '<p>Build <b>things</b></p>', location: 'Acme  -  Sri Lanka', startDate: '2026-12-17', externalUrl: `https://wd5.myworkdaysite.com/recruiting/acme/careers/job/Colombo/Role_${req}`, ...extra } }), headers: json });

  it('reads tenant, site and filters from both URL shapes, and rejects other URLs', () => {
    expect(parseWorkdayUrl(SITE)).toEqual({ origin: 'https://wd5.myworkdaysite.com', tenant: 'acme', site: 'careers', facets: { locations: ['abc123'] } });
    expect(parseWorkdayUrl('https://acme.wd3.myworkdayjobs.com/en-US/External?jobFamilyGroup=a&jobFamilyGroup=b'))
      .toEqual({ origin: 'https://acme.wd3.myworkdayjobs.com', tenant: 'acme', site: 'External', facets: { jobFamilyGroup: ['a', 'b'] } });
    expect(parseWorkdayUrl('https://acme.wd3.myworkdayjobs.com/External')?.site).toBe('External');
    expect(parseWorkdayUrl('https://example.com/careers')).toBeNull();
    expect(parseWorkdayUrl('not a url')).toBeNull();
  });

  it('lists with the filter, pages through results, and reads each posting', async () => {
    const bodies: any[] = [];
    const { http, calls } = fakeHttp({
      [`${API}/jobs`]: () => {
        const n = bodies.length; bodies.push(n);
        const page = n === 0 ? Array.from({ length: 20 }, (_, i) => ({ title: `Role ${i}`, externalPath: `/job/Colombo/Role_${i}` })) : [{ title: 'Role 20', externalPath: '/job/Colombo/Role_20' }];
        return { body: JSON.stringify({ total: n === 0 ? 21 : 0, jobPostings: page }), headers: json }; // Workday sends total only on the first page
      },
      ...Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`${API}/job/Colombo/Role_${i}`, detail(String(i))])),
    });
    const jobs = await fetchWorkday(http, SITE);
    expect(jobs).toHaveLength(21);
    expect(jobs[0]).toMatchObject({ externalId: '0', title: 'Role 0', description: 'Build things', location: 'Acme - Sri Lanka', applyUrl: 'https://wd5.myworkdaysite.com/recruiting/acme/careers/job/Colombo/Role_0' });
    expect(jobs[0].postedAt?.toISOString()).toBe('2026-12-17T00:00:00.000Z');
    expect(calls.filter((c) => c.endsWith('/jobs'))).toHaveLength(2);
  });

  it('sends the location filter in the request body', async () => {
    let sent = '';
    const fetchImpl = (async (input: any, init: any) => {
      const url = String(input instanceof URL ? input.href : input);
      if (init?.method === 'POST') { sent = String(init.body); return new Response(JSON.stringify({ total: 0, jobPostings: [] }), { status: 200, headers: json }); }
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const { PoliteHttp } = await import('../src/ingest/http.js');
    const http = new PoliteHttp({ fetchImpl, minDelayMs: 0, sleep: async () => {}, userAgent: 'TestBot/1.0' });
    expect(await fetchWorkday(http, SITE)).toEqual([]);
    expect(JSON.parse(sent)).toMatchObject({ appliedFacets: { locations: ['abc123'] }, limit: 20, offset: 0 });
  });

  it('marks a Sri Lankan posting as such even if its location text omits the country', async () => {
    const { http } = fakeHttp({
      [`${API}/jobs`]: { body: JSON.stringify({ total: 1, jobPostings: [{ title: 'X', externalPath: '/job/a/X_1' }] }), headers: json },
      [`${API}/job/a/X_1`]: detail('1', { location: 'Head Office', jobRequisitionLocation: { country: { alpha2Code: 'LK' } } }),
    });
    expect((await fetchWorkday(http, SITE))[0].location).toBe('Head Office, Sri Lanka');
  });

  it('fails the run (rather than reporting an empty board) when jobs are listed but none can be read', async () => {
    const { http } = fakeHttp({ [`${API}/jobs`]: { body: JSON.stringify({ total: 1, jobPostings: [{ title: 'X', externalPath: '/job/a/X_1' }] }), headers: json } });
    await expect(fetchWorkday(http, SITE)).rejects.toThrow(/none of their pages/);
    await expect(fetchWorkday(http, 'https://example.com/x')).rejects.toThrow(/Not a recognised/);
  });

  it('only requests details for postings that can be Sri Lankan, so a company-wide list is cheap', async () => {
    const { http, calls } = fakeHttp({
      [`${API}/jobs`]: { body: JSON.stringify({ total: 4, jobPostings: [
        { title: 'A', externalPath: '/job/a/A_1', locationsText: 'Lyon' },
        { title: 'B', externalPath: '/job/b/B_2', locationsText: 'Sysco LABS - Sri Lanka' },
        { title: 'C', externalPath: '/job/c/C_3', locationsText: '2 Locations' },
        { title: 'D', externalPath: '/job/d/D_4', locationsText: 'Houston' },
      ] }), headers: json },
      [`${API}/job/b/B_2`]: detail('2'), [`${API}/job/c/C_3`]: detail('3'),
    });
    const jobs = await fetchWorkday(http, 'https://wd5.myworkdaysite.com/recruiting/acme/careers/jobs');
    expect(jobs.map((j) => j.externalId)).toEqual(['2', '3']);
    expect(calls.filter((c) => c.includes('/job/'))).toEqual([`${API}/job/b/B_2`, `${API}/job/c/C_3`]);
  });

  it('is detected from the saved careers URL or from a link on the company page', () => {
    expect(detectInHtml('<html></html>', SITE)).toEqual([{ type: 'workday', url: SITE }]);
    expect(detectInHtml('<a href="https://acme.wd3.myworkdayjobs.com/External?x=1&amp;y=2">Jobs</a>', 'https://acme.example/careers'))
      .toEqual([{ type: 'workday', url: 'https://acme.wd3.myworkdayjobs.com/External?x=1&y=2' }]);
  });
});

describe('SmartRecruiters', () => {
  const API = 'https://api.smartrecruiters.com/v1/companies/Acme1/postings';
  const json = { 'content-type': 'application/json' };
  const posting = (id: string, extra: any = {}) => ({ id, name: `Role ${id}`, releasedDate: '2026-12-18T09:14:09.691Z', location: { city: 'Colombo', country: 'lk', fullLocation: 'Colombo, Western Province, Sri Lanka', remote: false }, ...extra });
  const detail = (id: string) => ({ body: JSON.stringify({ postingUrl: `https://jobs.smartrecruiters.com/Acme1/${id}-role`, jobAd: { sections: {
    companyDescription: { text: '<p>About the company</p>' }, jobDescription: { text: '<p>Build <b>APIs</b></p>' }, qualifications: { text: '<ul><li>Node.js</li></ul>' } } } }), headers: json });

  it('finds the company id in the URL shapes SmartRecruiters uses, and rejects other URLs', () => {
    expect(smartRecruitersCompany('https://jobs.smartrecruiters.com/IFS1')).toBe('IFS1');
    expect(smartRecruitersCompany('https://jobs.smartrecruiters.com/IFS1/744000071039630-some-role')).toBe('IFS1');
    expect(smartRecruitersCompany('https://careers.smartrecruiters.com/Acme')).toBe('Acme');
    expect(smartRecruitersCompany('https://jobs.smartrecruiters.com/oneclick-ui/company/IFS1/publication/x')).toBe('IFS1');
    expect(smartRecruitersCompany('https://api.smartrecruiters.com/v1/companies/IFS1/postings')).toBe('IFS1');
    expect(smartRecruitersCompany('https://jobs.smartrecruiters.com/')).toBeNull();
    expect(smartRecruitersCompany('https://jobs.smartrecruiters.com/oneclick-ui')).toBeNull();
    expect(smartRecruitersCompany('https://example.com/Acme1')).toBeNull();
  });

  it('asks only for Sri Lankan postings, pages through them, and keeps the role and qualifications text', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => posting(`a${i}`));
    const { http, calls } = fakeHttp({
      [`${API}?country=lk&limit=100&offset=0`]: { body: JSON.stringify({ totalFound: 101, content: page1 }), headers: json },
      [`${API}?country=lk&limit=100&offset=100`]: { body: JSON.stringify({ totalFound: 101, content: [posting('b0')] }), headers: json },
      ...Object.fromEntries([...page1.map((p) => p.id), 'b0'].map((id) => [`${API}/${id}`, detail(id)])),
    });
    const jobs = await fetchSmartRecruiters(http, 'https://jobs.smartrecruiters.com/Acme1');
    expect(jobs).toHaveLength(101);
    expect(jobs[0]).toMatchObject({ externalId: 'a0', title: 'Role a0', description: 'Build APIs\n\nNode.js', location: 'Colombo, Western Province, Sri Lanka', applyUrl: 'https://jobs.smartrecruiters.com/Acme1/a0-role', remote: false });
    expect(jobs[0].description).not.toMatch(/About the company/);
    expect(jobs[0].postedAt?.toISOString()).toBe('2026-12-18T09:14:09.691Z');
    expect(calls.filter((c) => c.includes('country=lk'))).toHaveLength(2);
  });

  it('keeps a job from the list when its detail page fails, and skips entries with no id or title', async () => {
    const { http } = fakeHttp({
      [`${API}?country=lk&limit=100&offset=0`]: { body: JSON.stringify({ totalFound: 3, content: [posting('x1'), posting('x2', { name: ' ' }), { name: 'No id' }] }), headers: json },
    }); // every detail request 404s
    const jobs = await fetchSmartRecruiters(http, 'https://jobs.smartrecruiters.com/Acme1');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ externalId: 'x1', description: null, applyUrl: 'https://jobs.smartrecruiters.com/Acme1/x1' });
    await expect(fetchSmartRecruiters(http, 'https://example.com/x')).rejects.toThrow(/Not a recognised/);
  });

  it('is detected from the saved careers URL or a link on the company page', () => {
    expect(detectInHtml('<html></html>', 'https://jobs.smartrecruiters.com/IFS1')).toEqual([{ type: 'smartrecruiters', url: 'https://jobs.smartrecruiters.com/IFS1' }]);
    expect(detectInHtml('<a href="https://jobs.smartrecruiters.com/Acme1/123-dev">Dev</a><a href="https://jobs.smartrecruiters.com/Acme1/456-qa">QA</a>', 'https://acme.example/careers'))
      .toEqual([{ type: 'smartrecruiters', url: 'https://jobs.smartrecruiters.com/Acme1' }]);
  });
});

describe('hand-written careers pages (JRC Software)', () => {
  const URL_ = 'https://www.jrcsoftware.com/careers.html';
  const card = (id: string, title: string) => `<details class="position-card-expanded" id="${id}"><summary><h3 class="position-title">${title}</h3></summary>
    <div class="position-accordion-body"><div class="position-meta"><span class="position-tag">Full Time</span><span class="position-tag">On Site</span></div>
    <p>Write <b>Java</b> code.</p><div><p>Send Your Resume to</p><a href="mailto:careers@jrcsoftware.com">careers@jrcsoftware.com</a></div></div></details>`;
  const page = `<body><!-- <p>We're Not Hiring Today</p> ${card('old', 'Commented Out')} --><section>${card('intern-se', 'Intern - Software Engineer')}${card('pm', 'Project Manager')}</section></body>`;

  it('reads live openings, ignores commented-out ones, and links to each opening on the page', () => {
    const jobs = parseJrc(page, `${URL_}#top`);
    expect(jobs.map((j) => j.title)).toEqual(['Intern - Software Engineer', 'Project Manager']);
    expect(jobs[0]).toMatchObject({ externalId: 'intern-se', location: 'Sri Lanka', applyUrl: `${URL_}#intern-se` });
    expect(jobs[0].description).toBe('Full Time · On Site\n\nWrite Java code.');
  });

  it('accepts an empty board only when the page says it is not hiring', () => {
    expect(parseJrc("<body><p>We're Not Hiring Today</p></body>", URL_)).toEqual([]);
    expect(() => parseJrc('<body><p>New design</p></body>', URL_)).toThrow(/layout/);
  });

  it('is fetched and detected only for supported sites', async () => {
    const { http } = fakeHttp({ [URL_]: { body: page, headers: { 'content-type': 'text/html' } } });
    expect(await fetchCustom(http, URL_)).toHaveLength(2);
    await expect(fetchCustom(http, 'https://example.com/careers')).rejects.toThrow(/No reader/);
    expect(detectInHtml('<html></html>', URL_)).toEqual([{ type: 'custom', url: URL_ }]);
    expect(detectInHtml('<html></html>', 'https://notjrcsoftware.com/careers.html')).toEqual([]);
  });
});
