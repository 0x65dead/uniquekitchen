/*
 * Emits the campaign's SRT and VTT from campaign.json, so the subtitle timings
 * are the same numbers the picture uses. Also writes the voice-over script with
 * scene timestamps.
 */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const c = JSON.parse(readFileSync(resolve(here, '../campaign.json'), 'utf8'));

const stamp = (s, sep) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))}${sep}${p(ms % 1000, 3)}`;
};
const wrap = (t, max = 38) => {
  const out = []; let line = '';
  for (const w of t.split(' ')) {
    if ((line + ' ' + w).trim().length > max) { out.push(line.trim()); line = w; } else line = `${line} ${w}`;
  }
  if (line.trim()) out.push(line.trim());
  return out.slice(0, 2).join('\n');
};

const cues = c.captions;
writeFileSync(resolve(here, '../out/campaign/campaign.srt'),
  cues.map((q, i) => `${i + 1}\n${stamp(q.from, ',')} --> ${stamp(q.to, ',')}\n${wrap(q.text)}\n`).join('\n'), 'utf8');
writeFileSync(resolve(here, '../out/campaign/campaign.vtt'),
  `WEBVTT\n\n${cues.map((q, i) => `${i + 1}\n${stamp(q.from, '.')} --> ${stamp(q.to, '.')}\n${wrap(q.text)}\n`).join('\n')}`, 'utf8');

// The voice-over script, grouped by scene, with timestamps.
const lines = [];
lines.push('# A Home That Feels Like You — voice-over script\n');
lines.push('All six lines are quoted verbatim from the campaign brief.\n');
lines.push('**No audio has been generated.** There is no licensed voice and no API key in');
lines.push('this project, so the script below is on screen as burned-in captions instead,');
lines.push('and the film is designed to play silently. See CAMPAIGN.md.\n');
for (const s of c.scenes) {
  const mine = cues.filter((q) => q.from >= s.from && q.from < s.to);
  lines.push(`\n## ${s.from}–${s.to}s — ${s.label}\n`);
  for (const q of mine) lines.push(`- \`${stamp(q.from, ',')}\` ${q.text}`);
}
writeFileSync(resolve(here, '../out/campaign/VOICEOVER.md'), lines.join('\n') + '\n', 'utf8');

console.log(`  ${cues.length} cues -> out/campaign/campaign.srt, .vtt, VOICEOVER.md`);
