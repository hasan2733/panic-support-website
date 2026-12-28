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
