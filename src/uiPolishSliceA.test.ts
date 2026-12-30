// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports (even ?raw) to ''.
const css = readFileSync(resolve('src/index.css'), 'utf8');
const indexHtml = readFileSync(resolve('index.html'), 'utf8');

/** Slice A UI polish guards (#157, #174, #188, #190, #195, #197, #249). */
describe('slice A UI polish', () => {
  it('#190 stops iOS landscape text inflation without touching zoom', () => {
    expect(css).toContain('-webkit-text-size-adjust: 100%;');
    expect(css).toContain('text-size-adjust: 100%;');
    // Pinch zoom / 200% browser zoom must keep working.
    expect(indexHtml).not.toMatch(/user-scalable\s*=\s*no/);
    expect(indexHtml).not.toMatch(/maximum-scale/);
  });

  it('#190 themed selection sets readable text colour too', () => {
    expect(css).toMatch(
      /::selection \{[^}]*background-color: color-mix\(in srgb, var\(--color-glow-400\) 45%, transparent\);[^}]*color: var\(--color-mist-50\);/,
    );
    // One canonical rule + the forced-colors Highlight override,
    // and the canonical rule must come first so forced-colors wins.
    const selections = [...css.matchAll(/::selection \{/g)];
    expect(selections).toHaveLength(2);
    expect(css.indexOf('color: var(--color-mist-50);')).toBeLessThan(
      css.indexOf('background: Highlight;'),
    );
  });

  it('#157 zoom reflow guards: media, wrapping, shrinkable children', () => {
    expect(css).toMatch(/img,\s*video,\s*canvas,\s*svg \{\s*max-width: 100%;/);
    expect(css).toContain('overflow-wrap: break-word;');
    expect(css).toMatch(/main :where\(\.grid, \.flex\) > \* \{\s*min-width: 0;/);
  });

  it('#195 ambient breathing is slow, subtle and stoppable', () => {
    expect(css).toContain('@keyframes ambient-breathe');
    expect(css).toMatch(/40% \{\s*transform: scale\(1\.03\);/);
    expect(css).toContain('animation: ambient-breathe 10s ease-in-out infinite;');
    expect(css).toContain(
      "html[data-ambient-breathing='off'] .ambient-breathing",
    );
    expect(css).toContain("html[data-page-hidden='true'] .ambient-breathing");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.ambient-breathing \{\s*animation: none;/,
    );
    // Transform/opacity only: no hue shifting in the keyframes.
    const keyframes = css.match(/@keyframes ambient-breathe \{([\s\S]*?)\n\}/);
    expect(keyframes).not.toBeNull();
    expect(keyframes![1]).not.toMatch(/filter|hue|background|color/);
  });

  it('#188 print stylesheet hides nav/floating UI, keeps report rules', () => {
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toContain('.mobile-tabbar');
    // #188: sticky AppHeader/AppFooter chrome must not print.
    expect(print).toMatch(/header,\s*footer,/);
    expect(print).toContain('.ambient');
    expect(print).toContain('display: none !important;');
    expect(print).toContain('background: #fff !important;');
    expect(print).toContain('break-inside: avoid;');
    expect(print).toContain("a[href^='http']::after");
    // Report view keeps its own print styling.
    expect(print).toContain('body:not(:has(.report)) main');
  });

  it('#174 breathing presets include coherent and triangle timings', () => {
    // Presets moved to lib/breathingPatterns.ts in #310.
    const panic = readFileSync(resolve('src/lib/breathingPatterns.ts'), 'utf8');
    expect(panic).toMatch(/id: 'coherent',[\s\S]*?in: 5\.5,[\s\S]*?out: 5\.5,/);
    expect(panic).toMatch(
      /id: 'triangle',[\s\S]*?in: 4,\s*hold: 4,\s*out: 4,/,
    );
    const i18n = readFileSync(resolve('src/i18n/LanguageContext.tsx'), 'utf8');
    expect(i18n).toContain("'panic.patternCoherent': 'Coherent 5.5–5.5'");
    expect(i18n).toContain("'panic.patternTriangle': 'ত্রিভুজ 4–4–4'");
  });

  it('#197 no ungated navigator.vibrate outside comfortPrefs', () => {
    for (const file of [
      'src/components/OneMinuteReset.tsx',
      'src/components/OneHandPanic.tsx',
    ]) {
      const src = readFileSync(resolve(file), 'utf8');
      expect(src).not.toContain('navigator.vibrate');
      expect(src).toContain('gentleHaptic(');
    }
  });

  it('#249 Drama choices carry an explicit focus-visible ring', () => {
    const drama = readFileSync(
      resolve('src/components/DramaTriangleGame.tsx'),
      'utf8',
    );
    expect(drama).toContain('focus-visible:outline-glow-400');
    // Global ring still exists for every other control.
    expect(css).toMatch(/:focus-visible \{\s*outline: 2px solid/);
  });
});
