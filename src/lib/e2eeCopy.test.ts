import { describe, expect, it } from 'vitest';
import { E2EE_COPY } from './e2eeCopy';

describe('E2EE safety copy', () => {
  it('keeps every message non-empty in English and Bangla', () => {
    for (const [key, copy] of Object.entries(E2EE_COPY)) {
      expect(copy.en.trim(), `${key} English copy`).not.toBe('');
      expect(copy.bn.trim(), `${key} Bangla copy`).not.toBe('');
    }
  });

  it('keeps emergency access and recovery limits explicit in both languages', () => {
    for (const key of ['locked', 'enableWarning'] as const) {
      expect(E2EE_COPY[key].en, `${key} English emergency access`).toContain(
        '999',
      );
      expect(E2EE_COPY[key].bn, `${key} Bangla emergency access`).toContain(
        '999',
      );
    }
    expect(E2EE_COPY.enableWarning.en).toMatch(/cannot be recovered/i);
    expect(E2EE_COPY.enableWarning.bn).toContain('ফিরে পাওয়া যাবে না');
  });
});
