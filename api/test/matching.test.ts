import { describe, expect, it } from 'vitest';
import { scoreJob, type MatchJob, type MatchProfile } from '../src/notify/matching.js';

const profile: MatchProfile = { roles: ['backend developer'], skills: ['node.js', 'sql', 'docker'], locations: ['colombo'], work_modes: ['hybrid'], job_types: ['internship'] };
const job = (o: Partial<MatchJob> = {}): MatchJob => ({
  title: 'Backend Developer Intern', normalized_role: 'backend developer', skills: ['node.js', 'sql', 'docker'],
  location: 'Colombo, Sri Lanka', work_mode: 'hybrid', job_type: 'internship', level: 'intern', ...o });

describe('scoreJob', () => {
  it('gives a perfect fit 100 with readable reasons', () => {
    const m = scoreJob(profile, job());
    expect(m.score).toBe(100);
    expect(m.reasons).toEqual(expect.arrayContaining(['Role: backend developer', 'Skills: node.js, sql, docker', 'Work mode: hybrid', 'Type: internship']));
  });
  it('scores an unrelated job low', () => {
    expect(scoreJob(profile, job({ title: 'HR Executive', normalized_role: null, skills: ['excel'], location: 'Kandy', work_mode: 'onsite', job_type: 'other' })).score).toBeLessThan(25);
  });
  it('rewards role matches by title text and partial matches less', () => {
    const exact = scoreJob(profile, job({ normalized_role: null, title: 'Senior-ish Backend Developer Trainee' })).score;
    const related = scoreJob(profile, job({ normalized_role: 'software engineer', title: 'Software Engineer Intern' })).score;
    const none = scoreJob(profile, job({ normalized_role: 'qa engineer', title: 'QA Intern' })).score;
    expect(exact).toBeGreaterThan(related);
    expect(related).toBeGreaterThan(none);
  });
  it('counts skill overlap proportionally', () => {
    const all = scoreJob(profile, job()).score;
    const some = scoreJob(profile, job({ skills: ['node.js', 'java', 'php', 'go'] })).score;
    const zero = scoreJob(profile, job({ skills: ['java', 'php'] })).score;
    expect(all).toBeGreaterThan(some); expect(some).toBeGreaterThan(zero);
  });
  it('treats unknown data neutrally instead of as a mismatch', () => {
    const known = scoreJob(profile, job({ work_mode: 'onsite' })).score; // known mismatch
    const unknown = scoreJob(profile, job({ work_mode: null })).score;
    expect(unknown).toBeGreaterThan(known);
    expect(scoreJob({ ...profile, skills: [] }, job()).score).toBeGreaterThan(60);
  });
  it('matches remote jobs to people who accept remote', () => {
    const p = { ...profile, locations: ['remote'], work_modes: [] };
    expect(scoreJob(p, job({ location: 'Anywhere', work_mode: 'remote' })).reasons.some((r) => r.startsWith('Location'))).toBe(true);
  });
  it('heavily discounts senior roles', () => {
    expect(scoreJob(profile, job({ level: 'senior', job_type: 'other' })).score).toBeLessThan(35);
  });
  it('stays within 0..100 for empty profiles', () => {
    const m = scoreJob({ roles: [], skills: [], locations: [], work_modes: [], job_types: [] }, job());
    expect(m.score).toBeGreaterThanOrEqual(0); expect(m.score).toBeLessThanOrEqual(100);
  });
});
