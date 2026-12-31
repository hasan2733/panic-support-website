// @ts-expect-error node builtins have no types in this project
import { readFileSync, readdirSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports (even ?raw) to '' unless
// test.css is enabled, which would make this guard vacuous.
const css = readFileSync(resolve('src/index.css'), 'utf8');

/**
 * Contrast guard (#156): every theme (8) x accent (3) combination must
 * keep WCAG AA contrast for the text/control categories the app
 * actually renders — primary/secondary text, links, placeholders,
 * buttons (+hover), badges/tinted chips, emergency tints, input
 * borders and focus outlines. Disabled controls are WCAG-exempt as
 * inactive components, but we hold a 3:1 effective floor (opacity
 * floored at 0.75 in index.css) so they stay readable mid-panic.
 * Token/class colour changes only; retuning a token below AA fails CI.
 */

const THEMES = [
  'day',
  'night',
  'read',
  'ocean',
  'harbor',
  'sage',
  'sand',
  'lavender',
  'rose',
  'midnight',
  'moss',
  'dusk',
] as const;
const ACCENTS = ['sage', 'teal', 'ocean', 'lavender', 'clay'] as const;
const SURFACES = [
  '--color-night-950',
  '--color-night-900',
  '--color-night-850',
  '--color-night-800',
  '--card-surface',
  '--surface-white',
] as const;

type Vars = Record<string, string>;

function varsOf(block: string): Vars {
  const vars: Vars = {};
  for (const match of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function blockOf(selector: RegExp): Vars {
  const match = css.match(selector);
  if (!match) throw new Error(`CSS block not found: ${selector}`);
  return varsOf(match[1]);
}

const base = blockOf(/@theme \{([^}]*)\}/);

/** Cascade: @theme -> theme -> accent -> dark-theme accent variant. */
function resolveVars(theme: string, accent: string): Vars {
  const vars: Vars = { ...base };
  Object.assign(
    vars,
    blockOf(new RegExp(`html\\[data-theme="${theme}"\\] \\{([^}]*)\\}`)),
  );
  Object.assign(
    vars,
    blockOf(new RegExp(`html\\[data-accent="${accent}"\\] \\{([^}]*)\\}`)),
  );
  if (
    theme === 'night' ||
    theme === 'midnight' ||
    theme === 'moss' ||
    theme === 'dusk'
  ) {
    Object.assign(
      vars,
      blockOf(
        new RegExp(
          `html\\[data-theme="night"\\]\\[data-accent="${accent}"\\],\\s*` +
            `html\\[data-theme="midnight"\\]\\[data-accent="${accent}"\\],\\s*` +
            `html\\[data-theme="moss"\\]\\[data-accent="${accent}"\\],\\s*` +
            `html\\[data-theme="dusk"\\]\\[data-accent="${accent}"\\] \\{([^}]*)\\}`,
        ),
      ),
    );
  }
  return vars;
}

type Rgb = [number, number, number];

function rgb(value: string): Rgb {
  const hex = value.trim().replace(/^#/, '');
  const full =
    hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`expected hex colour, got: ${value}`);
  }
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

/** Composite a colour at `alpha` over an opaque background. */
function over(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

interface Pair {
  label: string;
  fg: string;
  /** Token, or [tint token, alpha, under-surface token] for chips. */
  bg: string | [string, number, string];
  min: number;
}

const pairs: Pair[] = [];
for (const surface of SURFACES) {
  for (const fg of [
    '--color-mist-50',
    '--color-mist-100',
    '--color-mist-300',
    '--color-mist-400',
    '--color-mist-500',
    '--color-mist-600', // secondary text + placeholders
    '--color-muted-foreground',
    '--text-glow', // links / kickers (text-glow-300/400 utilities)
    '--text-softblue',
    '--text-warm',
    '--text-accent', // text-accent-500 utility
    '--text-rosesoft', // emergency/error text
    '--color-secondary-500',
    '--color-warning-400',
  ]) {
    pairs.push({ label: `text ${fg} on ${surface}`, fg, bg: surface, min: 4.5 });
  }
  pairs.push({
    label: `input border on ${surface}`,
    fg: '--input-border',
    bg: surface,
    min: 3,
  });
  pairs.push({
    label: `focus outline on ${surface}`,
    fg: '--color-glow-400',
    bg: surface,
    min: 3,
  });
}
// Buttons and their hover state (hover:bg-glow-300).
for (const bg of [
  '--color-glow-400',
  '--color-glow-300',
  '--color-primary-600',
  '--color-primary-700',
  '--color-accent-500',
]) {
  pairs.push({
    label: `button on-accent on ${bg}`,
    fg: '--color-on-accent',
    bg,
    min: 4.5,
  });
}
// Badges / tinted chips / emergency tints over the surfaces they sit on.
for (const under of ['--card-surface', '--color-night-950', '--color-night-900']) {
  for (const [fg, tint, alpha] of [
    ['--text-glow', '--color-glow-400', 0.15],
    ['--text-glow', '--color-glow-400', 0.2], // hover:bg-glow-400/20
    ['--text-glow', '--color-glow-500', 0.25],
    ['--text-rosesoft', '--color-rosesoft-300', 0.1], // error/emergency, hover
    ['--text-rosesoft', '--color-rosesoft-300', 0.15], // emergency pill
    ['--text-rosesoft', '--color-rosesoft-300', 0.2],
    ['--text-warm', '--color-warm-300', 0.2],
    ['--text-softblue', '--color-softblue-300', 0.2],
    ['--color-mist-50', '--color-warm-300', 0.2],
    ['--color-mist-50', '--color-softblue-300', 0.2],
    ['--color-mist-50', '--color-glow-500', 0.25],
  ] as const) {
    pairs.push({
      label: `badge ${fg} on ${tint}/${alpha} over ${under}`,
      fg,
      bg: [tint, alpha, under],
      min: 4.5,
    });
  }
}
pairs.push({
  label: 'badge mist-500 on night-800',
  fg: '--color-mist-500',
  bg: '--color-night-800',
  min: 4.5,
});
pairs.push({
  label: 'hover mist-100 on night-850',
  fg: '--color-mist-100',
  bg: '--color-night-850',
  min: 4.5,
});
// Text selection (#190): mist-50 on the 45% glow-400 tint, over
// every surface selected text can sit on.
for (const under of SURFACES) {
  pairs.push({
    label: `selection mist-50 on glow-400/0.45 over ${under}`,
    fg: '--color-mist-50',
    bg: ['--color-glow-400', 0.45, under],
    min: 4.5,
  });
}

describe('contrast across themes x accents (#156)', () => {
  it('keeps every category at WCAG AA in all 60 combinations', () => {
    const failures: string[] = [];
    for (const theme of THEMES) {
      for (const accent of ACCENTS) {
        const vars = resolveVars(theme, accent);
        const colour = (token: string) => rgb(vars[token]);
        for (const pair of pairs) {
          const bg =
            typeof pair.bg === 'string'
              ? colour(pair.bg)
              : over(colour(pair.bg[0]), pair.bg[1], colour(pair.bg[2]));
          const value = ratio(colour(pair.fg), bg);
          if (value < pair.min) {
            failures.push(
              `${theme}/${accent} ${pair.label}: ${value.toFixed(2)}:1 < ${pair.min}:1`,
            );
          }
        }
        // Disabled floor: 0.75 opacity (index.css) effective contrast.
        for (const under of ['--color-night-950', '--card-surface']) {
          const u = colour(under);
          const primary = ratio(
            over(colour('--color-on-accent'), 0.75, u),
            over(colour('--color-glow-400'), 0.75, u),
          );
          const secondary = ratio(
            over(colour('--color-mist-300'), 0.75, u),
            over(colour('--card-surface'), 0.75, u),
          );
          if (primary < 3) {
            failures.push(
              `${theme}/${accent} disabled primary over ${under}: ${primary.toFixed(2)}:1 < 3:1`,
            );
          }
          if (secondary < 3) {
            failures.push(
              `${theme}/${accent} disabled secondary over ${under}: ${secondary.toFixed(2)}:1 < 3:1`,
            );
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('never uses the undefined mist-200 token (#490 axe contrast)', () => {
    // --color-mist-200 is not defined in any theme, so Tailwind's
    // pale default shade leaked in and failed day-theme contrast
    // in the axe gate. Defined shades: 50/100/300/400/500/600.
    expect(css).not.toContain('--color-mist-200');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(resolve(dir), {
        withFileTypes: true,
      })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)) {
          const text = readFileSync(resolve(path), 'utf8');
          // Class usage only; the warning comment in ArticleReader
          // names the token in prose.
          if (/className=[^\n]*mist-200/.test(text)) offenders.push(path);
        }
      }
    };
    walk('src');
    expect(offenders).toEqual([]);
  });

  it('floors disabled opacity and keeps the solid 999 button AA', () => {
    expect(css).toContain('button:disabled');
    expect(css).toMatch(/button:disabled,[\s\S]*?opacity: 0\.75;/);
    // OfflineNotice one-tap Call 999: white on Tailwind red-600.
    expect(ratio(rgb('#ffffff'), rgb('#dc2626'))).toBeGreaterThanOrEqual(4.5);
  });
});
