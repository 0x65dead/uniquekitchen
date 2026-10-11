/**
 * Brief §8: "server-only keys must never appear in client bundles — verify with
 * a bundle scan in CI."
 *
 * This script reads the environment itself and compares secret VALUES against
 * the built client chunks. It prints only a variable NAME and a verdict, never
 * a value, a fragment of one, or its length — so it can run in CI logs, and so
 * an agent running it never sees a credential.
 *
 * Usage: node --env-file=.env.local scripts/scan-bundles-for-secrets.mjs [distDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? '.next';
const CLIENT_DIR = join(dist, 'static');

/** Server-only. None of these may ever appear in a client bundle. */
const SERVER_ONLY = [
  'DATABASE_URL', 'SESSION_SECRET', 'RECEIPT_TOKEN_SECRET', 'MEDIA_SIGNING_SECRET',
  'PINATA_JWT', 'SMTP_PASSWORD', 'SMTP_USER',
  'DLOCAL_X_LOGIN', 'DLOCAL_TRANS_KEY', 'DLOCAL_SECRET_KEY',
  // dLocal Go. The secret key signs inbound notifications as well as
  // authenticating outbound calls, so a copy in a client chunk would let
  // anyone mark any order paid.
  'DLOCAL_GO_API_KEY', 'DLOCAL_GO_SECRET_KEY',
];
/** The only two the browser is allowed to see. */
const PUBLIC_OK = ['NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_MEDIA_GATEWAY'];

function walk(dir) {
  let out = [];
  try {
    for (const e of readdirSync(dir)) {
      const f = join(dir, e);
      out = out.concat(statSync(f).isDirectory() ? walk(f) : [f]);
    }
  } catch { return []; }
  return out;
}

const files = walk(CLIENT_DIR).filter((f) => /\.(js|mjs|css|map)$/.test(f));
if (!files.length) {
  console.error(`No client assets under ${CLIENT_DIR}. Build first, or pass the right distDir.`);
  process.exit(2);
}
const blobs = files.map((f) => ({ f, text: readFileSync(f, 'utf8') }));
console.log(`Scanning ${files.length} client assets under ${CLIENT_DIR}\n`);

let failures = 0;
let unset = 0;

for (const name of SERVER_ONLY) {
  const value = process.env[name];
  if (!value || value.length < 8) {
    // Not configured, or too short to be a credential. Nothing to leak.
    console.log(`  ${'not set'.padEnd(9)} ${name}`);
    unset += 1;
    continue;
  }
  const hits = blobs.filter((b) => b.text.includes(value)).map((b) => b.f);
  if (hits.length) {
    // Report the FILE, never the value.
    console.log(`  ${'LEAKED'.padEnd(9)} ${name}  -> ${hits.join(', ')}`);
    failures += 1;
  } else {
    console.log(`  ${'clean'.padEnd(9)} ${name}`);
  }
}

// A server-only name appearing literally suggests client code reaching for it.
console.log('');
for (const name of SERVER_ONLY) {
  const hits = blobs.filter((b) => b.text.includes(name)).map((b) => b.f);
  if (hits.length) {
    console.log(`  NAME PRESENT  ${name} -> ${hits.length} file(s)`);
    failures += 1;
  }
}

console.log('');
for (const name of PUBLIC_OK) {
  const present = blobs.some((b) => b.text.includes(name));
  console.log(`  ${(present ? 'inlined' : 'absent').padEnd(9)} ${name}  (allowed)`);
}

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} problem(s); ${unset} server-only var(s) not configured.`);
process.exit(failures === 0 ? 0 : 1);
