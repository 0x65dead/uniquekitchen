/*
 * The guard that keeps the film honest: the voiceover may only say words that
 * are already on screen, and every on-screen line is traceable in copy.ts.
 * Anything else throws rather than quietly shipping new marketing claims.
 */
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export const normalise = (s) =>
  s
    .toLowerCase()
    .replace(/[‘’']/g, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();

export const copyCorpus = () => {
  const src = readFileSync(resolve(here, '../src/brand/copy.ts'), 'utf8');
  const texts = [...src.matchAll(/text:\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
  if (texts.length === 0) throw new Error('Parsed no on-screen copy from copy.ts');
  return normalise(texts.join(' '));
};

export const assertOnScreen = (line) => {
  if (!copyCorpus().includes(normalise(line))) {
    throw new Error(
      `Refusing: "${line}" is not on screen anywhere in copy.ts.\n` +
        'The voiceover may only speak words the film already shows.',
    );
  }
};
