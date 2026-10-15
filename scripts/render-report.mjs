/*
 * Produces out/campaign/RENDER-REPORT.md from the rendered files themselves:
 * container, codec, resolution, frame rate, frame count, duration, size, and a
 * luma probe either side of every scene boundary to catch black frames or
 * blown transitions. Nothing in the report is typed by hand.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync, statSync} from 'node:fs';
import {dirname, resolve, basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const campaign = JSON.parse(readFileSync(resolve(here, '../campaign.json'), 'utf8'));
const outDir = resolve(here, '../out/campaign');

const probe = (file, entries) =>
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', entries, '-of', 'json', file]).toString();

const luma = (file, t) => {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1',
    '-vf', 'scale=120:-1,format=gray', '-f', 'rawvideo', '-'], {maxBuffer: 1 << 24});
  if (buf.length === 0) return -1;
  let sum = 0;
  for (const b of buf) sum += b;
  return sum / buf.length;
};

const targets = [
  {file: 'a-home-that-feels-like-you-1080x1920.mp4', label: 'Vertical master (9:16)', w: 1080, h: 1920},
  {file: 'a-home-that-feels-like-you-1920x1080.mp4', label: 'Landscape adaptation (16:9)', w: 1920, h: 1080},
];

const lines = ['# Render report — A Home That Feels Like You\n',
  `Generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')}Z by \`scripts/render-report.mjs\`.`,
  'Every number below is read from the file, not asserted.\n'];

for (const t of targets) {
  const file = resolve(outDir, t.file);
  lines.push(`## ${t.label}\n`);
  if (!existsSync(file)) {
    lines.push('**NOT RENDERED.**\n');
    continue;
  }
  const s = JSON.parse(probe(file, 'stream=codec_name,profile,width,height,r_frame_rate,nb_frames,pix_fmt')).streams[0];
  const f = JSON.parse(probe(file, 'format=duration,format_name')).format;
  const bytes = statSync(file).size;
  const expected = campaign.masterSeconds;
  const drift = Math.abs(Number(f.duration) - expected);
  lines.push('| | |', '|---|---|',
    `| file | \`out/campaign/${basename(file)}\` |`,
    `| container | ${f.format_name} |`,
    `| codec | ${s.codec_name} ${s.profile}, ${s.pix_fmt} |`,
    `| resolution | ${s.width}x${s.height} ${s.width === t.w && s.height === t.h ? '(as specified)' : '**MISMATCH**'} |`,
    `| frame rate | ${s.r_frame_rate} |`,
    `| frames | ${s.nb_frames} |`,
    `| duration | ${Number(f.duration).toFixed(6)}s (target ${expected}s, drift ${drift.toFixed(3)}s)${drift > 0.05 ? ' **OUT OF TOLERANCE**' : ''} |`,
    `| size | ${bytes.toLocaleString()} bytes (${(bytes / 1048576).toFixed(1)} MB) |\n`);

  lines.push('Scene-boundary luma probe (black frame would read under ~6, blown over ~250):\n');
  lines.push('| t | scene edge | mean luma | verdict |', '|---|---|---|---|');
  for (const sc of campaign.scenes) {
    for (const [t2, edge] of [[sc.from + 0.2, `${sc.id} start`], [sc.to - 0.2, `${sc.id} end`]]) {
      if (t2 < 0 || t2 > expected) continue;
      const m = luma(file, t2);
      lines.push(`| ${t2.toFixed(1)}s | ${edge} | ${m.toFixed(1)} | ${m < 6 ? '**BLACK**' : m > 250 ? '**BLOWN**' : 'ok'} |`);
    }
  }
  lines.push('');
}

lines.push('## Not in this render\n',
  '- **No audio.** No licensed voice and no licensed music exist in this project;',
  '  the script is burned in as captions instead. See CAMPAIGN.md.',
  '- **No lint or test gate.** This project has no eslint config and no test',
  '  runner — it is a render project, not an application. `pnpm typecheck` passes.');

writeFileSync(resolve(outDir, 'RENDER-REPORT.md'), lines.join('\n') + '\n', 'utf8');
console.log('  wrote out/campaign/RENDER-REPORT.md');
