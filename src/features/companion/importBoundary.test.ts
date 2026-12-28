import { describe, expect, it } from 'vitest';

/**
 * The companion runtime must stay lazy: no file outside
 * src/features/companion may statically import companion runtime
 * code. Type-only imports are allowed (erased at build).
 */
const sources = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('companion import boundary', () => {
  it('no static runtime import of companion code outside the feature', () => {
    const offenders: string[] = [];
    for (const [path, src] of Object.entries(sources)) {
      const rel = path.replace(/^\/src\//, '');
      if (rel.startsWith('features/companion/')) continue;
      if (/\.test\./.test(rel)) continue;
      for (const m of src.matchAll(
        /^import\s+(?!type\b)([^;]*?)from\s+['"]([^'"]*features\/companion[^'"]*)['"]/gm,
      )) {
        const clause = m[1].trim();
        if (/^\{[\s\S]*\}$/.test(clause)) {
          const names = clause
            .slice(1, -1)
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean);
          if (names.every((n: string) => n.startsWith('type '))) continue;
        }
        offenders.push(`${rel}: ${m[2]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
