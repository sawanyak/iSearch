import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
export const query = <T extends pg.QueryResultRow = any>(text: string, params?: unknown[]) =>
  pool.query<T>(text, params);

// Idle clients can be dropped by the server (restart, failover); log instead of crashing.
pool.on('error', (err) => console.error('Postgres pool error:', err.message));
