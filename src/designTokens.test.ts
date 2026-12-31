// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports (even ?raw) to '' unless
// test.css is enabled, which would make these guards vacuous.
const css = readFileSync(resolve('src/index.css'), 'utf8');
const ui = readFileSync(resolve('src/components/ui.tsx'), 'utf8');
const tabBar = readFileSync(resolve('src/components/TabBar.tsx'), 'utf8');
const docs = readFileSync(resolve('docs/design-tokens.md'), 'utf8');

/**
 * Design-token guards (#192). Token values must keep matching the visuals
 * that shipped before the tokens existed — a migration that changes a
 * computed radius/shadow/spacing/timing is a visual change, not a refactor.
 */
describe('design tokens (#192)', () => {
  it('defines radius tokens at the shipped values', () => {
    expect(css).toContain('--radius-sm: 0.25rem;');
    expect(css).toContain('--radius-md: 0.375rem;');
    expect(css).toContain('--radius-lg: 0.5rem;');
    expect(css).toContain('--radius-panel: 1rem;');
    expect(css).toContain('--radius-card: 1.5rem;');
    expect(css).toContain('--radius-dock: 1.7rem;');
    expect(css).toContain('--radius-pill: 9999px;');
  });

  it('defines spacing and motion tokens at the shipped values', () => {
    for (const token of [
      '--space-1: 0.25rem;',
      '--space-2: 0.5rem;',
      '--space-3: 0.75rem;',
      '--space-3-5: 0.875rem;',
      '--space-4: 1rem;',
      '--space-5: 1.25rem;',
      '--space-6: 1.5rem;',
      '--space-8: 2rem;',
      '--motion-fast: 150ms;',
      '--motion-base: 200ms;',
      '--motion-slow: 280ms;',
      '--ease-calm: cubic-bezier(0.4, 0, 0.2, 1);',
      '--ease-calm-out: cubic-bezier(0, 0, 0.2, 1);',
    ]) {
      expect(css).toContain(token);
    }
  });

  it('defines theme-dependent shadow tokens for day, night and read', () => {
    const themeBlock = (theme: string) => {
      const match = css.match(
        new RegExp(`html\\[data-theme="${theme}"\\] \\{([^}]*)\\}`),
      );
      if (!match) throw new Error(`theme block ${theme} not found`);
      return match[1];
    };
    expect(themeBlock('day')).toContain(
      '--shadow-card: 0 8px 28px rgba(36, 56, 43, 0.07);',
    );
    expect(themeBlock('day')).toContain(
      '--shadow-float: 0 12px 36px rgba(36, 56, 43, 0.11);',
    );
    expect(themeBlock('night')).toContain(
      '--shadow-card: 0 8px 28px rgba(0, 0, 0, 0.24);',
    );
    expect(themeBlock('night')).toContain(
      '--shadow-float: 0 12px 36px rgba(0, 0, 0, 0.28);',
    );
    expect(themeBlock('read')).toContain(
      '--shadow-card: 0 8px 28px rgba(74, 62, 40, 0.08);',
    );
    expect(themeBlock('read')).toContain(
      '--shadow-float: 0 12px 36px rgba(74, 62, 40, 0.12);',
    );
    // Every theme keeps the alias equal to the legacy shadow name.
    for (const theme of [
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
    ]) {
      const block = themeBlock(theme);
      const card = block.match(/--card-shadow: ([^;]+);/)?.[1];
      const float = block.match(/--dock-shadow: ([^;]+);/)?.[1];
      expect(block).toContain(`--shadow-card: ${card};`);
      expect(block).toContain(`--shadow-float: ${float};`);
    }
  });

  it('migrates cards, buttons, dock and inputs to the tokens', () => {
    // Cards / panels / buttons in ui.tsx
    expect(ui).toContain('card-surface rounded-card p-card');
    expect(css).toContain('--spacing-card: 1.25rem;');
    // No shadow-card utility: Tailwind inlines the day value into it,
    // which would override the per-theme .card-surface shadow.
    expect(ui).not.toContain('shadow-card');
    expect(ui).toContain('rounded-pill');
    expect(ui).toContain('press-feedback');
    expect(css).toContain('--motion-press: 160ms;');
    expect(ui).toContain('rounded-panel');
    expect(ui).not.toContain('rounded-3xl');
    // Dock in TabBar.tsx keeps the card shadow it already rendered with.
    expect(tabBar).toContain('rounded-dock');
    expect(tabBar).not.toContain('shadow-card');
    expect(tabBar).not.toContain('rounded-[1.7rem]');
    // Inputs and global button motion in index.css
    expect(css).toContain('border-radius: var(--radius-panel);');
    expect(css).toContain('padding: var(--space-3) var(--space-3-5);');
    expect(css).toContain(
      'transition: color var(--motion-base) var(--ease-calm-out)',
    );
    expect(css).toContain('box-shadow: var(--shadow-card);');
    expect(css).toContain('box-shadow: var(--shadow-float);');
  });

  it('documents tokens, colour roles and icon rules', () => {
    expect(docs).toContain('--radius-card');
    expect(docs).toContain('--shadow-float');
    expect(docs).toContain('--motion-slow');
    expect(docs).toContain('--motion-press');
    expect(docs).toContain('Colour roles');
    expect(docs).toContain('24×24 viewBox grid');
    expect(docs).toContain('Stroke width 1.7');
    expect(docs).toContain('Round line caps and joins');
  });
});
