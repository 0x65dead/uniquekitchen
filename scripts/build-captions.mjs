/* Emits intro.srt and intro.vtt from film.json. */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertOnScreen} from './_copy-corpus.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const film = JSON.parse(readFileSync(resolve(here, '../film.json'), 'utf8'));

const stamp = (seconds, sep) => {
  const ms = Math.round(seconds * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  return `${h}:${m}:${s}${sep}${String(ms % 1000).padStart(3, '0')}`;
};

const wrap = (text, max = 42) => {
  const out = [];
  let line = '';
  for (const word of text.split(' ')) {
    if ((line + ' ' + word).trim().length > max) {
      out.push(line.trim());
      line = word;
    } else {
      line = `${line} ${word}`;
    }
  }
  if (line.trim()) out.push(line.trim());
  return out.slice(0, 2).join('\n');
};

const cues = film.vo.map((line, i) => {
  assertOnScreen(line.text);
  return {
    index: i + 1,
    from: line.at,
    to: line.at + line.estimatedSeconds,
    text: wrap(line.text),
  };
});

const srt = cues
  .map((c) => `${c.index}\n${stamp(c.from, ',')} --> ${stamp(c.to, ',')}\n${c.text}\n`)
  .join('\n');
const vtt = `WEBVTT\n\n${cues
  .map((c) => `${c.index}\n${stamp(c.from, '.')} --> ${stamp(c.to, '.')}\n${c.text}\n`)
  .join('\n')}`;

mkdirSync(resolve(here, '../out'), {recursive: true});
writeFileSync(resolve(here, '../out/intro.srt'), srt, 'utf8');
writeFileSync(resolve(here, '../out/intro.vtt'), vtt, 'utf8');
console.log(`wrote ${cues.length} cues -> out/intro.srt, out/intro.vtt`);
console.log('every cue verified against on-screen copy');
