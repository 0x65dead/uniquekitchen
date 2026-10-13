/*
 * Generates the three voice lines with ElevenLabs into public/audio/.
 *
 * Deliberately gated. It will not run without --confirm, it refuses to speak
 * anything that is not already on screen, and it needs a key that only ever
 * lives in .env (git-ignored). Commercial use requires a paid ElevenLabs plan;
 * output from a free account is not licensed for this.
 *
 *   node scripts/generate-voice.mjs --confirm
 */
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertOnScreen} from './_copy-corpus.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const film = JSON.parse(readFileSync(resolve(here, '../film.json'), 'utf8'));

// Minimal .env reader: no dependency, and it never prints the value.
const env = {};
try {
  for (const line of readFileSync(resolve(here, '../.env'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
} catch {
  /* no .env yet */
}
const key = process.env.ELEVENLABS_API_KEY ?? env.ELEVENLABS_API_KEY;
const voice = process.env.ELEVENLABS_VOICE_ID ?? env.ELEVENLABS_VOICE_ID;
const model = process.env.ELEVENLABS_MODEL ?? env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2';

for (const line of film.vo) assertOnScreen(line.text);

if (!process.argv.includes('--confirm')) {
  console.log('Dry run. These three lines would be generated, and nothing else:\n');
  for (const line of film.vo) console.log(`  ${line.file}\n    "${line.text}"\n`);
  console.log(`voice id: ${voice ? 'set' : 'NOT SET'}   api key: ${key ? 'set' : 'NOT SET'}   model: ${model}`);
  console.log('\nRe-run with --confirm to generate. Commercial use needs a paid plan.');
  process.exit(0);
}
if (!key || !voice) throw new Error('Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env first');

mkdirSync(resolve(here, '../public/audio'), {recursive: true});
for (const line of film.vo) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}`, {
    method: 'POST',
    headers: {'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg'},
    body: JSON.stringify({
      text: line.text,
      model_id: model,
      voice_settings: {stability: 0.5, similarity_boost: 0.75, style: 0.1, use_speaker_boost: true},
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const target = resolve(here, '../public', line.file);
  writeFileSync(target, Buffer.from(await res.arrayBuffer()));
  console.log(`wrote ${line.file}`);
}
console.log('\nNow re-measure each file and correct estimatedSeconds in film.json:');
console.log("  for f in public/audio/vo-*.mp3; do ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 \"$f\"; done");
