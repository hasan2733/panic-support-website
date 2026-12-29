import { describe, expect, it, vi } from 'vitest';
import {
  conversationalReplyText,
  deriveCbtStage,
  deriveSessionContext,
  detectReplyLanguage,
  fixBnRegister,
  isCopingPlanRequest,
  isRomanBangla,
  replyLanguageOk,
  replyTooSimilar,
  resuggestsBannedStep,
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

describe('reply language policy (mirror, sticky, preference)', () => {
  it('mirrors user language over UI, sticky on short turns', () => {
    expect(detectReplyLanguage({ text: 'amar khub bhoy lagche', language: 'en', history: [] })).toBe('rb');
    expect(detectReplyLanguage({ text: 'amar khub bhoy lagche', language: 'bn', history: [] })).toBe('rb');
    expect(detectReplyLanguage({ text: 'আমার খুব ভয় লাগছে', language: 'en', history: [] })).toBe('bn');
    expect(detectReplyLanguage({ text: 'I feel anxious today', language: 'bn', history: [] })).toBe('en');
    expect(detectReplyLanguage({ text: 'ok', language: 'en', history: [{ role: 'user', content: 'amar mon kharap' }] })).toBe('rb');
    expect(detectReplyLanguage({ text: 'tarpor?', language: 'bn', history: [{ role: 'user', content: 'I feel anxious today' }] })).toBe('en');
    expect(detectReplyLanguage({ text: 'amar bhoy lagche', language: 'en', history: [], replyLanguagePreference: 'bn' })).toBe('bn');
  });
  it('short Roman turns detected, English loanword sentence not', () => {
    for (const t of ['mon kharap', 'ghum ashe na', 'matha betha kore', 'buk dhorfor kore'])
      expect(isRomanBangla(t), t).toBe(true);
    expect(isRomanBangla('I would like some chai please')).toBe(false);
  });
  it('BN loanwords accepted, English tail and present-tense tumi rejected/fixed', () => {
    expect(replyLanguageOk('আপনি doctor বা hospital-এ গিয়ে exam নিয়ে কথা বলতে পারেন, phone-এও বলতে পারেন।', 'bn')).toBe(true);
    expect(replyLanguageOk('আপনি শান্ত থাকুন please call your doctor right now today', 'bn')).toBe(false);
    expect(fixBnRegister('আপনি এটা করছো, আপনি আছো তো?')).toContain('করছেন');
    expect(replyLanguageOk('আপনি এটা করছো।', 'bn')).toBe(false);
    expect(replyLanguageOk('Apni ekhon boshun, ami pashe achi, kotha bolun.', 'rb')).toBe(true);
    expect(replyLanguageOk('Tumi ekhon bosho, tomar pashe achi.', 'rb')).toBe(false);
  });
  it('CBT stages and conversational shapes', () => {
    const base = { language: 'en' as const, companionName: 'Joya', history: [], faithChoice: null };
    expect(deriveCbtStage({ text: 'bus e uthlei mone hoy oggan hoye jabo, class miss kori', history: [] })).toBe('thought-check');
    expect(deriveCbtStage({ text: 'breathing e kaj hoy nai', history: [] })).toBe('review');
    expect(deriveCbtStage({ text: 'ajke ki korbo bujhtesi na', history: [] })).toBe('plan');
    expect(deriveCbtStage({ text: 'why does panic make my heart race?', history: [] })).toBe('info');
    const plan = conversationalReplyText({ ...base, text: 'ajke ki korbo' }, 'rb', 'plan');
    expect(plan).toContain('Ekhon:');
    expect(plan).toContain('Ei shoptahe:');
    const review = conversationalReplyText(
      { ...base, text: 'breathing e aro bhoy lage' }, 'rb', 'review',
      deriveSessionContext({ text: 'breathing e aro bhoy lage', history: [] } as never),
    );
    expect(review).toContain('ar bolbo na');
  });
  it('third-person and recovery clauses do not label the user', () => {
    const c = deriveSessionContext({ text: 'amar bhai er panic hoy, buk dhorfor kore', history: [] } as never);
    expect(c.sensations).toEqual([]);
    const c2 = deriveSessionContext({ text: 'ami ar pulse check kori na', history: [] } as never);
    expect(c2.safetyBehaviours).toEqual([]);
    const c3 = deriveSessionContext({ text: 'breathing e aro bhoy lage', history: [] } as never);
    expect(c3.tried).toContainEqual({ strategy: 'slow breathing', outcome: 'did-not-help' });
  });
  it('anti-repeat and banned-step checks', () => {
    expect(replyTooSimilar('Grounding names five things you can see now.', [
      { role: 'assistant', content: 'Grounding names five things you can see.' },
    ])).toBe(true);
    const ctx = deriveSessionContext({ text: "slow breathing didn't help", history: [] } as never);
    expect(resuggestsBannedStep('Try slow breathing again now.', ctx)).toBe(true);
    expect(resuggestsBannedStep('Slow breathing did not help, I will not suggest that again.', ctx)).toBe(false);
  });
});
