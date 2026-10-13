/*
 * Bundles once, then renders a handful of key frames and tiles them into one
 * image. Far cheaper than `remotion still` per frame, which re-bundles each
 * time, and it is how you actually judge a film: side by side.
 */
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import {mkdirSync, rmSync} from 'node:fs';
import {resolve} from 'node:path';

const FRAMES = process.argv[3]
  ? process.argv[3].split(',').map(Number)
  : [180, 400, 780, 900, 1020, 1380, 1900, 2340, 2880];
const id = process.argv[2] ?? 'Master16x9';
const dir = resolve('out/sheet');
rmSync(dir, {recursive: true, force: true});
mkdirSync(dir, {recursive: true});

console.log('bundling…');
const serveUrl = await bundle({entryPoint: resolve('src/index.ts'), onProgress: () => {}});
const composition = await selectComposition({serveUrl, id, inputProps: {}});
console.log(`composition ${id}: ${composition.width}x${composition.height}, ${composition.durationInFrames}f @ ${composition.fps}fps`);

let i = 0;
for (const frame of FRAMES) {
  i += 1;
  const output = resolve(dir, `${String(i).padStart(2, '0')}-f${frame}.png`);
  await renderStill({
    composition,
    serveUrl,
    output,
    frame,
    inputProps: {},
    imageFormat: 'png',
    scale: 0.5,
    logLevel: 'error',
    chromiumOptions: {gl: 'swangle'},
  });
  console.log(`  frame ${frame} (${(frame / composition.fps).toFixed(1)}s) -> ${output.split('/').pop()}`);
}
console.log('done');
