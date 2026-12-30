// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Manifest share-target/file-handler validation (#391): entries
 * must stay same-origin, GET-only share, JSON-only file handler,
 * and installability fields must remain intact. */
describe('manifest share-target/file-handler (#391)', () => {
  const manifest = JSON.parse(
    readFileSync(resolve('public/manifest.webmanifest'), 'utf8'),
  ) as {
    name?: string; start_url?: string; scope?: string; display?: string;
    icons: Array<{ sizes: string }>;
    share_target: { action: string; method: string; params: Record<string, string> };
    file_handlers: Array<{ action: string; accept: Record<string, string[]>; launch_type: string }>;
  };

  it('share_target is same-origin GET with title/text/url only', () => {
    expect(manifest.share_target.action).toBe('/');
    expect(manifest.share_target.method).toBe('GET');
    expect(Object.keys(manifest.share_target.params).sort()).toEqual([
      'text',
      'title',
      'url',
    ]);
  });

  it('file_handlers accept JSON backups only, single client', () => {
    expect(manifest.file_handlers).toHaveLength(1);
    expect(manifest.file_handlers[0].action).toBe('/?import=1');
    expect(manifest.file_handlers[0].accept).toEqual({
      'application/json': ['.json'],
    });
    expect(manifest.file_handlers[0].launch_type).toBe('single-client');
  });

  it('installability fields intact', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
  });
});
