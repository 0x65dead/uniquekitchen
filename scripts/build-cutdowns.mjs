/*
 * Cuts the 30s / 15s / 6s versions out of the finished master with ffmpeg,
 * rather than rendering them again. Two reasons: a cutdown can then never
 * disagree with the master, and this box renders 3000 frames once instead of
 * five times while it is also serving production.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const film = JSON.parse(readFileSync(resolve(here, '../film.json'), 'utf8'));
const master = resolve(here, '../out/intro-master-16x9-1080p60.mp4');
if (!existsSync(master)) throw new Error(`Render the master first: ${master} is missing`);

const probe = (file) =>
  Number(
    execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=nw=1:nk=1', file,
    ]).toString().trim(),
  );

for (const [name, cut] of Object.entries(film.cutdowns)) {
  const out = resolve(here, `../out/intro-${name}-16x9.mp4`);
  const [a, b] = cut.segments;
  const xf = cut.crossfade;
  const firstLength = a[1] - a[0];
  const filter = [
    `[0:v]trim=start=${a[0]}:end=${a[1]},setpts=PTS-STARTPTS[v0]`,
    `[0:v]trim=start=${b[0]}:end=${b[1]},setpts=PTS-STARTPTS[v1]`,
    `[v0][v1]xfade=transition=fade:duration=${xf}:offset=${firstLength - xf}[v]`,
  ].join(';');

  execFileSync(
    'nice',
    ['-n', '10', 'ffmpeg', '-y', '-i', master, '-filter_complex', filter,
     '-map', '[v]', '-c:v', 'libx264', '-crf', '18', '-preset', 'slow',
     '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
    {stdio: ['ignore', 'ignore', 'pipe']},
  );

  const actual = probe(out);
  const drift = Math.abs(actual - cut.seconds);
  console.log(`${name}: ${actual.toFixed(2)}s (target ${cut.seconds}s, drift ${drift.toFixed(2)}s)`);
  if (drift > 0.12) throw new Error(`${name} is ${drift.toFixed(2)}s off target — fix the segments in film.json`);
}
