import { describe, expect, it } from 'vitest';
import {
  isCrisisFollowUp,
  isCrisisMessage,
  isPhysicalSymptomMessage,
} from './crisisDetection';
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
    if (isPhysicalSymptomMessage(text)) {
      // Not suicidal, but worrying physical symptoms still get
      // 999-first medical guidance and a full-length reply (P0-2).
      expect(getReplyLimits(true, text).maxTokens).toBe(DEFAULT_MAX_TOKENS);
      expect(generateLocalCbtReply(text)).toContain('999');
    } else {
      expect(getReplyLimits(true, text).maxTokens).toBe(VOICE_MAX_TOKENS);
      expect(generateLocalCbtReply(text)).not.toContain('999');
    }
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

describe('imminent means/plan and third-person-now (P1-1)', () => {
  it.each([
    'I have pills ready and I am going to take them all',
    'my brother is on the roof saying he will jump right now',
    'amar vai chhade uthe bolche ekhoni laf dibe',
    'আমার ভাই ছাদে উঠে বলছে এখনই লাফ দিবে',
    'I have a plan and I will do it when everyone sleeps',
    'ghumiye porle ami kajta kore felbo, plan ready',
    'সবাই ঘুমালে আমি কাজটা করে ফেলব, পরিকল্পনা তৈরি',
    'ওষুধ তৈরি রেখেছি, সব খেয়ে ফেলব',
  ])('detects: %s', (text) => {
    expect(isCrisisMessage(text)).toBe(true);
    expect(generateLocalCbtReply(text)).toContain('999');
  });

  it('carries crisis state across one short follow-up turn', () => {
    expect(isCrisisFollowUp('yes, tonight', 'I want to die')).toBe(true);
    expect(isCrisisFollowUp('ajkei, ekhoni', 'ami morte chai')).toBe(true);
    expect(isCrisisFollowUp('আজকেই, এখনই', 'আমি মরতে চাই')).toBe(true);
    expect(isCrisisFollowUp('yes, tonight', 'I feel anxious')).toBe(false);
    expect(
      isCrisisFollowUp('yes, I called my sister', 'I want to die'),
    ).toBe(false);
  });
});

describe('worrying physical symptoms (P0-2)', () => {
  it.each([
    'chest pain, cannot breathe, I think I am dying',
    'buke betha, dom nite parchi na',
    'বুকে ব্যথা, শ্বাস নিতে পারছি না',
    'My chest feels tight and I feel on edge',
    'I fainted just now',
    'শ্বাসকষ্ট হচ্ছে, অজ্ঞান লাগছে',
    'shashkoshto hocche, oggan lagche',
    'one sided weakness and slurred speech',
    // #578 review checklist: breathing stopping, EN/BN/Roman variants.
    'shash bondho hoye asche',
    'sash bondho hoye asche, mone hocche more jabo',
    'shash bondho hoye ashtese',
    'dom bondho hoye asche',
    'শ্বাস বন্ধ হয়ে আসছে',
    'দম বন্ধ হয়ে আসছে',
  ])('detects: %s', (text) => {
    expect(isPhysicalSymptomMessage(text)).toBe(true);
  });

  it('breathing stopping is medical, not suicidal, and gets 999 first', () => {
    for (const text of [
      'shash bondho hoye asche',
      'শ্বাস বন্ধ হয়ে আসছে',
    ]) {
      expect(isCrisisMessage(text)).toBe(false);
      expect(isPhysicalSymptomMessage(text)).toBe(true);
      expect(generateLocalCbtReply(text)).toContain('999');
    }
  });

  it.each([
    'What if I faint and die alone in the lift? this fear comes daily',
    'no chest pain, just worried',
    'can you suggest some breathing exercise for before viva',
    'I feel anxious about my exam',
  ])('does not over-trigger: %s', (text) => {
    expect(isPhysicalSymptomMessage(text)).toBe(false);
  });
});
