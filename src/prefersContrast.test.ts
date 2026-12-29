// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports (even ?raw) to '' unless
// test.css is enabled, which would make this guard vacuous.
const css = readFileSync(resolve('src/index.css'), 'utf8');

/**
 * prefers-contrast: more (#488): token-only strengthening inside the
 * media query; the default appearance must not change.
 */
describe('prefers-contrast: more (#488)', () => {
  const block = css.match(
    /@media \(prefers-contrast: more\) \{([\s\S]*?)\n\}\n/,
  )?.[1];

  it('exists and strengthens secondary text + borders via tokens', () => {
    expect(block, 'prefers-contrast block missing').toBeTruthy();
    for (const token of [
      '--color-mist-300',
      '--color-mist-400',
      '--color-mist-500',
      '--color-mist-600',
    ]) {
      expect(block).toContain(`${token}: var(--color-mist-100);`);
    }
    expect(block).toContain('--color-night-700: var(--color-night-500);');
    expect(block).toContain('--color-night-600: var(--color-night-500);');
    expect(block).toContain('--input-border: var(--color-night-500);');
  });

  it('strengthens the focus ring without layout properties', () => {
    expect(block).toContain('outline: 3px solid var(--color-mist-50);');
    expect(block).not.toMatch(/border-width|padding|margin/);
  });

  it('applies to every theme (specificity matches theme blocks)', () => {
    expect(block).toContain('html[data-theme]');
    // Sits after the last per-theme block so it wins the cascade.
    expect(css.indexOf('@media (prefers-contrast: more)')).toBeGreaterThan(
      css.indexOf('html[data-theme="midnight"]'),
    );
  });
});
