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
      const iconPath = resolve('public', icon.src.replace(/^\/+/, ''));
      expect(
        existsSync(iconPath),
        `manifest icon is missing: ${icon.src}`,
      ).toBe(true);

      const png = readFileSync(iconPath);
      const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
      expect(
        png
          .subarray(0, 8)
          .every(
            (value: number, index: number) => value === pngSignature[index],
          ),
        `manifest icon is not a PNG: ${icon.src}`,
      ).toBe(true);

      const [width, height] = icon.sizes.split('x').map(Number);
      expect(png.readUInt32BE(16), `${icon.src} width`).toBe(width);
      expect(png.readUInt32BE(20), `${icon.src} height`).toBe(height);
    }
  });
});
