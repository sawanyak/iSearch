import { describe, expect, it } from 'vitest';
import { classify, htmlToText, isSriLankan } from '../src/ingest/classify.js';
import { parseJsonLd } from '../src/ingest/adapters/jsonld.js';
import { fetchGreenhouse } from '../src/ingest/adapters/greenhouse.js';
import { fetchLever } from '../src/ingest/adapters/lever.js';
import { fetchWorkable } from '../src/ingest/adapters/workable.js';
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
