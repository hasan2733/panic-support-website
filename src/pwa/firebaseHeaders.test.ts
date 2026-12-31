// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const firebase = JSON.parse(
  readFileSync('firebase.json', 'utf8'),
);
const all = firebase.hosting.headers as {
  source: string;
  headers: { key: string; value: string }[];
}[];
const global = all.find((h) => h.source === '**')!.headers;
const get = (k: string) => global.find((h) => h.key === k)?.value ?? '';

describe('firebase hosting headers (companion)', () => {
  it('companion assets are never long-immutable (safety copy updates)', () => {
    const entry = all.find((h) => h.source === '/companion/**');
    expect(entry).toBeTruthy();
    const cc = entry!.headers.find((h) => h.key === 'Cache-Control')!.value;
    expect(cc).not.toContain('immutable');
    expect(cc).not.toContain('31536000');
  });
  it('companion audio is no-store, after the broader companion rule (#559 O6)', () => {
    // Purge/delete-all clears Cache Storage only; an HTTP-cached
    // clip would survive it. Nested persona/lang paths need **,
    // and the audio rule must come after /companion/** so it wins
    // for the same Cache-Control key.
    const audioIdx = all.findIndex((h) => h.source === '/companion/audio/**');
    const companionIdx = all.findIndex((h) => h.source === '/companion/**');
    expect(audioIdx).toBeGreaterThan(companionIdx);
    const cc = all[audioIdx].headers.find(
      (h) => h.key === 'Cache-Control',
    )!.value;
    expect(cc).toBe('no-store');
  });
  it('CSP allows keyless LLM hosts and blob media', () => {
    const csp = get('Content-Security-Policy');
    expect(csp).toContain('https://api.llm7.io');
    expect(csp).toContain('https://text.pollinations.ai');
    expect(csp).toMatch(/media-src[^;]*blob:/);
  });
  it('microphone allowed for self only', () => {
    expect(get('Permissions-Policy')).toContain('microphone=(self)');
  });
});
