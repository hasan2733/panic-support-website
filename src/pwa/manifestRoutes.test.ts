// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isKnownAppRoute } from '../lib/appRoutes';

const ORIGIN = 'https://panic-support.test';

type Shortcut = { name: string; url: string };

const manifest = JSON.parse(
  readFileSync(resolve('public/manifest.webmanifest'), 'utf8'),
) as { shortcuts?: Shortcut[] };

describe('PWA manifest shortcuts', () => {
  it('declares at least one shortcut', () => {
    expect(Array.isArray(manifest.shortcuts)).toBe(true);
    expect(manifest.shortcuts?.length ?? 0).toBeGreaterThan(0);
  });

  it('points every shortcut at an existing app route', () => {
    for (const shortcut of manifest.shortcuts ?? []) {
      const url = new URL(shortcut.url, ORIGIN);
      expect(url.origin, `${shortcut.name} must stay on this origin`).toBe(
        ORIGIN,
      );
      expect(
        isKnownAppRoute(url),
        `shortcut "${shortcut.name}" points to ${shortcut.url}, which is not an app route`,
      ).toBe(true);
    }
  });

  it('rejects a shortcut that points nowhere', () => {
    expect(isKnownAppRoute(new URL('/no-such-route', ORIGIN))).toBe(false);
    expect(isKnownAppRoute(new URL('/?panic=0', ORIGIN))).toBe(false);
    expect(isKnownAppRoute(new URL('/?unknown=1', ORIGIN))).toBe(false);
  });
});
