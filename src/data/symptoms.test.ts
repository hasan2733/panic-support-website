import { describe, expect, it } from 'vitest';
import { PANIC_SYMPTOM_ITEMS, PANIC_SYMPTOMS, symptomBn } from './symptoms';

describe('panic symptom data integrity (#824)', () => {
  it('keeps stored English values unique and display text non-empty', () => {
    const english = PANIC_SYMPTOM_ITEMS.map((item) => item.en);
    expect(english.every((value) => value.trim().length > 0)).toBe(true);
    expect(new Set(english).size).toBe(english.length);
    expect(PANIC_SYMPTOM_ITEMS.every((item) => item.bn.trim().length > 0)).toBe(
      true,
    );
  });

  it('translates known values and passes unknown stored values through', () => {
    for (const item of PANIC_SYMPTOM_ITEMS) {
      expect(symptomBn(item.en)).toBe(item.bn);
    }
    expect(symptomBn('A symptom from an older release')).toBe(
      'A symptom from an older release',
    );
  });

  it('keeps the stored list in the same order as the item list', () => {
    expect(PANIC_SYMPTOMS).toEqual(PANIC_SYMPTOM_ITEMS.map((item) => item.en));
  });
});
