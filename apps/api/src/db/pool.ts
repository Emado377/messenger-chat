import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { config } from '../config.js';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 12,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 30_000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.error('Idle Neon pool error:', err.message);
});

function isTransientConnectionError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.message.includes('Connection terminated') ||
    err.message.includes('ECONNRESET')
  );
}

export async function queryPool<T = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T & QueryResultRow>> {
  try {
    return await pool.query<T & QueryResultRow>(text, params);
  } catch (err) {
    if (isTransientConnectionError(err)) {
      return await pool.query<T & QueryResultRow>(text, params);
    }
    throw err;
  }
}
