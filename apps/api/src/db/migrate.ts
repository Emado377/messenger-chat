import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is not set in .env');
  }
  const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  console.log('Running Messenger PostgreSQL migrations...');
  await pool.query(sql);
  console.log('Migrations complete.');
  await pool.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
