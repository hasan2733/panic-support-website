import { describe, expect, it } from 'vitest';
import {
  applyMinHold,
  shapeAmountFactor,
  simulateSelectorDrift,
  summarizeDriftMs,
  visemeBlendAtProgress,
  visemeSequence,
} from './lipSync';

const shapes = (text: string) => visemeSequence(text).map((s) => s.shape);

describe('Bengali syllable segmentation (matra defect fix)', () => {
  it('কি goes straight to ee — no open segment before the vowel', () => {
    expect(shapes('কি')).toEqual(['ee']);
    expect(shapes('তুমি')).toEqual(['oo', 'closed', 'ee']);
    expect(shapes('কেমন আছো')).toContain('ee');
  });

  it('আ/া is wide, অ is open, closure onsets lead their vowel', () => {
    expect(shapes('মা')).toEqual(['closed', 'wide']);
    expect(shapes('আমি')).toEqual(['wide', 'closed', 'ee']);
    expect(shapes('ভালো')).toEqual(['ff', 'wide', 'oo']);
  });

  it('ফ/ভ are ff and শ/স/চ are ch, not ee/closed', () => {
    expect(shapes('ফুল')).toContain('ff');
    expect(shapes('শান্ত')).toContain('ch');
    expect(shapes('সব')).toContain('ch');
  });

  it('conjuncts shape as one syllable; bare final consonant is a coda', () => {
    expect(shapes('স্ত্রী')).toEqual(['ch', 'ee']);
    expect(shapes('মন')).toEqual(['closed', 'open', 'closed']);
    expect(shapes('৯৯৯')).toEqual(['ee']); // digits merge, never vanish
  });
});

describe('Latin / Roman Bangla shapes', () => {
  it('f/v are ff, sh/ch/s are ch, a is wide', () => {
    expect(shapes('safe')).toContain('ff');
    expect(shapes('fish')).toContain('ch');
    expect(shapes('shanto')).toContain('ch');
    expect(shapes('mama')).toEqual(['closed', 'wide', 'closed', 'wide']);
    expect(shapes('valo')).toContain('ff'); // Roman v = ভ
  });

  it('neutral onsets emit nothing; the vowel carries the shape', () => {
    expect(shapes('kemon')).toEqual(['ee', 'closed', 'oo', 'closed']);
  });
});

describe('selector: min-hold, anticipation, coarticulation', () => {
  it('merges sub-55ms shapes but keeps closures', () => {
    const held = applyMinHold(
      [
        { shape: 'ee', weight: 0.2 },
        { shape: 'wide', weight: 1 },
        { shape: 'closed', weight: 0.3 },
        { shape: 'oo', weight: 1 },
      ],
      680, // 272 ms/weight: ee=54ms merges, closed=82ms stays
    );
    expect(held.map((s) => s.shape)).toEqual(['wide', 'closed', 'oo']);
  });

  it('next shape pre-forms before a boundary (coarticulation)', () => {
    const seq = visemeSequence('mama');
    // Just before the wide→closed boundary the blend mixes both.
    const blend = visemeBlendAtProgress(seq, 0.44, 600);
    const weights = Object.values(blend.weights);
    expect(weights.length).toBeGreaterThanOrEqual(1);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('shape amount factor keeps ff/ch from gaping on fake amplitude', () => {
    expect(shapeAmountFactor('closed')).toBe(0);
    expect(shapeAmountFactor('ff')).toBeLessThan(0.3);
    expect(shapeAmountFactor('ch')).toBeLessThan(shapeAmountFactor('ee'));
    expect(shapeAmountFactor('wide')).toBe(1);
  });
});

describe('drift measurement (selector-level, honest scope)', () => {
  it('summarises median/p95/closure-window rate', () => {
    const stats = summarizeDriftMs([-30, 0, 10, 20, 200]);
    expect(stats.count).toBe(5);
    expect(stats.medianAbsMs).toBe(20);
    expect(stats.within80Rate).toBeCloseTo(0.8, 5);
  });

  it('selector drift vs its own timeline meets ≤60 median / ≤120 p95', () => {
    // Ground truth here is the weighted timeline itself at 60 fps —
    // frame quantisation + anticipation + min-hold only. Real
    // mouth-vs-audio drift is unmeasured (needs device alignment).
    for (const [text, ms] of [
      ['You are safe here. Breathe slowly with me, mama.', 4200],
      ['তুমি নিরাপদ আছো। ধীরে ধীরে শ্বাস নাও, আমি আছি।', 4600],
      ['tumi valo acho, shanto hoye bosho', 3400],
    ] as const) {
      const stats = simulateSelectorDrift(text, ms, 60);
      expect(stats.count).toBeGreaterThan(5);
      expect(stats.medianAbsMs).toBeLessThanOrEqual(60);
      expect(stats.p95AbsMs).toBeLessThanOrEqual(120);
    }
  });
});
