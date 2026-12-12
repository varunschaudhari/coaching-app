import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { sql } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { loadDotEnv } from './env';

// Runs pending SQL migrations from the drizzle/ folder.
// Locally: `pnpm db:migrate`. On cPanel: `node dist/migrate.cjs` in the app root.
async function main() {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const candidates = [
    resolve(process.cwd(), 'drizzle'),
    resolve(__dirname, '../drizzle'),
    resolve(__dirname, '../../drizzle'),
  ];
  const migrationsFolder = candidates.find((dir) => existsSync(resolve(dir, 'meta/_journal.json')));
  if (!migrationsFolder)
    throw new Error(`No drizzle/ migrations folder found (looked in ${candidates.join(', ')})`);

  const { db, pool } = createDb(url);
  try {
    await ensureUtf8mb4(db);
    await migrate(db, { migrationsFolder });
    console.log(`Migrations applied from ${migrationsFolder}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

/**
 * cPanel databases are often created as latin1. Switching the database default first means
 * every new table is utf8mb4, so names in Marathi or Hindi are stored correctly.
 */
async function ensureUtf8mb4(db: Database) {
  try {
    await db.execute(sql`ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } catch (error) {
    console.warn('Could not set the database character set to utf8mb4:', error);
  }
}
