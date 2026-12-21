import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('iSearch <no-reply@isearch.local>'),
  // How many reverse proxies sit in front of the API (0 = none, the API sees clients directly). Needed so rate limits
  // count real client addresses. Set it too high and clients can fake their address, too low and everyone shares one limit.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).default(600),
  CRAWLER_USER_AGENT: z.string().default('iSearchBot/0.1'),
});

const parsed = schema.parse(process.env);

// Refuse to start in production with settings that are only fine on a laptop.
if (parsed.NODE_ENV === 'production') {
  const problems: string[] = [];
  if (/change-me|secret|password/i.test(parsed.JWT_SECRET) || parsed.JWT_SECRET.length < 32) problems.push('JWT_SECRET must be a random string of at least 32 characters');
  if (!parsed.WEB_ORIGIN.startsWith('https://')) problems.push('WEB_ORIGIN must be an https:// address');
  if (['log', 'localhost'].includes(parsed.SMTP_HOST)) problems.push('SMTP_HOST must point at a real mail server');
  if (problems.length) throw new Error(`Unsafe production config:\n - ${problems.join('\n - ')}`);
}

export const config = parsed;
