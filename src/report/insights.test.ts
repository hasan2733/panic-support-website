import { describe, expect, it } from 'vitest';
import { patternCards } from './insights';
import type { DailyCheckin } from './types';

const day = (i: number): DailyCheckin => {
  const high = i % 2 === 0;
  return {
    schemaVersion: 1,
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    timezone: 'Asia/Dhaka',
    sleepHours: 7,
    sleepQuality: null,
    mood: high ? 8 : 4,
    anxietyAvg: high ? 8 : 4,
    anxietyPeak: null,
    anxietyNow: null,
    panicCount: 0,
    episodes: [],
    caffeine: 'none',
    avoidance: null,
    approach: null,
    rumination: null,
    stress: null,
    timeStructuring: {
      wakingMinutes: 960,
      allocations: {
        withdrawal: 0,
        rituals: 0,
        pastimes: 0,
        activities: 0,
        games: high ? 240 : 30,
        intimacy: high ? 60 : 0,
      },
    },
    egogram: null,
  };
};

describe('pattern card BN non-causal parity', () => {
  it('games and intimacy cards carry the BN tend-to-go-together sentence', () => {
    const cards = patternCards(Array.from({ length: 20 }, (_, i) => day(i)));
    expect(cards.map((c) => c.id)).toEqual(
      expect.arrayContaining(['games', 'intimacy']),
    );
    for (const c of cards) {
      expect(c.en).toContain('tend to go together');
      expect(c.bn).toContain('একসঙ্গে যেতে দেখা যায়');
      expect(c.bn).toContain('কারণের প্রমাণ নয়');
    }
  });
});
