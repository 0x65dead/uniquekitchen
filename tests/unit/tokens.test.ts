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

/**
 * Resolve a theme's palette. The light values live in `:root`; the dark theme
 * overrides a subset of them. Anything the dark block does not restate is
 * inherited from light — the same way the cascade resolves it in a browser.
 */
function blockBody(pattern: RegExp): string {
  const css = readFileSync(TOKENS, 'utf8');
  const found = pattern.exec(css);
  if (!found?.[1]) throw new Error(`token block not found: ${pattern}`);
  return found[1];
}

function hexDeclarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of body.matchAll(/(--uk-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    out.set(match[1] ?? '', (match[2] ?? '').toLowerCase());
  }
  return out;
}

const LIGHT_BLOCK = /^:root\s*\{([^}]*)\}/m;
const DARK_MEDIA_BLOCK = /:root:not\(\[data-theme='light'\]\)\s*\{([^}]*)\}/;
const DARK_ATTR_BLOCK = /:root\[data-theme='dark'\]\s*\{([^}]*)\}/;

function palette(theme: 'light' | 'dark'): Map<string, string> {
  const light = hexDeclarations(blockBody(LIGHT_BLOCK));
  if (theme === 'light') return light;
  const merged = new Map(light);
  for (const [name, value] of hexDeclarations(blockBody(DARK_ATTR_BLOCK))) merged.set(name, value);
  return merged;
}

/** WCAG 2.1 relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Pairings that actually occur in the stylesheets, with the threshold WCAG 2.2
 * sets for each: 4.5:1 for body text (1.4.3), 3:1 for large text and for the
 * marks that carry meaning (1.4.11).
 *
 * `--uk-forest` is absent as a foreground on purpose. In the dark theme it is a
 * background only (2.75:1 on surface); `--uk-forest-ink` is the text-safe form.
 * `--uk-line` and `--uk-line-strong` are absent for the same reason: they draw
 * dividers and container edges, which 1.4.11 does not cover. The boundary of a
 * control it does cover, so those use `--uk-line-control`.
 */
const PAIRS: { fg: string; bg: string; min: number; note: string }[] = [
  { fg: '--uk-ink', bg: '--uk-surface', min: 4.5, note: 'body text' },
  { fg: '--uk-ink-muted', bg: '--uk-surface', min: 4.5, note: 'secondary text' },
  { fg: '--uk-ink-subtle', bg: '--uk-surface', min: 4.5, note: 'tertiary text, meta' },
  { fg: '--uk-primary-ink', bg: '--uk-surface', min: 4.5, note: 'primary text and active states' },
  { fg: '--uk-brass-ink', bg: '--uk-surface', min: 4.5, note: 'brass text' },
  { fg: '--uk-clay-ink', bg: '--uk-surface', min: 4.5, note: 'clay text' },
  { fg: '--uk-on-dark', bg: '--uk-on-primary', min: 4.5, note: 'text on forest' },
  { fg: '--uk-on-dark-muted', bg: '--uk-on-primary', min: 4.5, note: 'muted text on forest' },
  { fg: '--uk-on-dark-accent', bg: '--uk-on-primary', min: 4.5, note: 'accent text on forest' },
  { fg: '--uk-on-brass', bg: '--uk-brass', min: 4.5, note: 'text on brass' },
  { fg: '--uk-brass', bg: '--uk-surface', min: 3.0, note: 'decorative marks and rules' },
  { fg: '--uk-line-control', bg: '--uk-surface', min: 3.0, note: 'control boundaries' },
];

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
  // --- contrast -------------------------------------------------------------
  //
  // The integrity checks above prove a token exists. They cannot tell you it is
  // legible: `--uk-ink-subtle` sat at 3.75:1 on white and 3.95:1 on the dark
  // surface through every green test run, and the active tab in dark mode was
  // 2.75:1 — visible to no one navigating by eye.

  it.each(['light', 'dark'] as const)('meets WCAG 2.2 AA contrast in the %s theme', (theme) => {
    const values = palette(theme);
    const failures = PAIRS.flatMap(({ fg, bg, min, note }) => {
      const foreground = values.get(fg);
      const background = values.get(bg);
      if (!foreground || !background) return [`${fg} on ${bg}: token missing from the ${theme} palette`];
      const ratio = contrast(foreground, background);
      return ratio >= min
        ? []
        : [`${fg} on ${bg} (${note}): ${ratio.toFixed(2)}:1, needs ${min}:1`];
    });
    expect(failures).toEqual([]);
  });

  it('keeps the two dark blocks in agreement', () => {
    // The dark palette is declared twice — once under `prefers-color-scheme`
    // for visitors who never touch the switch, once under `[data-theme='dark']`
    // so an explicit choice wins. Editing one and forgetting the other ships a
    // theme that changes the moment the user toggles it.
    const viaMedia = hexDeclarations(blockBody(DARK_MEDIA_BLOCK));
    const viaAttr = hexDeclarations(blockBody(DARK_ATTR_BLOCK));
    const disagreements = [...viaAttr]
      .filter(([name, value]) => viaMedia.get(name) !== value)
      .map(([name, value]) => `${name}: media block ${viaMedia.get(name) ?? '(absent)'}, attribute block ${value}`);
    expect(disagreements).toEqual([]);
    expect(viaMedia.size).toBe(viaAttr.size);
  });
});
