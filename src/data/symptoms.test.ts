import { describe, expect, it } from 'vitest';
import { PANIC_SYMPTOM_ITEMS, PANIC_SYMPTOMS, symptomBn } from './symptoms';

describe('shared panic symptom list', () => {
  it('keeps stored English values unique and translated', () => {
    const english = PANIC_SYMPTOM_ITEMS.map((item) => item.en);
    expect(new Set(english).size).toBe(english.length);
    for (const item of PANIC_SYMPTOM_ITEMS) {
      expect(item.en.trim(), 'English symptom must not be empty').not.toBe('');
      expect(item.bn.trim(), `${item.en} must have Bangla text`).not.toBe('');
      expect(symptomBn(item.en)).toBe(item.bn);
    }
  });

  it('keeps the stored list in item order and passes unknown values through', () => {
    expect(PANIC_SYMPTOMS).toEqual(PANIC_SYMPTOM_ITEMS.map((item) => item.en));
    expect(symptomBn('A symptom added by an older client')).toBe(
      'A symptom added by an older client',
    );
  });
});
