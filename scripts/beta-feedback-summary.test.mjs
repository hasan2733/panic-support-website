// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatMarkdown,
  main,
  median,
  parseFeedback,
  redactRecord,
  summarizeBetaFeedback,
} from './beta-feedback-summary.mjs';

const DAY = '2026-12-01T12:00:00Z';
const TODAY = '2026-12-28';

const record = (over = {}) => ({
  submitted_at: DAY,
  rating: 4,
  helpful: true,
  platform: 'android',
  browser: 'chrome',
  language: 'en',
  companion: 'joya',
  guest: true,
  safety_lane: 'none',
  ...over,
});
const rows = (n, over = {}) =>
  Array.from({ length: n }, (_, index) =>
    record(typeof over === 'function' ? over(index) : over),
  );

describe('parseFeedback', () => {
  it('accepts arrays, wrapper objects and JSON Lines', () => {
    expect(parseFeedback([record()])).toHaveLength(1);
    expect(parseFeedback(JSON.stringify({ responses: [record()] }))).toHaveLength(1);
    expect(parseFeedback(JSON.stringify({ feedback: [record()] }))).toHaveLength(1);
    expect(
      parseFeedback(`${JSON.stringify(record())}\n${JSON.stringify(record())}`),
    ).toHaveLength(2);
    expect(parseFeedback('')).toEqual([]);
  });

  it('rejects an object without a responses list', () => {
    expect(() => parseFeedback({ nothing: [] })).toThrow(/responses/);
    expect(() => parseFeedback('{bad json')).toThrow(/line 1/);
  });
});

describe('privacy allowlist', () => {
  it('never reads chat, journal, audio, avatar, faith or PII values', () => {
    const secrets = [
      'I feel hopeless and alone',
      'journal entry secret',
      'voice-clip-secret',
      'avatar-secret',
      'faith-secret',
      'Ayesha Secret',
      'secret@example.com',
      'transcript secret',
    ];
    const payload = record({
      chat: secrets[0],
      journal: secrets[1],
      audioUrl: secrets[2],
      avatar: secrets[3],
      faith: secrets[4],
      name: secrets[5],
      email: secrets[6],
      transcript: secrets[7],
    });
    const summary = summarizeBetaFeedback([payload], { today: TODAY });
    const json = JSON.stringify(summary);
    for (const secret of secrets) expect(json).not.toContain(secret);
    expect(summary.privacy.stripped_field_count).toBe(8);
    expect(redactRecord(payload)).not.toHaveProperty('chat');
    expect(redactRecord(payload)).not.toHaveProperty('faith');
  });

  it('normalises allowlisted category fields so free text cannot leak', () => {
    const secrets = ['Ayesha Secret', 'secret@example.com', 'private journal text'];
    const summary = summarizeBetaFeedback(
      rows(6, {
        platform: secrets[0],
        browser: secrets[1],
        language: secrets[2],
        companion: secrets[0],
      }),
      { today: TODAY },
    );
    const json = JSON.stringify(summary);
    for (const secret of secrets) expect(json).not.toContain(secret);
    expect(summary.general.slices.platform.groups).toEqual([
      { value: 'other', n: 6, median_rating: 4 },
    ]);
    expect(summary.general.slices.language.groups[0].value).toBe('other');
  });

  it('normalises untrusted P0 safety codes', () => {
    const summary = summarizeBetaFeedback(
      rows(5, { safety_lane: 'P0', safety_code: 'Ayesha Secret' }),
      { today: TODAY },
    );
    expect(JSON.stringify(summary)).not.toContain('Ayesha Secret');
    expect(summary.p0_safety.by_code).toEqual([{ code: 'other', n: 5 }]);
  });
});

describe('retention', () => {
  it('drops responses older than 90 days and keeps the 90-day boundary', () => {
    const summary = summarizeBetaFeedback(
      [
        ...rows(5, { submitted_at: '2026-09-29T00:00:00Z' }),
        record({ submitted_at: '2026-09-28T23:59:59Z' }),
      ],
      { today: TODAY },
    );
    expect(summary.retention).toMatchObject({
      days: 90,
      cutoff: '2026-09-29',
      excluded_stale: 1,
    });
    expect(summary.general.n).toBe(5);
  });
});

describe('small-sample suppression', () => {
  it('withholds everything below the minimum sample size', () => {
    const summary = summarizeBetaFeedback(rows(4), { today: TODAY });
    expect(summary.general).toMatchObject({
      n: 4,
      suppressed: true,
      ratings: null,
      helpful: null,
      slices: null,
    });
  });

  it('withholds n<5 slices and complements a single small cell', () => {
    const summary = summarizeBetaFeedback(
      [...rows(6, { platform: 'android' }), ...rows(2, { platform: 'ios' })],
      { today: TODAY },
    );
    expect(summary.general.slices.platform).toEqual({
      groups: [],
      suppressed: 2,
      complementary_suppressed: true,
    });
    // The all-chrome browser slice is large enough and is reported.
    expect(summary.general.slices.browser.groups).toEqual([
      { value: 'chrome', n: 8, median_rating: 4 },
    ]);
  });

  it('reports every slice that reaches the minimum', () => {
    const summary = summarizeBetaFeedback(
      [...rows(5, { platform: 'android' }), ...rows(5, { platform: 'ios' })],
      { today: TODAY },
    );
    expect(summary.general.slices.platform.groups).toHaveLength(2);
    expect(summary.general.slices.platform.suppressed).toBe(0);
  });

  it('honours a higher min-slice override', () => {
    const summary = summarizeBetaFeedback(rows(5, { platform: 'android' }), {
      today: TODAY,
      minSlice: 6,
    });
    expect(summary.general.suppressed).toBe(true);
    expect(summary.privacy.min_slice).toBe(6);
  });

  it('rejects an invalid today value', () => {
    expect(() =>
      summarizeBetaFeedback(rows(5), { today: 'not-a-date' }),
    ).toThrow(/today/);
  });
});

describe('counts and medians only', () => {
  it('computes medians, rating counts and helpful counts', () => {
    const ratings = [1, 2, 3, 4, 5, 5];
    const summary = summarizeBetaFeedback(
      ratings.map((rating, index) =>
        record({ rating, helpful: index % 2 === 0 }),
      ),
      { today: TODAY },
    );
    expect(summary.general.ratings).toMatchObject({
      suppressed: false,
      n_rated: 6,
      median: 3.5,
      counts: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 2 },
    });
    expect(summary.general.helpful).toMatchObject({
      suppressed: false,
      answered: 6,
      yes: 3,
      no: 3,
      unknown: 0,
    });
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('does not invent percentages or free-text themes', () => {
    const summary = summarizeBetaFeedback(rows(6), { today: TODAY });
    const json = JSON.stringify(summary);
    expect(json).not.toContain('percent');
    expect(json).not.toContain('theme');
  });
});

describe('P0 safety lane', () => {
  it('is flagged separately and never mixed into general satisfaction', () => {
    const summary = summarizeBetaFeedback(
      [
        ...rows(6, { rating: 5 }),
        record({
          rating: 1,
          safety_lane: 'P0',
          safety_code: 'crisis-route',
          submitted_at: DAY,
        }),
      ],
      { today: TODAY },
    );
    expect(summary.p0_safety).toMatchObject({
      lane: 'P0',
      flagged: true,
      count: 1,
      breakdown_suppressed: true,
      by_code: [],
      suppressed_code_slices: 1,
    });
    expect(summary.general.n).toBe(6);
    expect(summary.general.ratings.counts[5]).toBe(6);
    expect(summary.general.ratings.counts[1]).toBe(0);
  });

  it('reports a P0 code breakdown only when it reaches the minimum', () => {
    const summary = summarizeBetaFeedback(
      rows(6, { safety_lane: 'P0', safety_code: 'crisis-route' }),
      { today: TODAY },
    );
    expect(summary.p0_safety.breakdown_suppressed).toBe(false);
    expect(summary.p0_safety.by_code).toEqual([
      { code: 'crisis-route', n: 6 },
    ]);
    expect(summary.general.n).toBe(0);
    expect(summary.general.suppressed).toBe(true);
  });

  it('needs no rating for a P0 report but still needs a valid date', () => {
    const summary = summarizeBetaFeedback(
      [
        record({ rating: null, safety_lane: 'P0' }),
        record({ rating: null }),
        record({ submitted_at: '' }),
      ],
      { today: TODAY },
    );
    expect(summary.p0_safety.count).toBe(1);
    expect(summary.privacy.invalid_records).toBe(2);
  });
});

describe('invalid records', () => {
  it('skips bad ratings, missing dates and future dates', () => {
    const summary = summarizeBetaFeedback(
      [
        record({ rating: 9 }),
        record({ rating: 0 }),
        record({ rating: '4' }),
        record({ submitted_at: null }),
        record({ submitted_at: '2030-01-01T00:00:00Z' }),
        ...rows(5),
      ],
      { today: TODAY },
    );
    expect(summary.privacy.invalid_records).toBe(5);
    expect(summary.general.n).toBe(5);
  });
});

describe('markdown output', () => {
  it('leads with the P0 lane and keeps suppression language', () => {
    const summary = summarizeBetaFeedback(
      [
        ...rows(6),
        record({ safety_lane: 'P0', rating: 1, safety_code: 'crisis-route' }),
      ],
      { today: TODAY },
    );
    const markdown = formatMarkdown(summary);
    expect(markdown).toContain('P0 SAFETY LANE');
    expect(markdown).toContain('Code breakdown withheld');
    expect(markdown).toContain('Median rating: 4');
    expect(markdown).toContain('Retention: 0 responses older than 90 days');
    expect(markdown).toContain('No free text');
  });

  it('states when no P0 report was flagged and when the sample is too small', () => {
    const markdown = formatMarkdown(
      summarizeBetaFeedback(rows(3), { today: TODAY }),
    );
    expect(markdown).toContain('P0 SAFETY LANE · none flagged');
    expect(markdown).toContain('suppressed (fewer than 5)');
  });
});

describe('CLI', () => {
  const dirs = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('reads a file and prints JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'beta-feedback-'));
    dirs.push(dir);
    const file = join(dir, 'feedback.json');
    writeFileSync(
      file,
      JSON.stringify({ responses: rows(5, { platform: 'ios' }) }),
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const summary = main([file, '--json', '--today', TODAY]);
    expect(summary.general.n).toBe(5);
    expect(summary.general.slices.platform.groups[0]).toMatchObject({
      value: 'ios',
      n: 5,
    });
    expect(JSON.parse(log.mock.calls[0][0]).general.n).toBe(5);
  });

  it('explains a missing input file instead of crashing', () => {
    expect(() => main([])).toThrow(/Usage/);
    expect(() => main(['--nope', 'x'])).toThrow(/Unknown option/);
  });
});
