import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, query } from '../src/db.js';

const app = createApp();
const email = `t${Date.now()}@example.com`;
const goodProfile = {
  full_name: 'Test User', university: 'UoM', graduation_year: 2027,
  roles: ['Backend Developer', 'backend developer'], skills: ['Node.js', 'SQL'], locations: ['Colombo'],
  work_modes: ['hybrid'], job_types: ['internship'], notify_in_app: true, notify_email: true,
  digest_frequency: 'daily', match_threshold: 70,
};

beforeAll(async () => { await query('delete from users where email like $1', ['t%@example.com']); });
afterAll(async () => { await query('delete from users where email = $1', [email]); await pool.end(); });

describe('auth', () => {
  const agent = request.agent(app);

  it('rejects weak passwords and bad emails', async () => {
    expect((await agent.post('/api/v1/auth/register').send({ email, password: 'short' })).status).toBe(400);
    expect((await agent.post('/api/v1/auth/register').send({ email: 'nope', password: 'longenough1' })).status).toBe(400);
  });

  it('registers, sets httpOnly cookie, and blocks duplicates', async () => {
    const r = await agent.post('/api/v1/auth/register').send({ email: email.toUpperCase(), password: 'longenough1' });
    expect(r.status).toBe(201);
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/i);
    expect(r.body.email).toBe(email);
    expect((await request(app).post('/api/v1/auth/register').send({ email, password: 'longenough1' })).status).toBe(409);
  });

  it('returns the session user, not onboarded yet', async () => {
    const r = await agent.get('/api/v1/auth/me');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ email, onboarded: false });
  });

  it('fails login with wrong password without revealing which part', async () => {
    const r = await request(app).post('/api/v1/auth/login').send({ email, password: 'wrongpassword' });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('Invalid email or password');
  });

  it('requires auth for protected routes', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/profile')).status).toBe(401);
  });

  it('rejects state-changing requests from another origin', async () => {
    const r = await agent.put('/api/v1/profile').set('Origin', 'http://evil.example').send(goodProfile);
    expect(r.status).toBe(403);
  });

  it('validates and saves the profile, normalising lists', async () => {
    expect((await agent.put('/api/v1/profile').send({ ...goodProfile, roles: [] })).status).toBe(400);
    expect((await agent.put('/api/v1/profile').send({ ...goodProfile, match_threshold: 150 })).status).toBe(400);
    const r = await agent.put('/api/v1/profile').send(goodProfile);
    expect(r.status).toBe(200);
    expect(r.body.roles).toEqual(['backend developer']);
    expect(r.body.skills).toEqual(['node.js', 'sql']);
    expect((await agent.get('/api/v1/auth/me')).body.onboarded).toBe(true);
    expect((await agent.get('/api/v1/profile')).body.match_threshold).toBe(70);
  });

  it('no longer has an experience level: it is not returned, and an old client sending it is not an error', async () => {
    const r = await agent.put('/api/v1/profile').send({ ...goodProfile, experience_level: 'graduate' });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty('experience_level');
    expect(await agent.get('/api/v1/profile').then((x) => x.body)).not.toHaveProperty('experience_level');
  });

  it('logs out and logs back in', async () => {
    expect((await agent.post('/api/v1/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agent.post('/api/v1/auth/login').send({ email, password: 'longenough1' })).status).toBe(200);
  });
});
