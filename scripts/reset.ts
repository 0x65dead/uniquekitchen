/**
 * Database reset — development only.
 *
 *   npm run db:reset
 *
 * Drops the public schema and recreates it empty. Run db:migrate and db:seed
 * afterwards to get back to a working catalogue.
 *
 * This destroys every order, payment and customer record in the target
 * database, so it refuses to run unless you say which database you mean:
 *
 *   npm run db:reset -- --yes
 *
 * It also refuses outright when NODE_ENV is production, and when the
 * connection string points anywhere other than localhost. Neither check is a
 * substitute for care, but together they make the expensive mistake hard to
 * make by accident.
 */

import { Client } from 'pg';

function hostOf(connectionString: string): string {
  try {
    return new URL(connectionString).hostname;
  } catch {
    return '';
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '']);

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }

  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to reset: NODE_ENV is production.');
    process.exit(1);
  }

  const host = hostOf(connectionString);
  if (!LOCAL_HOSTS.has(host)) {
    console.error(
      `Refusing to reset: DATABASE_URL points at "${host}", which is not local.\n` +
        'Drop a remote database by hand, deliberately, with your own eyes on it.',
    );
    process.exit(1);
  }

  if (!process.argv.includes('--yes')) {
    console.error(
      'This drops every table in the public schema, including orders and payments.\n' +
        'Re-run with --yes if that is what you want:\n\n' +
        '  npm run db:reset -- --yes\n',
    );
    process.exit(1);
  }

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
    console.log(`Reset ${new URL(connectionString).pathname.slice(1)}. Run db:migrate next.`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
