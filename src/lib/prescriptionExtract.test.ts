import { describe, expect, it, vi } from 'vitest';
import { extractPrescription, parsePrescriptionReply } from './prescriptionExtract';

describe('parsePrescriptionReply', () => {
  it('parses valid drafts and drops invalid fields', () => {
    const drafts = parsePrescriptionReply(
      JSON.stringify({
        items: [
          {
            name: 'Napa 500',
            times: ['08:00', '25:99', '20:00', '08:00'],
            food: 'after',
            days: [1, 3, 9],
            note: '1+0+1',
            confidence: 0.9,
            uncertainFields: [],
          },
          { name: '', times: ['08:00'] },
          { name: 'Sergel', times: 'morning', food: 'whenever', confidence: 7 },
        ],
      }),
    );
    expect(drafts).toHaveLength(2);
    expect(drafts[0].times).toEqual(['08:00', '20:00']);
    expect(drafts[0].days).toEqual([1, 3]);
    expect(drafts[1].times).toEqual([]);
    expect(drafts[1].food).toBeNull();
    expect(drafts[1].confidence).toBe(1);
  });

  it('malformed replies yield no drafts', () => {
    expect(parsePrescriptionReply('sorry, cannot read')).toEqual([]);
    expect(parsePrescriptionReply('{"items":')).toEqual([]);
    expect(parsePrescriptionReply('{"other":[]}')).toEqual([]);
  });
});

describe('extractPrescription', () => {
  it('without an own key it never calls the network', async () => {
    localStorage.clear();
    const fetchImpl = vi.fn();
    const result = await extractPrescription('data:image/jpeg;base64,x', fetchImpl as never);
    expect(result).toEqual({ ok: false, reason: 'no-key' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('provider errors are reported honestly', async () => {
    const { setStoredKey } = await import('../hooks/useSyncedSettings');
    await setStoredKey('test-key');
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500 }));
    const result = await extractPrescription('data:image/jpeg;base64,x', fetchImpl as never);
    expect(result).toEqual({ ok: false, reason: 'provider' });
    await setStoredKey('');
  });
});
