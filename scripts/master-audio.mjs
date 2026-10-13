/*
 * Two-pass EBU R128 normalisation to the target in film.json (-14 LUFS,
 * -1.5 dBTP). One pass cannot hit a LUFS target: the first measures, the second
 * corrects. Run it on a render made with --props='{"audio":true}'.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const film = JSON.parse(readFileSync(resolve(here, '../film.json'), 'utf8'));
const input = process.argv[2] ?? resolve(here, '../out/intro-master-16x9-1080p60.mp4');
const output = process.argv[3] ?? input.replace(/\.mp4$/, '-mastered.mp4');
if (!existsSync(input)) throw new Error(`No such file: ${input}`);

const {targetLufs, truePeakDb} = film.audio;
const base = `I=${targetLufs}:TP=${truePeakDb}:LRA=11`;

const run = (args) => {
  try {
    return execFileSync('ffmpeg', args, {stdio: ['ignore', 'pipe', 'pipe']}).toString();
  } catch (err) {
    return `${err.stdout ?? ''}${err.stderr ?? ''}`;
  }
};

console.log('pass 1: measuring…');
const measured = run(['-hide_banner', '-i', input, '-af', `loudnorm=${base}:print_format=json`, '-f', 'null', '-']);
const json = measured.slice(measured.lastIndexOf('{'), measured.lastIndexOf('}') + 1);
const m = JSON.parse(json);
console.log(`  measured ${m.input_i} LUFS, true peak ${m.input_tp} dBTP`);

console.log(`pass 2: correcting to ${targetLufs} LUFS…`);
execFileSync(
  'nice',
  ['-n', '10', 'ffmpeg', '-y', '-hide_banner', '-i', input, '-af',
   `loudnorm=${base}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`,
   '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output],
  {stdio: ['ignore', 'ignore', 'pipe']},
);
console.log(`wrote ${output}`);
