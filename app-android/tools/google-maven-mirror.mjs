/**
 * A read-through mirror of Google's Maven repository, for build environments
 * where HTTP/1.1 to dl.google.com is blocked.
 *
 * Gradle resolves dependencies over HTTP/1.1. Some networks — this build
 * environment among them — allow HTTP/2 to dl.google.com and silently drop
 * HTTP/1.1, which Gradle reports as "could not resolve plugin artifact"
 * rather than as a network fault. curl negotiates HTTP/2, so this server
 * fetches through curl and answers Gradle over plain HTTP on localhost.
 *
 * It is development infrastructure, not part of the app. `settings.gradle.kts`
 * only consults it when -PukGoogleMirror=<url> is passed, so an ordinary
 * clone builds against google() with no knowledge of this file.
 *
 *   node tools/google-maven-mirror.mjs [port]
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, stat, rename } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { homedir, tmpdir } from 'node:os';

const PORT = Number(process.argv[2] ?? 8099);
const UPSTREAM = 'https://dl.google.com/dl/android/maven2';
const CACHE = join(homedir(), '.cache', 'uk-google-maven');

/** Reject anything that could climb out of the cache directory. */
function safePath(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0]));
  if (clean.includes('..') || !clean.startsWith('/')) return null;
  return clean;
}

function fetchViaCurl(url, destination) {
  return new Promise((resolve) => {
    const child = spawn('curl', [
      '--http2', '--silent', '--show-error', '--location',
      '--max-time', '180', '--retry', '2', '--retry-delay', '1',
      '--write-out', '%{http_code}', '--output', destination, url,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let code = '';
    child.stdout.on('data', (chunk) => { code += chunk; });
    child.on('error', () => resolve(0));
    child.on('close', () => resolve(Number(code.trim()) || 0));
  });
}

const inFlight = new Map();

async function ensureCached(path) {
  const cached = join(CACHE, path);
  try {
    const info = await stat(cached);
    if (info.isFile() && info.size > 0) return cached;
  } catch { /* not cached yet */ }

  if (inFlight.has(path)) return inFlight.get(path);

  const work = (async () => {
    await mkdir(dirname(cached), { recursive: true });
    const temporary = join(tmpdir(), `ukgm-${process.pid}-${Math.random().toString(36).slice(2)}`);
    const status = await fetchViaCurl(UPSTREAM + path, temporary);
    if (status !== 200) return null;
    await rename(temporary, cached);
    return cached;
  })().finally(() => inFlight.delete(path));

  inFlight.set(path, work);
  return work;
}

http.createServer(async (request, response) => {
  const path = safePath(request.url);
  if (!path) { response.writeHead(400).end(); return; }

  const file = await ensureCached(path);
  if (!file) {
    // A real 404 matters: Gradle probes for .module and .pom variants and
    // treats anything else as a repository fault.
    response.writeHead(404, { 'content-type': 'text/plain' }).end('not found\n');
    return;
  }

  const info = await stat(file);
  response.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': String(info.size),
  });
  if (request.method === 'HEAD') { response.end(); return; }
  createReadStream(file).pipe(response);
}).listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`google-maven-mirror listening on http://127.0.0.1:${PORT}\n`);
});
