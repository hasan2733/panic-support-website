import { describe, expect, it, vi } from 'vitest';
import {
  FALLBACK_CONTRIBUTORS,
  fetchContributors,
  normalizeContributors,
} from './contributors';

describe('normalizeContributors', () => {
  it('filters bots, dedupes, sorts by contributions with owner first', () => {
    const list = normalizeContributors([
      { login: 'dependabot[bot]', type: 'Bot', contributions: 99 },
      { login: 'github-actions[bot]', type: 'User', contributions: 50 },
      { login: 'newperson', type: 'User', contributions: 2, avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      { login: 'MeHalogen', type: 'User', contributions: 10 },
      { login: 'mehalogen', type: 'User', contributions: 3 },
      { login: 'hasan2733', type: 'User', contributions: 500 },
      { login: '', type: 'User', contributions: 1 },
      'junk',
    ]);
    expect(list.map((c) => c.login)).toEqual(['hasan2733', 'MeHalogen', 'newperson']);
    // Known display name is kept; new contributors use their login.
    expect(list[1].name).toBe('Mehal Srivastava');
    expect(list[2].name).toBe('newperson');
    expect(list[2].avatarUrl).toContain('avatars.githubusercontent.com');
  });

  it('returns empty for non-array payloads', () => {
    expect(normalizeContributors(null)).toEqual([]);
    expect(normalizeContributors({ message: 'rate limited' })).toEqual([]);
  });
});

describe('fetchContributors', () => {
  it('falls back to the bundled snapshot on failure or rate limit', async () => {
    const failing = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await fetchContributors(failing)).toBe(FALLBACK_CONTRIBUTORS);

    const limited = vi.fn(
      async () => ({ ok: false, json: async () => ({}) }) as Response,
    ) as unknown as typeof fetch;
    expect(await fetchContributors(limited)).toBe(FALLBACK_CONTRIBUTORS);
  });

  it('returns the live list so new contributors appear automatically', async () => {
    const ok = vi.fn(
      async () =>
        ({
          ok: true,
          json: async () => [
            { login: 'hasan2733', type: 'User', contributions: 500 },
            { login: 'brandnew', type: 'User', contributions: 1 },
          ],
        }) as Response,
    ) as unknown as typeof fetch;
    const list = await fetchContributors(ok);
    expect(list.map((c) => c.login)).toEqual(['hasan2733', 'brandnew']);
  });
});

describe('contributor avatar sizing (#513)', () => {
  it('requests 48px live avatars, preserving existing query params', () => {
    const [c] = normalizeContributors([
      {
        login: 'newperson',
        type: 'User',
        contributions: 1,
        avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
      },
    ]);
    const url = new URL(c.avatarUrl);
    expect(url.searchParams.get('s')).toBe('48');
    expect(url.searchParams.get('v')).toBe('4');
  });

  it('replaces an existing size param instead of duplicating it', () => {
    const [c] = normalizeContributors([
      {
        login: 'newperson',
        type: 'User',
        contributions: 1,
        avatar_url: 'https://avatars.githubusercontent.com/u/1?s=460&v=4',
      },
    ]);
    expect(c.avatarUrl.match(/s=/g)).toHaveLength(1);
    expect(new URL(c.avatarUrl).searchParams.get('s')).toBe('48');
  });

  it('missing or non-https avatars still fall back to the bundled 64px URL', () => {
    const list = normalizeContributors([
      { login: 'noavatar', type: 'User', contributions: 2 },
      {
        login: 'httpavatar',
        type: 'User',
        contributions: 1,
        avatar_url: 'http://example.com/a.png',
      },
    ]);
    expect(list[0].avatarUrl).toBe('https://github.com/noavatar.png?size=64');
    expect(list[1].avatarUrl).toBe('https://github.com/httpavatar.png?size=64');
    // Bundled snapshot is unchanged.
    expect(FALLBACK_CONTRIBUTORS[0].avatarUrl).toContain('?size=64');
  });
});
