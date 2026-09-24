/**
 * Migration runner.
 *
 * Applies db/migrations/*.sql in filename order, each in its own transaction,
 * recording what has run in schema_migrations. Re-running is a no-op.
 *
 *   npm run db:migrate
 *
 * Deliberately simple: plain SQL files, applied in order, never rewritten.
 * There is no "down" migration — rolling back a production schema by script is
 * how data gets lost. Corrections go forward as a new migration.
 */

import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(here, '..', 'db', 'migrations');

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env.local first.');
    process.exit(1);
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(MIGRATIONS_DIR))
      .filter((name) => name.endsWith('.sql'))
      .sort();

    const { rows: applied } = await client.query<{ filename: string; checksum: string }>(
      'SELECT filename, checksum FROM schema_migrations',
    );
    const appliedBy = new Map(applied.map((row) => [row.filename, row.checksum]));

    let ran = 0;
    for (const filename of files) {
      const sql = await readFile(path.join(MIGRATIONS_DIR, filename), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex').slice(0, 16);

      const previous = appliedBy.get(filename);
      if (previous) {
        // An already-applied migration that has been edited means the database
        // and the repository disagree about the schema. Refuse rather than
        // silently diverge.
        if (previous !== checksum) {
          throw new Error(
            `${filename} has changed since it was applied (${previous} -> ${checksum}). ` +
              'Add a new migration instead of editing an applied one.',
          );
        }
        continue;
      }

      process.stdout.write(`  applying ${filename} ... `);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [filename, checksum],
        );
        await client.query('COMMIT');
        console.log('ok');
        ran += 1;
      } catch (error) {
        await client.query('ROLLBACK');
        console.log('failed');
        throw error;
      }
    }

    console.log(
      ran === 0
        ? `Schema is up to date (${files.length} migration${files.length === 1 ? '' : 's'}).`
        : `Applied ${ran} migration${ran === 1 ? '' : 's'}.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('\nMigration failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
