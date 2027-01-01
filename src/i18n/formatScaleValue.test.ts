import { describe, expect, it } from 'vitest';
import { formatScaleValue } from './format';

describe('formatScaleValue', () => {
  it('uses an English out-of-ten phrase', () => {
    expect(formatScaleValue(7, 10, 'en')).toBe('7 out of 10');
  });

  it('uses Bangla digits and wording', () => {
    expect(formatScaleValue(7, 10, 'bn')).toBe('১০-এর মধ্যে ৭');
  });
});
