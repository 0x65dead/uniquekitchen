/**
 * Design-token integrity.
 *
 * An undefined CSS custom property is the worst kind of bug: `color:
 * var(--uk-typo)` compiles, ships, and renders as inherited text. No build
 * error, no console warning, no test failure — just a component that looks
 * subtly wrong on production. This suite has already caught `--uk-muted-ink`
 * (for `--uk-ink-muted`), `--uk-forest-500` and `--uk-transition-fast`.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const TOKENS = join(SRC, 'styles', 'tokens.css');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const stylesheets = walk(SRC).filter((file) => file.endsWith('.css'));

/** Every `--uk-*` declared at the top level of a `:root`-ish block. */
function declaredTokens(): Set<string> {
  const css = readFileSync(TOKENS, 'utf8');
  const names = new Set<string>();
  for (const match of css.matchAll(/^\s*(--uk-[a-z0-9-]+)\s*:/gm)) {
    const name = match[1];
    if (name) names.add(name);
  }
  return names;
}

/** Every `var(--uk-*)` reference, with the file it came from. */
function referencedTokens(): { file: string; token: string }[] {
  return stylesheets.flatMap((file) => {
    const css = readFileSync(file, 'utf8');
    return [...css.matchAll(/var\(\s*(--uk-[a-z0-9-]+)/g)].map((match) => ({
      file: file.slice(SRC.length + 1),
      token: match[1] ?? '',
    }));
  });
}

describe('design tokens', () => {
  const declared = declaredTokens();

  it('declares a non-trivial palette', () => {
    expect(declared.size).toBeGreaterThan(50);
  });

  it('finds stylesheets to check', () => {
    expect(stylesheets.length).toBeGreaterThan(5);
  });

  it('has no reference to an undeclared token', () => {
    const missing = referencedTokens().filter((use) => !declared.has(use.token));
    expect(missing).toEqual([]);
  });

  it('keeps the cross-theme foregrounds out of the theme overrides', () => {
    // The point of --uk-on-dark and friends is that they do NOT flip. If a
    // future theme block redefines one, every forest surface silently loses
    // contrast again, which is the bug these tokens were introduced to fix.
    const css = readFileSync(TOKENS, 'utf8');
    const overrideBlocks = css.split(/@media \(prefers-color-scheme: dark\)|\[data-theme=/).slice(1);
    for (const block of overrideBlocks) {
      expect(block).not.toMatch(/^\s*--uk-on-dark[a-z-]*\s*:/m);
      expect(block).not.toMatch(/^\s*--uk-on-brass\s*:/m);
      expect(block).not.toMatch(/^\s*--uk-clay-solid\s*:/m);
    }
  });

  it('uses no raw hex colour outside the token file', () => {
    // Translucent overlays (rgb(... / 0.4)) are allowed: they tint whatever is
    // behind them and so stay correct in both themes. An opaque hex does not.
    const offenders = stylesheets
      .filter((file) => file !== TOKENS)
      .flatMap((file) => {
        const css = readFileSync(file, 'utf8');
        return [...css.matchAll(/^(?!\s*\*).*?(#[0-9a-fA-F]{3,8})\b/gm)].map((match) => ({
          file: file.slice(SRC.length + 1),
          colour: match[1],
        }));
      });
    expect(offenders).toEqual([]);
  });
});
