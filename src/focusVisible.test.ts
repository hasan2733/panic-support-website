// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest stubs CSS imports (even ?raw) to '' unless
// test.css is enabled, which would make these guards vacuous.
const css = readFileSync(resolve('src/index.css'), 'utf8');

/**
 * Visible keyboard focus guards (#152). A keyboard user tabbing through
 * Dashboard, Chat, Learn, Practice, Notes and Settings must always see
 * where focus is: one consistent, calm ring that works on dark
 * backgrounds and never shifts layout. Dialog focus-trap behaviour is
 * tracked separately (#101, #52) and is not pinned here.
 */
describe('visible focus styles (#152)', () => {
  it('defines one global :focus-visible ring', () => {
    const match = css.match(/(?:^|\n):focus-visible \{([^}]*)\}/);
    expect(match, 'global :focus-visible rule missing').not.toBeNull();
    const rule = match![1];
    expect(rule).toContain('outline: 2px solid var(--color-glow-400);');
    expect(rule).toContain('outline-offset: 2px;');
    // Outline + shadow only: nothing here may move layout on focus.
    expect(rule).not.toMatch(/border|padding|margin|width|height/);
  });

  it('restores the ring on text fields for keyboard focus', () => {
    // input/textarea/select:focus removes the outline for pointer users,
    // so the :focus-visible restore below is what keyboard users rely on.
    expect(css).toMatch(
      /input:focus-visible,\s*textarea:focus-visible,\s*select:focus-visible \{[^}]*outline: 2px solid var\(--color-glow-400\);/,
    );
  });

  it('keeps a system-colour ring in forced-colors mode', () => {
    expect(css).toMatch(
      /:focus-visible,\s*input:focus-visible,\s*textarea:focus-visible,\s*select:focus-visible \{[^}]*outline: 2px solid Highlight;/,
    );
  });

  it('no main screen defeats the ring', () => {
    // Per-screen audit (#152): Dashboard, Chat, Learn, Practice, Notes,
    // Settings. Programmatic-focus targets (tabIndex={-1} landmarks and
    // headings) may use outline-none; Tab stops may not remove the ring.
    const screens = [
      'src/components/Dashboard.tsx',
      'src/components/AIChat.tsx',
      'src/components/LearningLibrary.tsx',
      'src/components/PracticeStudio.tsx',
      'src/components/WebNotes.tsx',
      'src/components/Settings.tsx',
    ];
    for (const screen of screens) {
      const source = readFileSync(resolve(screen), 'utf8');
      expect(source, screen).not.toContain('focus:outline-none');
      expect(source, screen).not.toContain('focus:ring-0');
      expect(source, screen).not.toContain('focus-visible:outline-none');
    }
  });
});
