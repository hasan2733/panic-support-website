// @ts-expect-error node builtins have no types in this project
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isKnownAppRoute } from '../lib/appRoutes';

const ORIGIN = 'https://panic-support.test';

type ManifestIcon = { src: string; sizes: string };
type Shortcut = { name: string; url: string; icons?: ManifestIcon[] };

const manifest = JSON.parse(
  readFileSync(resolve('public/manifest.webmanifest'), 'utf8'),
) as { icons?: ManifestIcon[]; shortcuts?: Shortcut[] };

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

  it('keeps every declared icon present with its declared PNG dimensions', () => {
    const icons = [
      ...(manifest.icons ?? []),
      ...(manifest.shortcuts ?? []).flatMap((shortcut) => shortcut.icons ?? []),
    ];
    expect(icons.length).toBeGreaterThan(0);

    for (const icon of icons) {
      const relative = icon.src.replace(/^\//, '');
      const path = resolve('public', relative);
      expect(existsSync(path), `missing manifest icon ${icon.src}`).toBe(true);
      const bytes = readFileSync(path);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect(
        [...bytes.subarray(0, 8)],
        `${icon.src} is not a PNG`,
      ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(view.getUint32(16), `${icon.src} width`).toBe(width);
      expect(view.getUint32(20), `${icon.src} height`).toBe(height);
    }
  });
});
