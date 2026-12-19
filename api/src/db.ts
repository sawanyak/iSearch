import pg from 'pg';
import { config } from './config.js';

// bigint ids and counts arrive as strings by default; ours stay far below 2^53, so parse to numbers.
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
export const query = <T extends pg.QueryResultRow = any>(text: string, params?: unknown[]) =>
  pool.query<T>(text, params);

// Idle clients can be dropped by the server (restart, failover); log instead of crashing.
pool.on('error', (err) => console.error('Postgres pool error:', err.message));
