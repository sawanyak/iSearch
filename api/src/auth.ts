import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { config } from './config.js';

export const COOKIE = 'isearch_token';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const hashPassword = (pw: string) => argon2.hash(pw);
export const verifyPassword = (hash: string, pw: string) => argon2.verify(hash, pw);

export function setSession(res: Response, userId: number) {
  const token = jwt.sign({ sub: String(userId) }, config.JWT_SECRET, { expiresIn: '7d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
    path: '/',
  });
}

export const clearSession = (res: Response) => res.clearCookie(COOKIE, { path: '/' });

/** The person a token belongs to and when it was issued (seconds), or null if it is missing, forged or expired. */
export function readSession(token: string | undefined): { id: number; iat: number } | null {
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as { sub: string; iat: number };
    return { id: Number(p.sub), iat: p.iat };
  } catch {
    return null;
  }
}
