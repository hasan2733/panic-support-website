import type { DailyCheckin, EgoState } from './types';
// DEMO ONLY — seeded sample data for prototype/sample PDF. Never ship as user data.
const ego = (cp: number, np: number, a: number, fc: number, ac: number, i: number) => ({
  bankVersion: 1, rotationIndex: i % 5,
  answers: (['CP', 'NP', 'A', 'FC', 'AC'] as EgoState[]).map((s, j) => ({
    questionId: `${s}-${(i + j) % 5}`, state: s, value: [cp, np, a, fc, ac][j],
  })),
});
const demoCheckins: DailyCheckin[] = Array.from({ length: 21 }, (_, i) => {
  const sleep = [5.5, 6, 7.5, 8, 5, 7, 6.5][i % 7];
  const shortSleep = sleep < 6;
  const games = shortSleep ? 210 : 60 + (i % 3) * 30;
  const intimacy = i % 3 === 0 ? 75 : i % 3 === 1 ? 0 : 30;
  const waking = Math.round((24 - sleep) * 60);
  const rest = waking - (120 + 60 + 180 + 300 + games + intimacy);
  const panic = i % 6 === 4;
  return {
    schemaVersion: 1, date: `2026-12-${String(i + 1).padStart(2, '0')}`, timezone: 'Asia/Dhaka',
    sleepHours: sleep, sleepQuality: shortSleep ? 4 : 7,
    mood: intimacy >= 60 ? 7.5 : shortSleep ? 4.5 : 6,
    anxietyAvg: shortSleep ? 7.5 : 4.5, anxietyPeak: panic ? 9 : 6, anxietyNow: 3,
    panicCount: panic ? 1 : 0,
    episodes: panic ? [{ place: 'Classroom', sensation: 'Buk dhorphor (racing heart)', fearedThought: 'Something is wrong with my heart', peak: 9, durationMin: 12, beliefBefore: 80, beliefAfter: 30, safetyBehaviour: 'Sat near door', outcome: 'It passed, nothing happened', whatHelped: 'Slow breathing', avoided: 'Skipped next class' }] : [],
    caffeine: i % 4 === 0 ? 'twoPlus' : i % 4 === 1 ? 'none' : 'one',
    avoidance: panic, approach: i % 2 === 0, rumination: shortSleep ? 8 : 4, stress: 6,
    timeStructuring: { wakingMinutes: waking, allocations: { withdrawal: 120 + Math.max(rest, 0), rituals: 60, pastimes: 180, activities: 300, games, intimacy } },
    egogram: ego(shortSleep ? 3 : 2, 3, 3, intimacy ? 3 : 1, 2, i),
    note: i % 5 === 0 ? 'Demo note: class presentation chilo, tension beshi.' : undefined,
  };
});

import { describe, expect, it } from 'vitest';
import { aggregate, egogramBarsReady } from './aggregate';
import { checkinsToCsv } from './csv';
import { patternCards } from './insights';

describe('report aggregation', () => {
  it('aggregates demo data', () => {
    const d = aggregate(demoCheckins, 21);
    expect(d.daysLogged).toBe(21);
    expect(d.panicTotal).toBeGreaterThan(0);
    expect(d.sleepMean).toBeGreaterThan(5);
    expect(d.egogramMean.CP).not.toBeNull();
    expect(egogramBarsReady(d)).toBe(true);
  });
  it('missing egogram answers are not zero', () => {
    const one = [{ ...demoCheckins[0], egogram: { bankVersion: 1, rotationIndex: 0, answers: [{ questionId: 'CP-0', state: 'CP' as const, value: null }] } }];
    expect(aggregate(one, 1).egogramMean.CP).toBeNull();
    expect(egogramBarsReady(aggregate(one, 1))).toBe(false);
  });
});
describe('egogram bars gating at 4 vs 5 answered days (#252)', () => {
  const STATES = ['CP', 'NP', 'A', 'FC', 'AC'] as EgoState[];
  const answered = (date: string) => ({
    ...demoCheckins[0],
    date,
    egogram: {
      bankVersion: 1,
      rotationIndex: 0,
      answers: STATES.map((s) => ({
        questionId: `${s}-0`,
        state: s,
        value: 3,
      })),
    },
  });
  const allMissing = (date: string) => ({
    ...demoCheckins[0],
    date,
    egogram: {
      bankVersion: 1,
      rotationIndex: 0,
      answers: STATES.map((s) => ({
        questionId: `${s}-0`,
        state: s,
        value: null,
      })),
    },
  });
  const unanswered = (date: string) => ({
    ...demoCheckins[0],
    date,
    egogram: null,
  });

  it('four answered days are not ready, five are, with unanswered check-ins in both', () => {
    const base = [
      allMissing('2026-12-01'),
      answered('2026-12-02'),
      unanswered('2026-12-03'),
      answered('2026-12-04'),
      answered('2026-12-05'),
      answered('2026-12-06'),
    ];
    const four = aggregate(base, 21);
    expect(four.egogramDays).toBe(4);
    expect(egogramBarsReady(four)).toBe(false);
    const five = aggregate([...base, answered('2026-12-07')], 21);
    expect(five.egogramDays).toBe(5);
    expect(egogramBarsReady(five)).toBe(true);
  });
});
describe('pattern thresholds', () => {
  it('no cards under 14 days', () => { expect(patternCards(demoCheckins.slice(0, 10))).toEqual([]); });
  it('cards capped at 3 with n shown', () => {
    const cards = patternCards(demoCheckins);
    expect(cards.length).toBeLessThanOrEqual(3);
    cards.forEach((c) => { expect(c.en).toMatch(/days/); expect(c.en).not.toMatch(/because|causes/i); });
  });
});
describe('csv export', () => {
  it('header + rows, escaped', () => {
    const csv = checkinsToCsv(demoCheckins);
    expect(csv.split('\n')).toHaveLength(22);
    expect(csv).toContain('games_hours');
  });
});

describe('insight correctness (QA P0)', () => {
  const mk = (date: string, over: Partial<DailyCheckin> = {}): DailyCheckin => ({
    schemaVersion: 1, date, timezone: 'Asia/Dhaka', sleepHours: 7, sleepQuality: null,
    mood: 6, anxietyAvg: 4, anxietyPeak: 6, anxietyNow: 3, panicCount: 0, episodes: [],
    caffeine: 'none', avoidance: null, approach: null, rumination: null, stress: null,
    timeStructuring: null, egogram: null, ...over,
  });
  const days = (n: number, over: (i: number) => Partial<DailyCheckin> = () => ({})) =>
    Array.from({ length: n }, (_, i) => mk(`2026-12-${String(i + 1).padStart(2, '0')}`, over(i)));

  it('duplicate dates do not inflate the 14-day threshold', () => {
    const dup = [...days(7), ...days(7)];
    expect(patternCards(dup)).toEqual([]);
  });
  it('next-day sleep pairing requires consecutive calendar days', () => {
    // Short sleep always followed by a GAP, then high anxiety: no sleep card.
    const gapped = days(20, (i) => i % 2 === 0
      ? { sleepHours: 5, anxietyAvg: 2 }
      : { sleepHours: 8, anxietyAvg: 9 })
      .filter((_, i) => i % 2 === 0 || i > 10);
    const cards = patternCards(gapped);
    // Any sleep card must be based only on truly consecutive pairs; with the
    // alternating pattern removed early, strength must not claim gap pairs.
    expect(cards.find((c) => c.id === 'sleep')?.nA ?? 0).toBeLessThanOrEqual(5);
  });
  it('caffeine card direction matches data (fewer, not more)', () => {
    const data = days(20, (i) => i < 10
      ? { caffeine: 'twoPlus' as const, panicCount: 0 }
      : { caffeine: 'none' as const, panicCount: i % 2 ? 1 : 0 });
    const card = patternCards(data).find((c) => c.id === 'caffeine');
    if (card) {
      expect(card.en).toMatch(/fewer/);
      expect(card.en).not.toMatch(/more of your/);
    }
  });
  it('csv guards formula injection in notes', () => {
    const csv = checkinsToCsv([mk('2026-12-01', { note: '=SUM(A1:A9)' })]);
    expect(csv).toContain("'=SUM(A1:A9)");
  });
});

describe('csv formula guard (check-in note cell)', () => {
  // Exact note cell (last column) of the first data row.
  const noteCell = (note: string) =>
    checkinsToCsv([{ ...demoCheckins[0], note }])
      .split('\n')[1]
      .split(',')
      .pop();
  it('guards a note starting with +', () => {
    expect(noteCell('+1+1')).toBe("'+1+1");
  });
  it('guards a note starting with -', () => {
    expect(noteCell('-1+1')).toBe("'-1+1");
  });
  it('guards a note starting with @', () => {
    expect(noteCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
  it('guards a note starting with a tab', () => {
    expect(noteCell('\tcmd')).toBe("'\tcmd");
  });
  it('guards a note starting with a carriage return', () => {
    // toContain: this checks the guard, whether or not the cell is quoted.
    expect(noteCell('\rcmd')).toContain("'\rcmd");
  });
  it('leaves normal text unchanged', () => {
    expect(noteCell('Slept well')).toBe('Slept well');
  });
  it('leaves formula characters in the middle of a note unchanged', () => {
    expect(noteCell('Bus=queue+wait-@late')).toBe('Bus=queue+wait-@late');
  });
});
