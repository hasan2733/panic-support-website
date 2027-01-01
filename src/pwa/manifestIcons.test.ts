// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type ManifestIcon = { src: string; sizes: string; type?: string };
type Manifest = {
  icons: ManifestIcon[];
  shortcuts?: { icons?: ManifestIcon[] }[];
};

const manifest = JSON.parse(
  readFileSync(resolve('public/manifest.webmanifest'), 'utf8'),
) as Manifest;

const declaredIcons = [
  ...manifest.icons,
  ...(manifest.shortcuts ?? []).flatMap((shortcut) => shortcut.icons ?? []),
];

function readPngSize(src: string) {
  const path = src.replace(/^\//, '');
  const bytes = readFileSync(resolve('public', path));
  expect(bytes.subarray(0, 8).toString('hex'), `${src} must be a PNG`).toBe(
    '89504e470d0a1a0a',
  );
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('PWA manifest icon integrity (#829)', () => {
  it('contains every declared icon file with matching PNG dimensions', () => {
    for (const icon of declaredIcons) {
      const match = /^(\d+)x(\d+)$/.exec(icon.sizes);
      expect(match, `${icon.src} must declare one exact size`).not.toBeNull();
      const expected = {
        width: Number(match?.[1]),
        height: Number(match?.[2]),
      };
      expect(
        readPngSize(icon.src),
        `${icon.src} does not match ${icon.sizes}`,
      ).toEqual(expected);
    }
  });

  it('includes the shortcut icon in the integrity set', () => {
    expect(declaredIcons.some((icon) => icon.src === '/icon-192.png')).toBe(
      true,
    );
  });
});
