import { describe, expect, it } from 'vitest';
import { E2EE_COPY } from './e2eeCopy';

describe('E2EE copy parity (#826)', () => {
  it('provides non-empty English and Bangla text for every key', () => {
    for (const [key, copy] of Object.entries(E2EE_COPY)) {
      expect(copy.en.trim(), `${key} English copy`).not.toBe('');
      expect(copy.bn.trim(), `${key} Bangla copy`).not.toBe('');
    }
  });

  it('keeps emergency access and 999 in locked and warning copy', () => {
    for (const key of ['locked', 'enableWarning'] as const) {
      expect(E2EE_COPY[key].en, `${key} English copy`).toContain('999');
      expect(E2EE_COPY[key].bn, `${key} Bangla copy`).toContain('999');
    }
  });

  it('warns that losing both recovery secrets is unrecoverable', () => {
    expect(E2EE_COPY.enableWarning.en).toContain('cannot be recovered');
    expect(E2EE_COPY.enableWarning.bn).toContain('ফিরে পাওয়া যাবে না');
  });
});
