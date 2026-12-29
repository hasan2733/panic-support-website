// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports, so class-only assertions
// cannot prove the press rules exist (same pattern as designTokens).
const css = readFileSync(resolve('src/index.css'), 'utf8');
const ui = readFileSync(resolve('src/components/ui.tsx'), 'utf8');
const dashboard = readFileSync(
  resolve('src/components/Dashboard.tsx'),
  'utf8',
);

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${escaped} \\{([^}]*)\\}`))?.[1] ?? '';
}

describe('press feedback (#194)', () => {
  it('defines the 160ms press token and scale/deepen active state', () => {
    expect(css).toContain('--motion-press: 160ms;');
    const base = rule('.press-feedback');
    expect(base).toContain(
      'transition: transform var(--motion-press) var(--ease-calm)',
    );
    expect(base).toContain('box-shadow var(--motion-press) var(--ease-calm)');
    expect(base).toContain('-webkit-tap-highlight-color: transparent');
    const active = rule(
      '.press-feedback:active:not(:disabled):not([aria-disabled="true"])',
    );
    expect(active).toContain('transform: scale(0.98)');
    expect(active).toContain('box-shadow: inset 0 0 0 999px');
    // No layout properties: feedback must never shift layout or shrink
    // the 44px target box itself.
    expect(active).not.toMatch(
      /(?:^|;)\s*(?:padding|margin|width|height|border-width|font-size)\s*:/,
    );
  });

  it('keeps the focus halo while pressed', () => {
    const pressedFocus = rule(
      '.press-feedback:focus-visible:active:not(:disabled)',
    );
    expect(pressedFocus).toContain('inset 0 0 0 999px');
    expect(pressedFocus).toContain('0 0 0 4px color-mix');
  });

  it('is colour-only under reduced motion and the sensory profile', () => {
    const reduced = css.slice(
      css.indexOf('@media (prefers-reduced-motion: reduce)'),
    );
    expect(reduced).toContain('.press-feedback:active {\n    transform: none;');
    expect(reduced).toContain('.press-ripple {\n    display: none;');
    expect(css).toContain(
      '.sensory-reduce-motion .press-feedback:active {\n  transform: none;',
    );
    expect(css).toContain('.sensory-reduce-motion .press-ripple {');
  });

  it('gives a system-colour press cue in forced-colors mode', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toContain(
      '.press-feedback:active:not(:disabled):not([aria-disabled="true"])',
    );
    expect(forced).toContain('outline: 2px solid Highlight');
    expect(css).not.toMatch(/forced-color-adjust\s*:\s*none\s*;/);
  });

  it('applies to primary/secondary buttons, chips and tappable cards', () => {
    // Primary (with ripple host), Ghost, Chip, companion entry row.
    expect(ui.match(/press-feedback/g)?.length).toBeGreaterThanOrEqual(4);
    expect(ui).toContain('ripple-bloom press-ripple');
    expect(ui).not.toContain('active:scale-[0.99]');
    // Dashboard calm-now primary, reach-out secondary, today tiles.
    expect(dashboard.match(/press-feedback/g)?.length).toBe(3);
    expect(dashboard).not.toContain('active:scale-[0.99]');
  });
});
