import { describe, expect, it } from 'vitest';
import {
  buildServiceWorkerSource, precacheVersion, selectPrecacheAssets,
  type BundleEntryLike,
} from './precache';

const bundle: Record<string, BundleEntryLike> = {
  'assets/index-aaa.js': {
    type: 'chunk', fileName: 'assets/index-aaa.js', isEntry: true,
    facadeModuleId: '/src/main.tsx', imports: ['assets/shared-ccc.js'],
  },
  'assets/PanicMode-bbb.js': {
    type: 'chunk', fileName: 'assets/PanicMode-bbb.js',
    facadeModuleId: '/src/components/PanicMode.tsx',
    imports: ['assets/shared-ccc.js'],
  },
  'assets/shared-ccc.js': { type: 'chunk', fileName: 'assets/shared-ccc.js' },
  'assets/AIChat-ddd.js': {
    type: 'chunk', fileName: 'assets/AIChat-ddd.js',
    facadeModuleId: '/src/components/AIChat.tsx',
  },
  'assets/index-eee.css': { type: 'asset', fileName: 'assets/index-eee.css' },
  'assets/audio-fff.mp3': { type: 'asset', fileName: 'assets/audio-fff.mp3' },
};

describe('PWA precache selection', () => {
  it('includes entry, PanicMode, shared imports and CSS only', () => {
    const assets = selectPrecacheAssets(bundle);
    expect(assets).toContain('/assets/index-aaa.js');
    expect(assets).toContain('/assets/PanicMode-bbb.js');
    expect(assets).toContain('/assets/shared-ccc.js');
    expect(assets).toContain('/assets/index-eee.css');
    expect(assets).toContain('/manifest.webmanifest');
    expect(assets.join(' ')).not.toMatch(/AIChat|mp3/);
  });
  it('fails the build without a PanicMode chunk', () => {
    const { ['assets/PanicMode-bbb.js']: _omit, ...rest } = bundle;
    expect(() => selectPrecacheAssets(rest)).toThrow(/PanicMode/);
  });
  it('version changes with hashed names; SW stays same-origin only', () => {
    const a = selectPrecacheAssets(bundle);
    expect(precacheVersion(a)).toBe(precacheVersion([...a]));
    expect(precacheVersion(a)).not.toBe(precacheVersion([...a, '/assets/x.js']));
    const sw = buildServiceWorkerSource(a);
    expect(sw).toContain('psw-shell-');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain('url.origin !== self.location.origin');
    expect(sw).not.toContain('skipWaiting');
    expect(sw).not.toContain('clients.claim');
    expect(sw).toContain(String.raw`/^\/assets\//`);
    expect(sw).toContain(String.raw`/\.(js|css|png|svg|ico)$/`);
  });
});
