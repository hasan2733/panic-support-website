// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource } from '../src/pwa/precache';
import {
  checkBundle,
  entryChunk,
  precachedFiles,
} from './check-bundle-size.mjs';

const budget = (limitBytes) => ({ limitBytes, reason: 'Measured.' });
const budgets = {
  entry: budget(1000),
  panicMode: budget(100),
  adaptivePanic: budget(100),
  largestLazyChunk: budget(500),
  precache: budget(1250),
  crisisRoute: budget(50000),
  companionChunk: budget(90000),
  companionJsCss: budget(95000),
};
const build = {
  entry: 'assets/index-a.js',
  precache: ['index.html', 'assets/index-a.js', 'assets/PanicMode-b.js', 'assets/AdaptivePanic-f.js'],
  sizes: {
    'index.html': 50,
    'assets/index-a.js': 1000,
    'assets/PanicMode-b.js': 100,
    'assets/AdaptivePanic-f.js': 80,
    'assets/AIChat-c.js': 500,
    'assets/CompanionHost-e.js': 400,
    'assets/index-d.css': 900,
    'crisis.html': 6000,
    'crisis.js': 800,
  },
};
const failures = ({ report }) =>
  report.filter((line) => line.startsWith('FAIL'));

describe('bundle size check', () => {
  it('reads the offline files from the generated service worker', () => {
    const worker = buildServiceWorkerSource(['/', '/assets/index-a.js']);
    expect(precachedFiles(worker)).toEqual(['index.html', 'assets/index-a.js']);
    expect(() => precachedFiles('self.addEventListener()')).toThrow(/PRECACHE/);
  });

  it('finds the entry script', () => {
    expect(
      entryChunk(
        '<script type="module" crossorigin src="/assets/index-a.js"></script>',
      ),
    ).toBe('assets/index-a.js');
    expect(() => entryChunk('<script>inline()</script>')).toThrow(
      /entry script/,
    );
  });

  it('passes when every size is at or below its limit', () => {
    expect(checkBundle(build, budgets)).toMatchObject({ ok: true });
    expect(failures(checkBundle(build, budgets))).toEqual([]);
  });

  it.each([
    ['entry', 'assets/index-a.js', 1001],
    ['panicMode', 'assets/PanicMode-b.js', 101],
    ['largestLazyChunk', 'assets/AIChat-c.js', 501],
    ['precache', 'index.html', 101],
    ['crisisRoute', 'crisis.html', 50001],
  ])(
    'fails when %s grows past its limit and names the file',
    (name, file, size) => {
      const result = checkBundle(
        { ...build, sizes: { ...build.sizes, [file]: size } },
        budgets,
      );
      expect(result.ok).toBe(false);
      expect(failures(result).join()).toContain(`FAIL ${name}:`);
      expect(result.report.join('\n')).toContain(
        `${file} ${(size / 1000).toFixed(1)} kB`,
      );
      expect(result.report.at(-1)).toContain('CONTRIBUTING.md');
    },
  );

  it('fails when the PanicMode chunk is gone', () => {
    const { ['assets/PanicMode-b.js']: _omit, ...sizes } = build.sizes;
    const result = checkBundle(
      { ...build, precache: ['index.html', 'assets/AdaptivePanic-f.js'], sizes },
      budgets,
    );
    expect(failures(result)).toEqual([
      'FAIL panicMode: no such chunk in the build',
    ]);
  });

  it.each([
    'assets/AIChat-c.js',
    'assets/EmergencyMap-e.js',
    'assets/breathing-f.mp3',
    // Bangla audio ships as .mp3.b64 — the guard must catch that too.
    'audio/bn/grounding/00.mp3.b64',
    'audio/bn/grounding/00.b64',
    // Firestore SDK chunks stay lazy, signed-in only (#374).
    'assets/db-a1b2.js',
    'assets/index.esm-a1b2.js',
    // Duplicated 512px logo; shell ships icon-192.png (#374).
    'logo.png',
  ])('fails when %s is stored offline', (file) => {
    const sizes = { ...build.sizes, [file]: 1 };
    const result = checkBundle(
      { ...build, sizes, precache: [...build.precache, file] },
      budgets,
    );
    expect(failures(result)).toEqual([expect.stringContaining(file)]);
  });

  it('alerts (WARN, still ok) when AdaptivePanic nears its budget (#435)', () => {
    const result = checkBundle(
      { ...build, sizes: { ...build.sizes, 'assets/AdaptivePanic-f.js': 95 } },
      budgets,
    );
    expect(result.ok).toBe(true);
    expect(result.report.join('\n')).toContain('WARN adaptivePanic');
  });

  it('fails when AdaptivePanic grows past budget or leaves the precache (#435)', () => {
    const over = checkBundle(
      { ...build, sizes: { ...build.sizes, 'assets/AdaptivePanic-f.js': 101 } },
      budgets,
    );
    expect(over.ok).toBe(false);
    expect(failures(over).join()).toContain('FAIL adaptivePanic:');
    const notPrecached = checkBundle(
      { ...build, precache: build.precache.filter((f) => !f.includes('AdaptivePanic')) },
      budgets,
    );
    expect(notPrecached.ok).toBe(false);
    expect(failures(notPrecached).join()).toContain('not in the precache');
  });

  it('does not accept a budget without a reason', () => {
    expect(() =>
      checkBundle(build, {
        ...budgets,
        entry: { limitBytes: 1000, reason: ' ' },
      }),
    ).toThrow(/entry/);
  });
});
