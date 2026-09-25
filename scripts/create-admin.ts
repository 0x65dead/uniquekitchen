/**
 * Create or promote a staff account.
 *
 * Until this existed the launch checklist told operators to promote the first
 * account by hand in psql, which means the very first privileged account on a
 * production system was created by someone typing an UPDATE against a live
 * database. This does the same job with the application's own password rules
 * and hashing, so the account it makes is indistinguishable from one the app
 * would have made.
 *
 *     npm run create-admin -- someone@uniquekitchen.ng "Adaeze Okonkwo"
 *     npm run create-admin -- someone@uniquekitchen.ng "Chidi Obi" --staff
 *
 * ── Why the password is not an argument ────────────────────────────────────
 *
 * Anything on the command line is visible in `ps` to every user on the box and
 * lands in shell history. So the password is read from the terminal with echo
 * off, twice, and never appears in argv. For automation there is
 * `ADMIN_PASSWORD`, which is not much better but is at least scoped to the one
 * process — the script says so out loud when it uses it.
 *
 * ── On promoting an existing account ───────────────────────────────────────
 *
 * If the email already exists the script raises its role and stops. It does
 * not reset the password: silently changing someone's credentials because a
 * command was run twice is the kind of surprise that ends with a locked-out
 * administrator. `--reset-password` asks for it explicitly.
 */

import { createInterface } from 'node:readline/promises';

import { closePool, query, queryMaybe } from '../src/lib/db.ts';
import { checkPasswordStrength, hashPassword } from '../src/server/auth.ts';

type Role = 'STAFF' | 'ADMIN';

interface Args {
  email: string;
  fullName: string;
  role: Role;
  resetPassword: boolean;
}

function parseArgs(argv: string[]): Args | string {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const positional = argv.filter((a) => !a.startsWith('--'));
  const [email, fullName] = positional;

  if (email === undefined || fullName === undefined) {
    return 'Usage: npm run create-admin -- <email> "<full name>" [--staff] [--reset-password]';
  }
  // Deliberately loose. The database has the real constraint (citext UNIQUE)
  // and an address that survives a regex is not thereby a real mailbox.
  if (!email.includes('@') || email.trim() !== email) {
    return `"${email}" does not look like an email address.`;
  }
  for (const flag of flags) {
    if (flag !== '--staff' && flag !== '--admin' && flag !== '--reset-password') {
      return `Unknown option ${flag}.`;
    }
  }
  return {
    email,
    fullName,
    role: flags.has('--staff') ? 'STAFF' : 'ADMIN',
    resetPassword: flags.has('--reset-password'),
  };
}

/**
 * Read a line from the terminal without echoing it.
 *
 * `readline` has no hidden-input mode, so the terminal is put in raw mode and
 * the keystrokes are assembled here. The `finally` restores the terminal even
 * if the read throws — leaving a shell in raw mode with echo off is a nasty
 * thing to do to somebody.
 */
async function readSecret(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    throw new Error(
      'No terminal available to read a password. Set ADMIN_PASSWORD for non-interactive use.',
    );
  }

  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  try {
    let value = '';
    for await (const chunk of stdin) {
      for (const char of chunk as string) {
        // Enter, either flavour.
        if (char === '\n' || char === '\r' || char === '\u0004') {
          stdout.write('\n');
          return value;
        }
        if (char === '\u0003') {
          stdout.write('\n');
          throw new Error('Cancelled.');
        }
        // Backspace / delete.
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        // Ignore the rest of the control range; arrow keys would otherwise
        // insert escape sequences into the password.
        if (char < ' ') continue;
        value += char;
      }
    }
    return value;
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
  }
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`${question} [y/N] `);
    return answer.trim().toLowerCase() === 'y';
  } finally {
    rl.close();
  }
}

/** A password from the environment, or two matching reads from the terminal. */
async function obtainPassword(): Promise<string> {
  const fromEnv = process.env.ADMIN_PASSWORD;
  if (fromEnv !== undefined && fromEnv !== '') {
    console.log('Using ADMIN_PASSWORD from the environment.');
    const problem = checkPasswordStrength(fromEnv);
    if (problem !== null) throw new Error(`ADMIN_PASSWORD rejected: ${problem.message}`);
    return fromEnv;
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const first = await readSecret('Password (at least 10 characters): ');
    const problem = checkPasswordStrength(first);
    if (problem !== null) {
      console.error(problem.message);
      continue;
    }
    const second = await readSecret('Repeat it: ');
    if (first !== second) {
      console.error('They did not match.');
      continue;
    }
    return first;
  }
  throw new Error('Giving up after three attempts.');
}

interface ExistingUser {
  id: string;
  role: Role | 'CUSTOMER';
  is_active: boolean;
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (typeof parsed === 'string') {
    console.error(parsed);
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. See docs/ENVIRONMENT.md.');
    process.exitCode = 1;
    return;
  }

  const { email, fullName, role, resetPassword } = parsed;

  const existing = await queryMaybe<ExistingUser>(
    `SELECT id, role, is_active FROM users WHERE email = $1`,
    [email],
  );

  if (existing !== null) {
    console.log(`${email} already exists with role ${existing.role}.`);
    if (!existing.is_active) {
      console.log('The account is deactivated; this will reactivate it.');
    }
    if (existing.role === role && !resetPassword && existing.is_active) {
      console.log('Nothing to do.');
      return;
    }
    if (!(await confirm(`Set role to ${role}${resetPassword ? ' and reset the password' : ''}?`))) {
      console.log('Left unchanged.');
      return;
    }

    const hash = resetPassword ? await hashPassword(await obtainPassword()) : null;
    await query(
      `UPDATE users
          SET role = $1::user_role,
              is_active = true,
              password_hash = COALESCE($2, password_hash),
              updated_at = now()
        WHERE id = $3`,
      [role, hash, existing.id],
    );
    console.log(`${email} is now ${role}.`);
    // Any session they already hold keeps its old TTL, which was issued under
    // the old role. Said plainly rather than left to be discovered.
    console.log('Existing sessions keep the timeout they were issued with; sign out and in again.');
    return;
  }

  const password = await obtainPassword();
  const rows = await query<{ id: string }>(
    `INSERT INTO users (email, full_name, password_hash, role, email_verified_at, is_active)
     VALUES ($1, $2, $3, $4::user_role, now(), true)
     RETURNING id`,
    [email, fullName, await hashPassword(password), role],
  );

  console.log(`Created ${email} as ${role} (${rows[0]?.id ?? 'unknown id'}).`);
  // Marked verified because whoever ran this has database credentials, which
  // is a stronger claim on the address than clicking a link in an inbox — and
  // there may well be no mail relay configured yet.
  console.log('The address is marked verified: creating it required database access.');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Failed.');
  process.exitCode = 1;
} finally {
  await closePool();
}
