import { describe, expect, it } from 'vitest';
import {
  CHAT_MEMORY_MAX_CHARS,
  buildExtractiveChatSummary,
} from './chatMemory';
import type { ChatApiMessage } from './chatRequest';

const turn = (i: number, content: string): ChatApiMessage => ({
  role: i % 2 === 0 ? 'user' : 'assistant',
  content,
});

describe('buildExtractiveChatSummary', () => {
  it('returns empty while the conversation fits the recent window', () => {
    const stored = Array.from({ length: 12 }, (_, i) => turn(i, `m${i}`));
    expect(buildExtractiveChatSummary(stored)).toBe('');
  });

  it('keeps early context from older turns within the cap', () => {
    const stored = [
      turn(0, 'I am afraid of crowded buses since the incident'),
      turn(1, 'Slow breathing helped a little'),
      ...Array.from({ length: 20 }, (_, i) => turn(i + 2, `later ${i}`)),
    ];
    const summary = buildExtractiveChatSummary(stored);
    expect(summary).toContain('afraid of crowded buses');
    expect(summary).toContain('Slow breathing helped');
    expect(summary.length).toBeLessThanOrEqual(CHAT_MEMORY_MAX_CHARS);
  });

  it('keeps Bangla and mixed-language meaning without mangling', () => {
    const stored = [
      turn(
        0,
        'আমি ভিড়ের বাসে উঠতে ভয় পাই, breathing exercise একটু কাজ করেছে',
      ),
      turn(1, 'আপনি ধীরে শ্বাস নেওয়ার চেষ্টা করেছিলেন'),
      ...Array.from({ length: 16 }, (_, i) => turn(i + 2, `পরে ${i}`)),
    ];
    const summary = buildExtractiveChatSummary(stored);
    expect(summary).toContain('ভিড়ের বাসে উঠতে ভয় পাই');
    expect(summary).toContain('breathing exercise');
    expect(summary).toContain('ধীরে শ্বাস');
  });

  it('never modifies stored messages', () => {
    const stored = Array.from({ length: 30 }, (_, i) =>
      turn(i, `message ${i} ${'x'.repeat(300)}`),
    );
    const before = JSON.parse(JSON.stringify(stored));
    buildExtractiveChatSummary(stored);
    expect(stored).toEqual(before);
  });
});
