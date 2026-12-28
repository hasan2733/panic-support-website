import { describe, expect, it } from 'vitest';
import {
  episodePatterns,
  episodePatternSummary,
  isRecurring,
  median,
  normaliseText,
  tierFor,
  timeOfDayLabel,
  type PatternEpisodeInput,
} from './episodePatterns';
import { unifyEpisodes } from './episodes';

const ep = (over: Partial<PatternEpisodeInput> = {}): PatternEpisodeInput => ({
  date: '2026-12-20',
  hour: 19,
  classification: 'yes',
  intensity: 7,
  minutesToNormal: 15,
  context: 'On the bus',
  symptoms: ['Racing heart'],
  whatHelped: 'Slow breathing',
  ...over,
});
const many = (n: number, over: Partial<PatternEpisodeInput> = {}) =>
  Array.from({ length: n }, (_, i) =>
    ep({ date: `2026-12-${String(1 + i).padStart(2, '0')}`, ...over }),
  );

describe('uncertainty tiers and recurring threshold', () => {
  it('tiers at 5 and 12', () => {
    expect(tierFor(0)).toBe('insufficient');
    expect(tierFor(4)).toBe('insufficient');
    expect(tierFor(5)).toBe('early');
    expect(tierFor(11)).toBe('early');
    expect(tierFor(12)).toBe('clearer');
  });
  it('recurring needs count>=3 AND share>=1/3', () => {
    expect(isRecurring(2, 3)).toBe(false);
    expect(isRecurring(3, 9)).toBe(true);
    expect(isRecurring(3, 10)).toBe(false);
    expect(isRecurring(3, 0)).toBe(false);
  });
});

describe('episodePatterns', () => {
  it('zero episodes: insufficient, empty distributions, honest summary', () => {
    const p = episodePatterns([], { start: '2026-12-21', end: '2026-12-27' });
    expect(p.total).toBe(0);
    expect(p.tier).toBe('insufficient');
    expect(p.intensity.median).toBeNull();
    expect(p.frequency).toHaveLength(7);
    expect(p.frequency.every((b) => b.count === 0)).toBe(true);
    const s = episodePatternSummary(p, 'en', 'week').join(' ');
    expect(s).toContain('n=0');
    expect(s).toContain('does not mean nothing happened');
  });

  it('unsure/not-panic excluded from patterns, counted separately', () => {
    const p = episodePatterns([
      ep(),
      ep({ classification: 'unsure', intensity: 10 }),
      ep({ classification: 'no', intensity: 1 }),
      ep({ classification: undefined }),
    ]);
    expect(p.total).toBe(1);
    expect(p.unsure).toBe(1);
    expect(p.notPanic).toBe(1);
    expect(p.intensity.median).toBe(7);
  });

  it('invalid dates dropped and reported, never counted', () => {
    const p = episodePatterns([
      ep(),
      ep({ date: 'not-a-date' }),
      ep({ date: '' }),
    ]);
    expect(p.total).toBe(1);
    expect(p.invalidDate).toBe(2);
  });

  it('median/range resist outliers; missing duration kept in denominator', () => {
    const p = episodePatterns([
      ep({ intensity: 5, minutesToNormal: 10 }),
      ep({ intensity: 6, minutesToNormal: 20 }),
      ep({ intensity: 10, minutesToNormal: null }),
      ep({ intensity: 7, minutesToNormal: 600 }),
      ep({ intensity: null, minutesToNormal: undefined }),
    ]);
    expect(p.intensity).toMatchObject({
      answered: 4,
      missing: 1,
      median: 6.5,
      min: 5,
      max: 10,
    });
    expect(p.duration).toMatchObject({
      answered: 3,
      missing: 2,
      median: 20,
      max: 600,
    });
    expect(p.duration.bands.map((b) => b.count)).toEqual([0, 2, 1]);
    expect(median([1, 100])).toBe(50.5);
    expect(median([])).toBeNull();
  });

  it('all duration missing: answered 0, summary says so', () => {
    const p = episodePatterns(many(3, { minutesToNormal: null }));
    expect(p.duration.answered).toBe(0);
    expect(episodePatternSummary(p, 'en').join(' ')).toContain('0 of 3');
  });

  it('frequency distinguishes logged-no-panic from no-log days', () => {
    const p = episodePatterns([ep({ date: '2026-12-22' })], {
      start: '2026-12-21',
      end: '2026-12-23',
      loggedDates: ['2026-12-21', '2026-12-22'],
    });
    expect(p.frequency.map((b) => b.state)).toEqual([
      'logged-no-panic',
      'panic',
      'no-log',
    ]);
    const month = episodePatterns(many(6), {
      start: '2026-11-01',
      end: '2026-12-27',
    });
    expect(month.frequencyUnit).toBe('week');
    expect(month.episodesPerWeek).toBeGreaterThan(0);
  });

  it('tracker-only days are logged, never "no log"', () => {
    // Caller passes check-in dates only (ReportView); a day whose
    // only entry is a tracker 'no'/'unsure' episode is still logged.
    const p = episodePatterns(
      [
        ep({ date: '2026-12-21', classification: 'no' }),
        ep({ date: '2026-12-22', classification: 'unsure' }),
        ep({ date: '2026-12-24', classification: 'yes' }),
      ],
      { start: '2026-12-21', end: '2026-12-24', loggedDates: [] },
    );
    expect(p.frequency.map((b) => b.state)).toEqual([
      'logged-no-panic',
      'logged-no-panic',
      'no-log',
      'panic',
    ]);
    // Same without loggedDates: known-logged vs unknown, not no-log.
    const q = episodePatterns(
      [ep({ date: '2026-12-21', classification: 'no' })],
      { start: '2026-12-21', end: '2026-12-22' },
    );
    expect(q.frequency.map((b) => b.state)).toEqual([
      'logged-no-panic',
      'unknown',
    ]);
  });

  it('context normalisation is case/whitespace only, no inferred trigger', () => {
    expect(normaliseText('  On   the BUS ')).toBe('on the bus');
    const p = episodePatterns([
      ep({ context: 'On the bus' }),
      ep({ context: ' on  the bus ' }),
      ep({ context: 'ON THE BUS' }),
      ep({ context: 'bus stop' }),
      ep({ context: '' }),
      ep({ context: 'At home' }),
    ]);
    const bus = p.context.entries.find(
      (e) => e.label.toLowerCase().includes('bus') && e.count === 3,
    );
    expect(bus).toMatchObject({ count: 3, denominator: 5, recurring: true });
    // "bus stop" is a different exact text, never merged into "on the bus".
    expect(
      p.context.entries.some((e) => e.label === 'bus stop' && e.count === 1),
    ).toBe(true);
    expect(p.context.missing).toBe(1);
  });

  it('time-of-day/weekday carry denominators; unknown hour is missing', () => {
    const p = episodePatterns([
      ep({ date: '2026-12-20', hour: 19 }), // Sunday evening
      ep({ date: '2026-12-21', hour: 20 }),
      ep({ date: '2026-12-22', hour: null }),
      ep({ date: '2026-12-23', hour: 99 }),
    ]);
    expect(p.timeOfDay.answered).toBe(2);
    expect(p.timeOfDay.missing).toBe(2);
    expect(p.timeOfDay.entries[0]).toMatchObject({
      label: 'evening',
      count: 2,
      denominator: 2,
      recurring: false,
    });
    expect(p.weekday.answered).toBe(4);
    expect(p.weekday.entries.find((e) => e.label === 'sun')?.count).toBe(1);
  });

  it('symptoms: one vote per episode, denominator is episodes answering', () => {
    const p = episodePatterns([
      ep({ symptoms: ['Racing heart', 'racing heart'] }),
      ep({ symptoms: ['Racing heart', 'Sweating'] }),
      ep({ symptoms: [] }),
    ]);
    expect(p.symptoms.answered).toBe(2);
    expect(p.symptoms.entries[0]).toMatchObject({ count: 2, denominator: 2 });
  });

  it('dedupe respected through unifyEpisodes before patterning', () => {
    const unified = unifyEpisodes(
      [
        {
          schemaVersion: 1,
          date: '2026-12-20',
          timezone: 'Asia/Dhaka',
          sleepHours: 7,
          sleepQuality: null,
          mood: null,
          anxietyAvg: null,
          anxietyPeak: null,
          anxietyNow: null,
          panicCount: 1,
          caffeine: null,
          avoidance: null,
          approach: null,
          rumination: null,
          stress: null,
          timeStructuring: null,
          egogram: null,
          episodes: [
            {
              id: 'checkin_2026-12-20',
              classification: 'yes',
              peak: 8,
              durationMin: 12,
              place: 'Bus',
              whatHelped: 'Breathing',
            },
          ],
        },
      ],
      [
        {
          id: 'checkin_2026-12-20',
          date: '2026-12-20',
          linkedCheckinDate: '2026-12-20',
          intensity: 8,
          symptoms: ['Racing heart'],
          context: 'Bus',
          afterwards: '',
          classification: 'yes',
          minutesToNormal: 12,
        },
      ],
    );
    expect(unified.duplicatesMerged).toBe(1);
    const p = episodePatterns(
      unified.all.map((e) => ({
        date: e.date,
        classification: e.classification,
        intensity: e.intensity,
        minutesToNormal: e.minutesToNormal,
        context: e.context,
        symptoms: e.symptoms,
        whatHelped: e.whatHelped,
      })),
    );
    expect(p.total).toBe(1);
  });
});

describe('summary wording EN/BN', () => {
  const sample = () =>
    episodePatterns([
      ...many(3, { hour: 19, context: 'On the bus' }),
      ep({
        date: '2026-12-10',
        hour: 8,
        context: 'At home',
        minutesToNormal: null,
      }),
      ep({
        date: '2026-12-11',
        hour: 9,
        context: 'At work',
        classification: 'unsure',
      }),
    ]);

  it('EN carries n, denominators, uncertainty; no causal/medical words', () => {
    const s = episodePatternSummary(sample(), 'en', 'month').join(' ');
    expect(s).toContain('n=4');
    expect(s).toContain('Time was recorded for 4 of 4 episodes');
    expect(s).toContain('Not enough logged episodes');
    // Insufficient tier: no recurring claim, however repeated the text.
    expect(s).not.toContain('Repeatedly');
    expect(s).not.toContain('Most were logged');
    expect(s.toLowerCase()).not.toMatch(
      /because|caused|causes|trigger|diagnos|severe|disorder|will happen|predict/,
    );
  });

  it('BN carries n, denominators, uncertainty; no causal words', () => {
    const s = episodePatternSummary(sample(), 'bn', 'month').join(' ');
    expect(s).toContain('n=4');
    expect(s).toContain('4টি এপিসোডের মধ্যে 4টিতে সময় জানা আছে');
    expect(s).toContain('এখনো ধাঁচ বলা যাবে না');
    expect(s).not.toContain('বারবার লেখা');
    expect(s).not.toMatch(/কারণে|ঘটায়|রোগ নির্ণয়|ভবিষ্যদ্বাণী/);
  });

  it('clearer tier still says not proof of cause', () => {
    const s = episodePatternSummary(episodePatterns(many(12)), 'en').join(' ');
    expect(s).toContain('not proof of cause');
  });
});

describe('P1 honesty: plurality, per-field tier, insufficient recurring', () => {
  const at = (hours: (number | null)[], over: Partial<PatternEpisodeInput> = {}) =>
    hours.map((hour, i) =>
      ep({ date: `2026-12-${String(1 + i).padStart(2, '0')}`, hour, ...over }),
    );

  it('plurality is "largest group", never "most"; majority may say most', () => {
    // 3 evening of 9 answered: strictly largest, not a majority.
    const plurality = episodePatternSummary(
      episodePatterns(at([19, 19, 19, 8, 8, 13, 13, 2, 2])),
      'en',
    ).join(' ');
    expect(plurality).toContain('The largest group was logged in the evening (6pm–12am) (3 of 9');
    expect(plurality).not.toContain('Most were logged');
    const majority = episodePatternSummary(
      episodePatterns(at([19, 19, 19, 19, 19, 8, 8, 13, 2])),
      'en',
    ).join(' ');
    expect(majority).toContain('Most were logged in the evening (6pm–12am) (5 of 9');
    const bnPlurality = episodePatternSummary(
      episodePatterns(at([19, 19, 19, 8, 8, 13, 13, 2, 2])),
      'bn',
    ).join(' ');
    expect(bnPlurality).toContain('সবচেয়ে বড় দলটি');
    expect(bnPlurality).not.toContain('অর্ধেকের বেশি');
  });

  it('tie singles out no time of day', () => {
    const s = episodePatternSummary(
      episodePatterns(at([19, 19, 19, 8, 8, 8, 13, 13, 2])),
      'en',
    ).join(' ');
    expect(s).toContain('No single time of day had the most logs (largest count 3 of 9');
    expect(s).not.toContain('Most were logged');
    expect(s).not.toContain('largest group was logged');
  });

  it('per-field missingness gates the tier (12 total, 3 answered)', () => {
    const eps = at([19, 19, 19, null, null, null, null, null, null, null, null, null], {
      context: '',
      symptoms: [],
      whatHelped: '',
    });
    eps[0].context = 'bus'; eps[1].context = 'bus'; eps[2].context = 'bus';
    const p = episodePatterns(eps);
    expect(p.tier).toBe('clearer');
    const s = episodePatternSummary(p, 'en').join(' ');
    expect(s).toContain('Time was recorded for 3 of 12 episodes');
    expect(s).toContain('Not enough logged episodes');
    expect(s).not.toContain('Most were logged');
    expect(s).not.toContain('tend to go together');
    // Context answered 3 of 12, all "bus": no recurring claim either.
    expect(s).not.toContain('Repeatedly');
  });

  it('recurring claim states answered/total once the field tier allows it', () => {
    const eps = at([19, 19, 19, 19, 19, 19, null, null, null, null, null, null], {
      context: '',
      symptoms: [],
      whatHelped: '',
    });
    for (let i = 0; i < 6; i++) eps[i].context = i < 3 ? 'bus' : `place ${i}`;
    const s = episodePatternSummary(episodePatterns(eps), 'en').join(' ');
    expect(s).toContain('"bus" (3 of 6 answered; answered in 6 of 12 episodes)');
    // Time answered 6 of 12: early tier wording, not clearer.
    expect(s).toContain('time recorded for 6 of 12 episodes');
    expect(s).toContain('An early picture');
  });

  it('English time-of-day labels use distinct, unambiguous 12-hour ranges', () => {
    const labels = (['night', 'morning', 'afternoon', 'evening'] as const).map(
      (id) => timeOfDayLabel(id, 'en'),
    );
    expect(labels).toEqual([
      'Night (12am–6am)',
      'Morning (6am–12pm)',
      'Afternoon (12pm–6pm)',
      'Evening (6pm–12am)',
    ]);
    expect(new Set(labels).size).toBe(4);
    const ranges = labels.map((label) => label.match(/\(([^)]+)\)/)?.[1]);
    expect(new Set(ranges).size).toBe(4);
  });

  it('Bangla time-of-day labels use distinct, unambiguous 24-hour ranges', () => {
    const labels = (['night', 'morning', 'afternoon', 'evening'] as const).map(
      (id) => timeOfDayLabel(id, 'bn'),
    );
    expect(labels).toEqual([
      'রাত (00–06)',
      'সকাল (06–12)',
      'বিকেল (12–18)',
      'সন্ধ্যা (18–24)',
    ]);
    const ranges = labels.map((label) => label.match(/\(([^)]+)\)/)?.[1]);
    expect(new Set(ranges).size).toBe(4);
  });
});
