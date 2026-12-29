import { describe, expect, it } from 'vitest';
import { replySourceLabel } from './replySource';

describe('replySourceLabel', () => {
  it('labels AI RAG replies clearly in EN and BN', () => {
    expect(replySourceLabel('rag-llm', 'friend', 'en')).toBe(
      'AI reply · app library',
    );
    expect(replySourceLabel('rag-llm', 'friend', 'bn')).toBe(
      'এআই উত্তর · অ্যাপ লাইব্রেরি',
    );
  });

  it('never lets an on-device fallback look like an AI reply', () => {
    expect(replySourceLabel('local', 'friend', 'en')).toBe('On-device reply');
    expect(replySourceLabel('rag-local', 'offline', 'en')).toBe(
      'On-device reply',
    );
    expect(replySourceLabel('fixed', 'offline', 'en')).toBe('On-device reply');
  });

  it('names fixed safety scripts as fixed, not AI', () => {
    for (const mode of ['crisis', 'medical', 'panic-guide'] as const) {
      expect(replySourceLabel('fixed', mode, 'en')).toBe('Fixed safety script');
      expect(replySourceLabel('fixed', mode, 'bn')).toBe(
        'নির্ধারিত নিরাপত্তা স্ক্রিপ্ট',
      );
    }
    expect(replySourceLabel(undefined, 'crisis', 'en')).toBe(
      'Fixed safety script',
    );
  });
});
