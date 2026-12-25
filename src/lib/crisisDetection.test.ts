import { describe, expect, it } from 'vitest';
import { isCrisisMessage } from './crisisDetection';
import { CRISIS_EXAMPLES, KNOWN_MISSES } from './crisisDetection.fixture';
import {
  CRISIS_PROMPT_SUFFIX,
  DEFAULT_MAX_TOKENS,
  getReplyLimits,
  VOICE_MAX_TOKENS,
} from './chatRequest';
import { generateLocalCbtReply } from './localCbtCoach';

const examples = (lang: string, crisis: boolean) =>
  CRISIS_EXAMPLES.filter((e) => e.lang === lang && e.crisis === crisis).map(
    (e) => e.text,
  );

describe.each([
  ['English', 'en'],
  ['Bangla script', 'bn'],
  ['romanized Bangla', 'rb'],
])('crisis detection in %s', (_name, lang) => {
  it.each(examples(lang, true))('gives full support for: %s', (text) => {
    expect(isCrisisMessage(text)).toBe(true);
    // Voice mode must not shorten the reply.
    expect(getReplyLimits(true, text)).toEqual({
      promptSuffix: CRISIS_PROMPT_SUFFIX,
      maxTokens: DEFAULT_MAX_TOKENS,
    });
    expect(generateLocalCbtReply(text)).toContain('999');
  });

  it.each(examples(lang, false))('does not react to: %s', (text) => {
    expect(isCrisisMessage(text)).toBe(false);
    expect(getReplyLimits(true, text).maxTokens).toBe(VOICE_MAX_TOKENS);
    expect(generateLocalCbtReply(text)).not.toContain('999');
  });
});

describe('crisis detection', () => {
  it('lists every known miss that is still missed', () => {
    // If this fails, a pattern now covers one: move it to CRISIS_EXAMPLES.
    expect(KNOWN_MISSES.filter((e) => isCrisisMessage(e.text))).toEqual([]);
  });

  it('checks the rest of a message after an everyday phrase or a quote', () => {
    expect(isCrisisMessage('Suicide Squad was fun but I want to die')).toBe(
      true,
    );
    expect(
      isCrisisMessage('the song "Yesterday" is on and I want to kill myself'),
    ).toBe(true);
    expect(isCrisisMessage('গরমে মরে যাচ্ছি, আর বাঁচতে চাই না')).toBe(true);
  });

  it('handles empty and very long messages', () => {
    expect(isCrisisMessage('')).toBe(false);
    const start = performance.now();
    expect(isCrisisMessage('ami bachte morte '.repeat(5000))).toBe(false);
    expect(isCrisisMessage(`${'আমি মরে '.repeat(5000)}. I want to die`)).toBe(
      true,
    );
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
