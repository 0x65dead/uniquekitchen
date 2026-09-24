/**
 * Make the application's own import style resolvable by plain Node.
 *
 * `next build` runs the app through a bundler that reads `tsconfig.json`, so
 * `src/` is written the way TypeScript encourages: `@/lib/config` for the path
 * alias, `./config` with no extension for a sibling. Node's ESM resolver does
 * neither — it has never read tsconfig, and it requires a real file extension.
 * A script that imports anything from `src/` therefore dies on the first
 * transitive import, which is every import worth having.
 *
 * Rewriting the application to suit the scripts would be the tail wagging the
 * dog. Two hooks are the smaller price:
 *
 *   1. `@/x` -> `<root>/src/x`, trying the extensions TypeScript would have.
 *   2. any specifier Node cannot resolve, retried with those same extensions,
 *      which covers the extensionless relative imports.
 *
 * Only ever used by `scripts/`. Nothing here ships to the browser or to the
 * production server, both of which resolve these imports at build time.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** What TypeScript would have appended, in the order it would have tried. */
const EXTENSIONS = ['.ts', '.tsx', '.js', '/index.ts', '/index.tsx'];

function resolveFile(base) {
  // A bare hit must be a file: `src/lib/config` could name a directory, and
  // handing a directory URL to the loader fails with a confusing ENOENT.
  if (existsSync(base) && statSync(base).isFile()) return base;
  return EXTENSIONS.map((extension) => `${base}${extension}`).find((candidate) =>
    existsSync(candidate),
  );
}

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) {
    const found = resolveFile(path.join(SRC, specifier.slice(2)));
    // Fall through rather than invent a path, so an alias that genuinely does
    // not exist fails with Node naming the specifier instead of a guess.
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    return next(specifier, context);
  }

  try {
    return await next(specifier, context);
  } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    const parent = context.parentURL;
    if (!parent) throw error;
    const found = resolveFile(path.resolve(path.dirname(fileURLToPath(parent)), specifier));
    if (!found) throw error;
    return { url: pathToFileURL(found).href, shortCircuit: true };
  }
}
