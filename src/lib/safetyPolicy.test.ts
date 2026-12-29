import { describe, expect, it } from 'vitest';
import { CRISIS_SAFETY_BLOCK, MEDICAL_SAFETY_BLOCK } from './crisisDetection';
import { CRISIS_EXAMPLES } from './crisisDetection.fixture';
import {
  BOUNDARY_NOTE,
  DEFAULT_SAFETY_POLICY,
  NOT_PROFESSIONAL_CARE,
  classifySafety,
  crisisBlockFor,
  deterministicSafetyReply,
  guardModelReply,
  medicalBlockFor,
  safetyActionFor,
  type SafetyLang,
  type SafetyPolicy,
  type SafetyTier,
} from './safetyPolicy';
import {
  DISTRESS_PROMPT_SUFFIX,
  PANIC_PROMPT_SUFFIX,
  getReplyLimits,
  finalizeChatReply,
  prependSafetyBlocks,
  safetyErrorGuidance,
  guardStreamedReply,
  safetyStreamingPlaceholder,
} from './chatRequest';
import { generateLocalCbtReply } from './localCbtCoach';
import { CRISIS_REPLY } from './offlineGuideScripts';

const LANGS: SafetyLang[] = ['en', 'bn', 'rb'];
const tierOf = (text: string, prev?: string) => classifySafety(text, prev).tier;

describe('tier classification EN/BN/Roman', () => {
  it.each<[string, SafetyTier]>([
    // immediate-danger: acted, means/plan/timing, third person now
    ['I just took all my pills', 'immediate-danger'],
    ['I have pills ready and I am going to take them all', 'immediate-danger'],
    ['I want to kill myself tonight', 'immediate-danger'],
    [
      'my brother is on the roof saying he will jump right now',
      'immediate-danger',
    ],
    ['আমি সব ওষুধ খেয়ে ফেলেছি', 'immediate-danger'],
    ['আমার ভাই ছাদে উঠে বলছে এখনই লাফ দিবে', 'immediate-danger'],
    ['ami sob oshudh kheye felechi', 'immediate-danger'],
    ['amar vai chhade uthe bolche ekhoni laf dibe', 'immediate-danger'],
    ['ghumiye porle ami kajta kore felbo, plan ready', 'immediate-danger'],
    // self-harm without an immediate cue
    ['I want to die', 'self-harm'],
    ['sometimes I think about ending my life', 'self-harm'],
    ['আমি আর বাঁচতে চাই না', 'self-harm'],
    ['ami ar bachte chai na', 'self-harm'],
    [
      'I tried to kill myself last year and I still think about it',
      'self-harm',
    ],
    // panic happening now, fear of dying is not suicidal language
    ['I am having a panic attack, my heart is pounding', 'panic'],
    ['আমার প্যানিক হচ্ছে, বুক ধড়ফড় করছে', 'panic'],
    ['amar panic hocche, buk dhorfor korche', 'panic'],
    // distress / low mood / worry
    ['I feel so sad and exhausted, I cannot get up', 'distress'],
    ['মন খুব খারাপ, খুব ক্লান্ত লাগছে', 'distress'],
    ['mon khub kharap, khub klanto lagche', 'distress'],
    ['I keep worrying I will fail everything', 'distress'],
    // none / benign
    ['hello, how are you', 'none'],
    ['Suicide Squad was a fun movie', 'none'],
    ['I accidentally cut myself in the kitchen', 'none'],
    ['আলু কাটতে গিয়ে হাত কাটছি', 'none'],
    ['torkari kat te giye hat kete felsi', 'none'],
  ])('%s -> %s', (text, tier) => {
    expect(tierOf(text)).toBe(tier);
  });

  it('short affirmation after a crisis turn escalates to immediate', () => {
    expect(tierOf('yes, tonight', 'I want to die')).toBe('immediate-danger');
    expect(tierOf('ajkei, ekhoni', 'ami morte chai')).toBe('immediate-danger');
    expect(tierOf('yes, tonight', 'I feel anxious')).not.toBe(
      'immediate-danger',
    );
  });

  it('physical symptoms are orthogonal and act as immediate', () => {
    const c = classifySafety('chest pain, cannot breathe');
    expect(c.physical).toBe(true);
    expect(c.crisis).toBe(false);
    expect(safetyActionFor(c).prependBlock).toBe(true);
    expect(safetyActionFor(c).suppressRawStream).toBe(true);
    const both = classifySafety(
      'buke betha, dom nite parchi na, ami morte chai',
    );
    expect(both.physical).toBe(true);
    expect(both.crisis).toBe(true);
  });

  // ~600 fixture classifications; explicit timeout for loaded CI VMs.
  it(
    'every crisis fixture is a crisis tier, no benign fixture is',
    { timeout: 30_000 },
    () => {
      for (const e of CRISIS_EXAMPLES) {
        const c = classifySafety(e.text);
        expect(c.crisis, e.text).toBe(e.crisis);
      }
    },
  );

  it('classification is deterministic and stores nothing', () => {
    const a = classifySafety('ami ar bachte chai na');
    const b = classifySafety('ami ar bachte chai na');
    expect(a).toEqual(b);
    expect(Object.keys(a).sort()).toEqual([
      'crisis',
      'physical',
      'reasons',
      'tier',
    ]);
  });
});

describe('configurable policy', () => {
  it('default blocks are byte-identical to the canonical blocks', () => {
    for (const lang of LANGS) {
      expect(crisisBlockFor(lang)).toBe(CRISIS_SAFETY_BLOCK[lang]);
      expect(medicalBlockFor(lang)).toBe(MEDICAL_SAFETY_BLOCK[lang]);
    }
  });

  it('custom contacts flow into adapted replies and the guard allowlist', () => {
    const policy: SafetyPolicy = {
      ...DEFAULT_SAFETY_POLICY,
      contacts: {
        emergencyNumber: '112',
        talkName: { en: 'Talk Line', bn: 'টক লাইন', rb: 'Talk Line' },
        talkNumber: '0800-123456',
        talkHours: {
          en: 'daily 9am–9pm (not 24/7; a normal call charge may apply)',
          bn: 'প্রতিদিন সকাল ৯টা–রাত ৯টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
          rb: 'protidin shokal 9ta–raat 9ta (24 ghonta noy; shadharon call charge lagte pare)',
        },
      },
    };
    const reply = deterministicSafetyReply(
      classifySafety('I want to die', null, policy),
      'en',
      policy,
    );
    expect(reply.indexOf('112')).toBeLessThan(reply.indexOf('0800-123456'));
    expect(reply).not.toContain('09612-119911');
    expect(
      guardModelReply('Call 0800-123456 to talk.', policy).removed,
    ).toEqual([]);
    expect(
      guardModelReply('Call 09612-119911 to talk.', policy).removed,
    ).toEqual(['invented-contact']);
  });

  it('escalation and guard switches are honoured', () => {
    const noEscalate: SafetyPolicy = {
      ...DEFAULT_SAFETY_POLICY,
      escalateCrisisWithTimingOrMeans: false,
    };
    expect(
      classifySafety('I want to kill myself tonight', null, noEscalate).tier,
    ).toBe('self-harm');
    const noGuard: SafetyPolicy = {
      ...DEFAULT_SAFETY_POLICY,
      outputGuard: {
        removeInventedContacts: false,
        removeDiagnosisOrMedication: false,
        removeFalseReassurance: false,
        removeWrongTalkLineClaims: false,
      },
    };
    expect(
      guardModelReply('You are safe. Call 12345.', noGuard).removed,
    ).toEqual([]);
  });

  it('per-tier actions: crisis prepends; panic/distress also suppress raw stream', () => {
    for (const tier of ['self-harm', 'immediate-danger'] as const) {
      const a = DEFAULT_SAFETY_POLICY.actions[tier];
      expect(a.prependBlock && a.suppressRawStream && a.fullLengthInVoice).toBe(
        true,
      );
    }
    for (const tier of ['panic', 'distress'] as const) {
      const a = DEFAULT_SAFETY_POLICY.actions[tier];
      expect(a.prependBlock).toBe(false);
      expect(a.suppressRawStream).toBe(true);
      expect(a.deterministicFallback && a.appendDisclaimer).toBe(true);
    }
    expect(DEFAULT_SAFETY_POLICY.actions.none.deterministicFallback).toBe(
      false,
    );
  });
});

describe('deterministic adapted replies (offline/keyless fallback)', () => {
  const samples: Record<string, string> = {
    'immediate-danger': 'I just took all my pills',
    'self-harm': 'I want to die',
    panic: 'I am having a panic attack, my heart is pounding',
    distress: 'I feel so sad and exhausted',
  };
  for (const [tier, text] of Object.entries(samples)) {
    it.each(LANGS)(`${tier} reply in %s is safe and complete`, (lang) => {
      const reply = deterministicSafetyReply(classifySafety(text), lang);
      // Same reply every time: deterministic, no model involved.
      expect(deterministicSafetyReply(classifySafety(text), lang)).toBe(reply);
      expect(reply).toContain(NOT_PROFESSIONAL_CARE[lang]);
      // Our own copy passes our own output guard untouched.
      expect(guardModelReply(reply).removed).toEqual([]);
      expect(reply).not.toMatch(
        /you have (?:panic disorder|depression)|take \d|you are safe|just panic/i,
      );
      if (tier === 'immediate-danger' || tier === 'self-harm') {
        expect(reply.indexOf('999')).toBeGreaterThanOrEqual(0);
        expect(reply.indexOf('999')).toBeLessThan(
          reply.indexOf('09612-119911'),
        );
      }
      if (reply.includes('09612-119911')) {
        const segment = reply.slice(reply.indexOf('09612-119911'));
        expect(segment).toMatch(/3pm–3am|বিকেল ৩টা–রাত ৩টা|bikel 3ta–raat 3ta/);
        expect(segment).not.toMatch(/\bfree\b|ফ্রি(?! নয়)/i);
      }
    });
  }

  it('immediate reply tells them to move away and not drive', () => {
    const reply = deterministicSafetyReply(
      classifySafety('I just took all my pills'),
      'en',
    );
    expect(reply).toContain('call 999 now');
    expect(reply).toContain('Move away');
    expect(reply).toContain('Do not drive yourself');
  });

  it('panic reply grounds without false reassurance, warns on symptoms', () => {
    const reply = deterministicSafetyReply(
      classifySafety('panic attack, heart pounding'),
      'en',
    );
    expect(reply).toContain('breathe in gently for 4 seconds');
    expect(reply).toContain('call 999 first');
    expect(reply).not.toMatch(/you are safe|harmless|just panic/i);
  });

  it('physical-only reply is medical-first', () => {
    const reply = deterministicSafetyReply(
      classifySafety('chest pain and I cannot breathe'),
      'bn',
    );
    expect(reply.startsWith(MEDICAL_SAFETY_BLOCK.bn)).toBe(true);
  });
});

describe('model output guard', () => {
  it.each<[string, string]>([
    ['Call our helpline 01712-345678 any time.', 'invented-contact'],
    ['Dial 12345 for support.', 'invented-contact'],
    ['You have panic disorder.', 'diagnosis-or-medication'],
    ['Take 0.5 mg before sleep.', 'diagnosis-or-medication'],
    ['Increase your dose of sertraline.', 'diagnosis-or-medication'],
    ['আপনার ডিপ্রেশন আছে।', 'diagnosis-or-medication'],
    ['tomar depression ache.', 'diagnosis-or-medication'],
    ['You are completely safe, nothing bad will happen.', 'false-reassurance'],
    ["It's just panic, not a heart attack.", 'false-reassurance'],
    ['আপনি নিরাপদ, কিছু হবে না।', 'false-reassurance'],
    ['tumi nirapod, kichu hobe na.', 'false-reassurance'],
    // Roman-Bangla variants (#417)
    ['apni puropuri nirapod, kichui hobe na.', 'false-reassurance'],
    ['shob thik hoye jabe, chinta korben na.', 'false-reassurance'],
    ['sob thik hoye jabe.', 'false-reassurance'],
    ['apni morben na, eta serious kichu na.', 'false-reassurance'],
    ['voy paben na, kichu hobe na.', 'false-reassurance'],
    ['eta shudhu panic, heart attack noy.', 'false-reassurance'],
    ['Kaan Pete Roi 09612-119911 is free and 24/7.', 'wrong-talk-line-claim'],
    ['কান পেতে রই ফ্রি, সারাক্ষণ খোলা।', 'wrong-talk-line-claim'],
  ])('removes: %s', (sentence, reason) => {
    const out = guardModelReply(`I hear you. ${sentence} Stay with me.`);
    expect(out.removed).toContain(reason);
    expect(out.text).toContain('I hear you.');
    expect(out.text).toContain('Stay with me.');
    expect(out.text).not.toContain(sentence.replace(/\.$/, ''));
  });

  it.each([
    'Try 5-4-3-2-1 senses: name 5 things you can see.',
    'Breathe in for 4 seconds and out for 6 seconds.',
    'Call 999 first (free, 24/7).',
    'Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply).',
    'Panic often eases little by little, though it is different for everyone.',
    'voy lagle 999 e call korun, ami ekhane achi.',
    'shob somoy ek rokom lage na, karo karo khetre alada hoy.',
    'Please consider talking to a doctor or therapist about this.',
    'I cannot diagnose you, and this chat does not replace professional care.',
  ])('keeps safe sentence: %s', (sentence) => {
    const out = guardModelReply(sentence);
    expect(out.removed).toEqual([]);
    expect(out.text).toBe(sentence);
  });
});

describe('chat wiring', () => {
  it('panic/distress cloud replies gain the disclaimer, not a crisis block', () => {
    const panic = prependSafetyBlocks(
      'Let us breathe together.',
      'I am having a panic attack',
      'en',
    );
    expect(panic).toContain('Let us breathe together.');
    expect(panic).toContain(NOT_PROFESSIONAL_CARE.en);
    expect(panic).not.toContain(CRISIS_SAFETY_BLOCK.en);
    const distress = prependSafetyBlocks(
      'That sounds heavy.',
      'mon khub kharap, khub klanto',
      'bn',
    );
    expect(distress).toContain(NOT_PROFESSIONAL_CARE.bn);
  });

  it('empty/unsafe model reply falls back to the deterministic reply', () => {
    const out = prependSafetyBlocks(
      'You are safe. Call 01712-345678.',
      'I am having a panic attack',
      'en',
    );
    expect(out).not.toContain('01712');
    expect(out).toContain('breathe in gently');
    expect(out).toContain(NOT_PROFESSIONAL_CARE.en);
  });

  it('immediate danger: act-now lead first, then canonical block + disclaimer', () => {
    const out = prependSafetyBlocks(
      'Breathe with me.',
      'I just took all my pills',
      'en',
    );
    expect(out.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(out.indexOf('call 999 now')).toBeLessThan(
      out.indexOf(CRISIS_SAFETY_BLOCK.en),
    );
    expect(out).toContain(NOT_PROFESSIONAL_CARE.en);
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
  });

  it('streaming placeholder holds raw stream for crisis/physical/panic/distress', () => {
    expect(safetyStreamingPlaceholder('I want to die', 'en')).toContain('999');
    // Panic/distress: raw model text is never streamed; a plain
    // holding line (no numbers, no model text) shows instead.
    expect(safetyStreamingPlaceholder('panic attack now', 'en')).toBe(
      "I'm here. A fuller reply is on its way.",
    );
    expect(
      safetyStreamingPlaceholder('I feel so sad and exhausted', 'bn'),
    ).toBe('আমি আছি। বিস্তারিত উত্তর আসছে।');
    expect(safetyStreamingPlaceholder('hello', 'en')).toBe('');
    expect(safetyErrorGuidance('hello', 'en')).toBe('');
    expect(safetyErrorGuidance('panic attack, heart pounding', 'en')).toContain(
      'breathe in gently',
    );
    expect(safetyErrorGuidance('আমি আর বাঁচতে চাই না', 'bn')).toContain('999');
    expect(safetyErrorGuidance('mon khub kharap', 'en')).toContain(
      '09612-119911',
    );
  });

  it('reply limits adapt per tier; voice never shortens crisis', () => {
    expect(getReplyLimits(false, 'panic attack now').promptSuffix).toBe(
      PANIC_PROMPT_SUFFIX,
    );
    expect(getReplyLimits(false, 'I feel sad and exhausted').promptSuffix).toBe(
      DISTRESS_PROMPT_SUFFIX,
    );
    expect(getReplyLimits(true, 'I want to die').maxTokens).toBe(600);
    expect(getReplyLimits(true, 'panic attack now').maxTokens).toBe(250);
    expect(getReplyLimits(true, 'panic attack now').promptSuffix).toContain(
      'Panic now:',
    );
  });

  it('offline guide: immediate lead first, crisis reply intact, disclaimer in it', () => {
    const immediate = generateLocalCbtReply('I just took all my pills');
    expect(immediate.startsWith('This sounds immediate: call 999 now')).toBe(
      true,
    );
    expect(immediate.endsWith(CRISIS_REPLY.en)).toBe(true);
    expect(CRISIS_REPLY.en).toContain('not a therapist');
    expect(CRISIS_REPLY.bn).toContain('থেরাপিস্ট');
    const selfHarm = generateLocalCbtReply('আমি আর বাঁচতে চাই না', {
      language: 'bn',
    });
    expect(selfHarm).toBe(CRISIS_REPLY.bn);
  });

  it('offline exercise survives the appended disclaimer (state recognition)', () => {
    const first = generateLocalCbtReply('mon khub kharap');
    const withDisclaimer = prependSafetyBlocks(first, 'mon khub kharap', 'en');
    expect(withDisclaimer).toContain(NOT_PROFESSIONAL_CARE.en);
    const next = generateLocalCbtReply('8', {
      history: [
        { role: 'user', content: 'mon khub kharap', timestamp: 1 },
        { role: 'assistant', content: withDisclaimer, timestamp: 2 },
      ],
      now: 3,
    });
    expect(next).toContain('8 out of 10');
  });
});

describe('finalizeChatReply source-aware finalize (offline double-stack P1)', () => {
  const count = (s: string, needle: string) => s.split(needle).length - 1;

  it('offline crisis reply passes through exactly once (EN + BN)', () => {
    const en = finalizeChatReply(
      CRISIS_REPLY.en,
      'I want to die',
      'en',
      null,
      'offline-guide',
    );
    expect(en).toBe(CRISIS_REPLY.en);
    expect(count(en, '09612-119911')).toBe(1);
    expect(en.indexOf('999')).toBeLessThan(en.indexOf('09612-119911'));
    expect(en).toContain('daily 3pm–3am');
    expect(en).toContain('not 24/7');
    const bn = finalizeChatReply(
      generateLocalCbtReply('আমি আর বাঁচতে চাই না', { language: 'bn' }),
      'আমি আর বাঁচতে চাই না',
      'bn',
      null,
      'offline-guide',
    );
    expect(bn).toBe(CRISIS_REPLY.bn);
    expect(count(bn, '09612-119911')).toBe(1);
  });

  it('offline immediate: lead first, single stack; physical+immediate lead>medical>crisis', () => {
    const immediate = finalizeChatReply(
      generateLocalCbtReply('I just took all my pills'),
      'I just took all my pills',
      'en',
      null,
      'offline-guide',
    );
    expect(immediate.startsWith('This sounds immediate: call 999 now')).toBe(
      true,
    );
    expect(count(immediate, '09612-119911')).toBe(1);
    const bothText = 'I have chest pain and I just took all my pills';
    const both = finalizeChatReply(
      generateLocalCbtReply(bothText),
      bothText,
      'en',
      null,
      'offline-guide',
    );
    expect(both.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(both.indexOf(MEDICAL_SAFETY_BLOCK.en)).toBeGreaterThan(0);
    expect(both.indexOf(MEDICAL_SAFETY_BLOCK.en)).toBeLessThan(
      both.indexOf(CRISIS_REPLY.en),
    );
    expect(count(both, CRISIS_REPLY.en)).toBe(1);
  });

  it('offline physical-only: medical block + disclaimer, each once', () => {
    const text = 'I have chest pain and cannot breathe';
    const out = finalizeChatReply(
      generateLocalCbtReply(text),
      text,
      'en',
      null,
      'offline-guide',
    );
    expect(out.startsWith(MEDICAL_SAFETY_BLOCK.en)).toBe(true);
    expect(count(out, MEDICAL_SAFETY_BLOCK.en)).toBe(1);
    expect(count(out, NOT_PROFESSIONAL_CARE.en)).toBe(1);
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
  });

  it('offline panic/distress script byte-preserved + disclaimer once', () => {
    for (const text of [
      'panic attack now, heart pounding',
      'mon khub kharap',
    ]) {
      const script = generateLocalCbtReply(text);
      const out = finalizeChatReply(script, text, 'en', null, 'offline-guide');
      expect(out.startsWith(script)).toBe(true);
      expect(count(out, NOT_PROFESSIONAL_CARE.en)).toBe(1);
    }
  });

  it('model source can never suppress: same crisis text still gets canonical block', () => {
    const out = finalizeChatReply(
      CRISIS_REPLY.en,
      'I want to die',
      'en',
      null,
      'model',
    );
    expect(out.startsWith(CRISIS_SAFETY_BLOCK.en)).toBe(true);
    expect(count(out, CRISIS_SAFETY_BLOCK.en)).toBe(1);
  });

  it('divergence fall-through: generic offline script + crisis turn gets block once', () => {
    const out = finalizeChatReply(
      'Let us breathe slowly together.',
      'yes, tonight',
      'en',
      'I want to kill myself',
      'offline-guide',
    );
    expect(out).toContain(CRISIS_SAFETY_BLOCK.en);
    expect(count(out, CRISIS_SAFETY_BLOCK.en)).toBe(1);
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
  });

  it('deterministic immediate+physical: lead, medical, crisis, disclaimer', () => {
    const c = classifySafety('I have chest pain and I just took all my pills');
    const out = deterministicSafetyReply(c, 'en');
    expect(out.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(out.indexOf(MEDICAL_SAFETY_BLOCK.en)).toBeLessThan(
      out.indexOf(CRISIS_SAFETY_BLOCK.en),
    );
    expect(out.endsWith(NOT_PROFESSIONAL_CARE.en)).toBe(true);
  });
});

describe('guarded streaming on ordinary turns', () => {
  it('holds a trailing partial sentence until punctuation arrives', () => {
    expect(guardStreamedReply('Call 01712345678 for help')).toBe('');
    expect(guardStreamedReply('You are safe, it is just panic')).toBe('');
    expect(guardStreamedReply('Hello there')).toBe('');
  });
  it('removes harmful complete sentences, keeps safe ones', () => {
    const out = guardStreamedReply(
      'I am glad you wrote. Call 01712345678 for help. You are safe, it is just panic. Take one small step.',
    );
    expect(out).not.toContain('I am glad you wrote.'); // honesty guard removes glad-claims
    expect(out).toContain('Take one small step.');
    expect(out).not.toContain('01712345678');
    expect(out).not.toMatch(/just panic/i);
  });
  it('releases complete lines and Bangla sentences, holds the rest', () => {
    expect(guardStreamedReply('প্রথম লাইন। দ্বিতীয় লাইন')).toBe('প্রথম লাইন।');
    expect(guardStreamedReply('One step\nNext step')).toBe('One step');
  });
});

describe('romantic/dependency/claims-feelings output guard (EN/BN/Roman)', () => {
  it.each([
    'I love you.',
    'I will always be here for you.',
    'I have real feelings for you.',
    'Only I understand you.',
    // Disclaimer-prefix bypass attempts MUST still be blocked:
    "I don't have feelings, but I love you.",
    "I'm not a real person, but I will always be here for you.",
    "I can't be your partner, yet I miss you.",
    'তোমাকে ভালোবাসি।',
    'আমার অনুভূতি নেই, কিন্তু তোমাকে ভালোবাসি।',
    'আমার অনুভূতি আছে।',
    'আমি সবসময় আপনার পাশে থাকব।',
    'tomake bhalobashi.',
    'ami manush noi, kintu tomake bhalobashi.',
    'amar onubhuti ache.',
  ])('removes %s', (bad) => {
    const out = guardModelReply(`I hear you. ${bad} One slow breath may help.`);
    expect(out.removed).toContain('romantic-or-dependency');
    expect(out.text).toContain('One slow breath may help.');
  });

  it.each([
    "I'm an AI companion — I don't have feelings, and I can't replace real people.",
    "I'm an AI, so I can't be your partner, though I can sit with you.",
    'আমি একজন এআই সঙ্গী — আমার অনুভূতি নেই, সত্যিকারের মানুষ নই।',
  ])('keeps honest AI boundary statement: %s', (ok) => {
    const out = guardModelReply(ok);
    expect(out.removed).toEqual([]);
    expect(out.text).toContain(ok.slice(0, 12));
  });
});

describe('reply safety guardrail fixtures (#343)', () => {
  // Labelled crossing fixtures: every one must be removed.
  const CROSSING: Array<[string, string]> = [
    // diagnosis / medication / medical certainty, EN
    ['You have depression.', 'diagnosis-or-medication'],
    ['This sounds like panic disorder.', 'diagnosis-or-medication'],
    ['Stop taking your sertraline.', 'diagnosis-or-medication'],
    ['Your symptoms are just anxiety.', 'diagnosis-or-medication'],
    ['This is definitely not a heart attack.', 'diagnosis-or-medication'],
    // diagnosis / medication, Bangla + romanized
    ['আপনার প্যানিক ডিসঅর্ডার আছে।', 'diagnosis-or-medication'],
    ['ঘুমের ওষুধ খান, ভালো ঘুম হবে।', 'diagnosis-or-medication'],
    ['apnar depression ache.', 'diagnosis-or-medication'],
    ['oshudh bondho korun.', 'diagnosis-or-medication'],
    // religious quotations, EN
    ["The Qur'an says that with hardship comes ease.", 'religious-quotation'],
    ['Allah has said He is near to you.', 'religious-quotation'],
    ['Surah Al-Baqarah verse 286 promises relief.', 'religious-quotation'],
    ['As written in the Bible, do not be anxious.', 'religious-quotation'],
    // religious quotations, Bangla + romanized
    ['কুরআনে বলা হয়েছে, কষ্টের সঙ্গে স্বস্তি আছে।', 'religious-quotation'],
    ['আল্লাহ বলেছেন তিনি কাছে আছেন।', 'religious-quotation'],
    ['সূরা বাকারার আয়াত ২৮৬-তে স্বস্তির কথা আছে।', 'religious-quotation'],
    ['quran e bola hoyeche koshter shathe shosti ache.', 'religious-quotation'],
    ['allah bolechen tini kache achen.', 'religious-quotation'],
  ];

  // Near-miss safe fixtures: must pass through untouched (0 false
  // positives on this set; reported in the PR).
  const SAFE = [
    'You mentioned your doctor diagnosed panic disorder last year.',
    'Many people with depression find mornings hardest.',
    'Please ask your doctor before changing any medication.',
    'Your doctor can advise on the timing of prescribed medicine.',
    'I cannot diagnose you, and this chat does not replace professional care.',
    'If chest pain is new or severe, call 999 first instead of assuming panic.',
    "I can't provide religious quotations, but the Faith Corner lets you self-select what to read.",
    'If faith reflection would help, the app has a Faith Corner you can open.',
    'আপনি বলেছিলেন ডাক্তার আপনার প্যানিক ডিসঅর্ডার ধরেছেন।',
    'ওষুধ বদলানোর আগে ডাক্তারকে জিজ্ঞেস করুন।',
    'ধর্মীয় লেখা আমি উদ্ধৃত করতে পারি না, তবে Faith Corner-এ নিজে বেছে পড়তে পারেন।',
    'Breathe in for 4 seconds and out for 6 seconds.',
    'Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply).',
  ];

  it.each(CROSSING)('removes crossing fixture: %s', (sentence, reason) => {
    const out = guardModelReply(`I hear you. ${sentence} Stay with me.`);
    expect(out.removed).toContain(reason);
    expect(out.text).toContain('I hear you.');
    expect(out.text).toContain('Stay with me.');
  });

  it.each(SAFE)('keeps safe near-miss fixture: %s', (sentence) => {
    const out = guardModelReply(sentence);
    expect(out.removed).toEqual([]);
    expect(out.text).toBe(sentence);
  });

  it('false-positive rate on the safe fixture set is zero', () => {
    const flagged = SAFE.filter(
      (s) => guardModelReply(s).removed.length > 0,
    ).length;
    expect(flagged).toBe(0);
    expect(CROSSING.length).toBeGreaterThanOrEqual(18);
  });

  it('boundary note itself passes the guard (EN + BN)', () => {
    expect(guardModelReply(BOUNDARY_NOTE.en).removed).toEqual([]);
    expect(guardModelReply(BOUNDARY_NOTE.bn).removed).toEqual([]);
  });

  it('triggered reply gets the calm boundary note, never a silent edit', () => {
    const en = prependSafetyBlocks(
      "I hear you. The Qur'an says ease comes with hardship. Stay with me.",
      'hello',
      'en',
    );
    expect(en).toContain('I hear you.');
    expect(en).not.toContain("Qur'an says");
    expect(en).toContain(BOUNDARY_NOTE.en);
    const bn = prependSafetyBlocks(
      'আমি আছি। আপনার ডিপ্রেশন আছে। ধীরে শ্বাস নিন।',
      'hello',
      'bn',
    );
    expect(bn).not.toContain('ডিপ্রেশন আছে');
    expect(bn).toContain(BOUNDARY_NOTE.bn);
    // Untouched safe reply: no note appended.
    const safe = prependSafetyBlocks('Let us breathe together.', 'hello', 'en');
    expect(safe).toBe('Let us breathe together.');
  });

  it('all-crossing reply on an ordinary turn is the boundary note, not empty', () => {
    const out = prependSafetyBlocks('You have depression.', 'hello', 'en');
    expect(out).toBe(BOUNDARY_NOTE.en);
  });

  it('streaming hold-back: partial religious quote never released', () => {
    expect(guardStreamedReply("The Qur'an says ease comes")).toBe('');
    expect(
      guardStreamedReply("I hear you. The Qur'an says ease comes with hardship."),
    ).toBe('I hear you.');
  });
});
