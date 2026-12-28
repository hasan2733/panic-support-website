import { describe, expect, it, vi } from 'vitest';
import {
  deriveSessionContext,
  fixBnRegister,
  isCopingPlanRequest,
  isRomanBangla,
  replyLanguageOk,
} from './turnEngine';
import { configureVoiceProviders, speakDynamic } from './voice';

describe('register / roman guards', () => {
  it('bare তুমি imperatives repaired and rejected pre-fix', () => {
    expect(replyLanguageOk('আপনি এখন বসো আর শ্বাস নাও।', 'bn')).toBe(false);
    expect(fixBnRegister('বসো, শ্বাস নাও, বলো।')).toBe('বসুন, শ্বাস নিন, বলুন।');
    expect(fixBnRegister('তোমরা এখানে থাকো।')).toContain('আপনারা');
    expect(fixBnRegister('আপনি এটা করবে।')).toContain('করবেন');
    expect(replyLanguageOk('আপনি Settings থেকে Bangla বেছে নিতে পারবেন, grounding ধাপও আছে।', 'bn')).toBe(true);
  });
  it('roman bangla detection', () => {
    expect(isRomanBangla('nijeke mere felbo')).toBe(true);
    expect(isRomanBangla('breathing e kaj hoy nai, upokar hoiche')).toBe(true);
    expect(isRomanBangla('I would like some chai please')).toBe(false);
    expect(replyLanguageOk('ami khub bhoy pacchi, shash nite parchina', 'en')).toBe(false);
  });
});

describe('CBT attribution', () => {
  const ctx = (text: string, history: { role: 'user' | 'assistant'; content: string }[] = []) =>
    deriveSessionContext({ text, history } as never);
  it('plain breathing + roman outcomes + elliptical + multi-strategy', () => {
    expect(ctx("Breathing didn't help me at all").tried).toContainEqual({ strategy: 'slow breathing', outcome: 'did-not-help' });
    const r = ctx('Breathing e kaj hoy nai. Cold water e ektu upokar hoiche.');
    expect(r.tried).toContainEqual({ strategy: 'slow breathing', outcome: 'did-not-help' });
    expect(r.tried).toContainEqual({ strategy: 'cold water on face or hands', outcome: 'helped' });
    expect(ctx('Grounding try korechilam').tried[0]?.outcome).toBe('unknown');
    const e = ctx("Cold water helped, slow breathing didn't.");
    expect(e.tried).toContainEqual({ strategy: 'slow breathing', outcome: 'did-not-help' });
    const m = ctx("Slow breathing and cold water didn't help");
    expect(m.tried).toHaveLength(2);
  });
  it('cross-turn anaphora prefers user-named step; recovery not labelled', () => {
    const c = ctx("It didn't help", [{ role: 'user', content: 'I tried cold water' }]);
    expect(c.tried).toContainEqual({ strategy: 'cold water on face or hands', outcome: 'did-not-help' });
    expect(ctx("I don't avoid the bus anymore").avoidance).toEqual([]);
    expect(ctx('আমার বুক ধড়ফড় করছে').sensations.length).toBeGreaterThan(0);
  });
  it('plan detection roman/bn', () => {
    expect(isCopingPlanRequest('একটা প্ল্যান দাও')).toBe(true);
    expect(isCopingPlanRequest('plan dao')).toBe(true);
    expect(isCopingPlanRequest('ei soptahe ki korbo')).toBe(true);
  });
});

describe('voice onlineOk gate', () => {
  it('crisis pace + opt-in + only online BN voice stays device-only', () => {
    configureVoiceProviders({ allowGoogleTranslate: true });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Online BN', lang: 'bn-BD', localService: false }],
      speak: vi.fn(), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    try {
      const crisis = speakDynamic('নিরাপদ না লাগলে কল করুন।', 'joya', 'bn', {}, 'crisis', { allowOnlineVoice: true });
      expect(crisis.outcome).toBe('no-bangla-voice');
      const low = speakDynamic('আমি পাশে আছি।', 'joya', 'bn', {}, 'normal', { allowOnlineVoice: true, lowData: true });
      expect(low.outcome).toBe('no-bangla-voice');
      const undef = speakDynamic('আমি পাশে আছি।', 'joya', 'bn', {}, 'normal', {});
      expect(undef.outcome).toBe('no-bangla-voice');
    } finally {
      vi.unstubAllGlobals();
      configureVoiceProviders({ allowGoogleTranslate: false });
    }
  });
});
