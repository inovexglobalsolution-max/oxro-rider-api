import pg from 'pg';
import { env } from './config/env.js';

const pool = env.databaseUrl
  ? new pg.Pool({ connectionString: env.databaseUrl })
  : null;

const memory = new Map();

export async function initStore() {
  if (!pool) {
    console.log('[store] DATABASE_URL is empty - using in-memory rider state.');
    return;
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rider_state (
      rider_id text PRIMARY KEY,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  console.log('[store] rider_state ready in Postgres.');
}

export async function getState(riderId) {
  if (pool) {
    const result = await pool.query(
      'SELECT data FROM rider_state WHERE rider_id = $1',
      [riderId],
    );
    return result.rows[0]?.data ?? null;
  }
  const saved = memory.get(riderId);
  return saved ? structuredClone(saved) : null;
}

export async function putState(riderId, data) {
  if (pool) {
    await pool.query(
      `INSERT INTO rider_state (rider_id, data, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (rider_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [riderId, JSON.stringify(data)],
    );
    return;
  }
  memory.set(riderId, structuredClone(data));
}

export function getPool() {
  return pool;
}

export async function closeStore() {
  if (pool) await pool.end();
}
