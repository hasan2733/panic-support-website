// @ts-expect-error node builtins have no types in this project
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCRIPT_LINES } from './scriptLibrary';
import {
  SCRIPT_AUDIO_GROUPS,
  SPEECH_CHUNK_PAUSE_MS,
  lineAudioUrl,
  scriptAudioGroup,
  scriptAudioUrl,
} from './voice';

describe('fixed script audio pack', () => {
  it('every audioId is in exactly one lazy group, 65 ids total', () => {
    const grouped = Object.values(SCRIPT_AUDIO_GROUPS).flat();
    expect(grouped).toHaveLength(65);
    expect(new Set(grouped).size).toBe(65);
    const lineIds = SCRIPT_LINES.flatMap((l) => (l.audioId ? [l.audioId] : []));
    expect(new Set(lineIds)).toEqual(new Set(grouped));
    for (const id of grouped) expect(scriptAudioGroup(id)).not.toBeNull();
  });

  it('builds per-line URLs for the chosen companion+language only', () => {
    expect(scriptAudioUrl('joya', 'bn', 'crisis_kaan')).toBe(
      '/companion/audio/joya/bn/crisis_kaan.mp3',
    );
    expect(scriptAudioUrl('joy', 'en', 'guide_breathe_in')).toBe(
      '/companion/audio/joy/en/guide_breathe_in.mp3',
    );
    expect(scriptAudioUrl('joya', 'en', 'no_such_line')).toBeNull();
  });

  it('switch lines exist only for the named persona/language', () => {
    expect(scriptAudioUrl('joya', 'en', 'switch_to_joya')).not.toBeNull();
    expect(scriptAudioUrl('joy', 'en', 'switch_to_joya')).toBeNull();
    expect(scriptAudioUrl('joy', 'bn', 'switch_to_joy')).not.toBeNull();
    expect(scriptAudioUrl('joya', 'bn', 'switch_to_joy')).toBeNull();
    expect(scriptAudioUrl('joya', 'bn', 'switch_language_bn')).not.toBeNull();
    expect(scriptAudioUrl('joya', 'en', 'switch_language_bn')).toBeNull();
    expect(scriptAudioUrl('joy', 'en', 'switch_language_en')).not.toBeNull();
    expect(scriptAudioUrl('joy', 'bn', 'switch_language_en')).toBeNull();
  });

  it('every mapped MP3 file is present under public/companion/audio', () => {
    let files = 0;
    for (const line of SCRIPT_LINES) {
      for (const companion of ['joya', 'joy'] as const) {
        for (const lang of ['en', 'bn'] as const) {
          const url = lineAudioUrl(companion, lang, line);
          if (!url) continue;
          files += 1;
          expect(existsSync(join('public', url)), url).toBe(true);
        }
      }
    }
    expect(files).toBe(252);
  });

  it('Bangla captions use the আপনি register, never তুমি', () => {
    for (const line of SCRIPT_LINES) {
      expect(line.text.bn, line.id).not.toMatch(/তুমি|তোমার|তোমাকে/);
    }
  });

  it('crisis captions: 999 first, Kaan 09612-119911 daily 3pm-3am', () => {
    const first = SCRIPT_LINES.find((l) => l.id === 'crisis-999')!;
    expect(first.text.en).toContain('999');
    expect(first.text.bn).toContain('৯৯৯'); // display digit rule; phone stays Latin
    const kaan = SCRIPT_LINES.find((l) => l.id === 'crisis-kaan')!;
    expect(kaan.text.en).toContain('09612-119911');
    expect(kaan.text.en).toContain('every day');
    expect(kaan.text.bn).toContain('09612-119911');
    expect(kaan.text.bn).toContain('প্রতিদিন');
    const next = SCRIPT_LINES.find((l) => l.id === 'crisis-next-step')!;
    expect(next.text.en.indexOf('999')).toBeLessThan(
      next.text.en.indexOf('09612-119911'),
    );
  });
});

import {
  SPEECH_PACE_RATE,
  companionPitch,
  normalizeForSpeech,
  pickVoice,
  speakDynamic,
  speechPaceRate,
} from './voice';
import { vi } from 'vitest';
describe('voice picking scoring (VP-01..24)', () => {
  const CASES: [
    string,
    'joya' | 'joy',
    'en' | 'bn',
    { name: string; lang: string; localService?: boolean }[],
    string | null,
  ][] = [
    [
      'VP-01',
      'joy',
      'en',
      [
        { name: 'Google UK English Female', lang: 'en-GB' },
        { name: 'Google UK English Male', lang: 'en-GB' },
      ],
      'Google UK English Male',
    ],
    [
      'VP-02',
      'joya',
      'en',
      [
        { name: 'Google UK English Male', lang: 'en-GB' },
        { name: 'Google UK English Female', lang: 'en-GB' },
      ],
      'Google UK English Female',
    ],
    [
      'VP-03',
      'joya',
      'bn',
      [
        { name: 'Microsoft Tanishaa Online (Natural)', lang: 'bn-IN' },
        { name: 'Microsoft Nabanita Online (Natural)', lang: 'bn-BD' },
      ],
      'Microsoft Nabanita Online (Natural)',
    ],
    [
      'VP-04',
      'joy',
      'bn',
      [
        { name: 'Microsoft Bashkar Online (Natural)', lang: 'bn-IN' },
        { name: 'Microsoft Pradeep Online (Natural)', lang: 'bn-BD' },
      ],
      'Microsoft Pradeep Online (Natural)',
    ],
    [
      'VP-05',
      'joya',
      'bn',
      [
        { name: 'Google US English', lang: 'en-US' },
        { name: 'Samantha', lang: 'en-US' },
      ],
      null,
    ],
    [
      'VP-06',
      'joy',
      'en',
      [{ name: 'Microsoft Nabanita Online (Natural)', lang: 'bn-BD' }],
      null,
    ],
    [
      'VP-07',
      'joya',
      'en',
      [
        { name: 'Microsoft Zira Desktop', lang: 'en-US' },
        {
          name: 'Microsoft Aria Online (Natural)',
          lang: 'en-US',
          localService: true,
        },
      ],
      'Microsoft Aria Online (Natural)',
    ],
    [
      'VP-08',
      'joy',
      'en',
      [
        { name: 'Microsoft David Desktop', lang: 'en-US' },
        { name: 'Microsoft Andrew Online (Natural)', lang: 'en-US' },
      ],
      'Microsoft Andrew Online (Natural)',
    ],
    [
      'VP-09',
      'joya',
      'en',
      [
        { name: 'Daniel', lang: 'en-GB' },
        { name: 'Samantha', lang: 'en-US' },
      ],
      'Samantha',
    ],
    [
      'VP-10',
      'joy',
      'en',
      [
        { name: 'Samantha', lang: 'en-US' },
        { name: 'Daniel', lang: 'en-GB' },
      ],
      'Daniel',
    ],
    [
      'VP-11',
      'joya',
      'bn',
      [
        { name: '\u09ac\u09be\u0982\u09b2\u09be', lang: 'bn_BD' },
        { name: '\u09ac\u09be\u0982\u09b2\u09be', lang: 'bn_IN' },
      ],
      'bn_BD',
    ],
    [
      'VP-12',
      'joy',
      'bn',
      [
        { name: 'Bengali', lang: 'bn-IN' },
        { name: 'Bengali (Bangladesh)', lang: 'bn-BD' },
      ],
      'Bengali (Bangladesh)',
    ],
    [
      'VP-13',
      'joya',
      'bn',
      [
        { name: 'Microsoft Pradeep Online (Natural)', lang: 'bn-BD' },
        { name: 'Microsoft Tanishaa Online (Natural)', lang: 'bn-IN' },
      ],
      'Microsoft Tanishaa Online (Natural)',
    ],
    [
      'VP-14',
      'joy',
      'bn',
      [
        { name: 'Microsoft Nabanita Online (Natural)', lang: 'bn-BD' },
        { name: 'Microsoft Bashkar Online (Natural)', lang: 'bn-IN' },
      ],
      'Microsoft Bashkar Online (Natural)',
    ],
    [
      'VP-15',
      'joya',
      'en',
      [
        { name: 'Microsoft Maria Online (Natural)', lang: 'en-US' },
        { name: 'Microsoft Zira Desktop', lang: 'en-US' },
      ],
      'Microsoft Zira Desktop',
    ],
    ['VP-16', 'joya', 'en', [], null],
    [
      'VP-17',
      'joy',
      'en',
      [{ name: 'Google US English', lang: 'en-US' }],
      'Google US English',
    ],
    [
      'VP-18',
      'joya',
      'en',
      [
        { name: 'Karen', lang: 'en-AU' },
        { name: 'Moira', lang: 'en-IE' },
      ],
      'Karen',
    ],
    [
      'VP-19',
      'joy',
      'en',
      [
        { name: 'Rishi', lang: 'en-IN' },
        { name: 'Karen', lang: 'en-AU' },
      ],
      'Rishi',
    ],
    [
      'VP-20',
      'joya',
      'bn',
      [{ name: 'Google \u09ac\u09be\u0982\u09b2\u09be', lang: 'bn-IN' }],
      'Google \u09ac\u09be\u0982\u09b2\u09be',
    ],
    [
      'VP-21',
      'joya',
      'en',
      [
        { name: 'Microsoft Jenny Online (Natural)', lang: 'en-US' },
        { name: 'Microsoft Aria Online (Natural)', lang: 'en-US' },
      ],
      'Microsoft Jenny Online (Natural)',
    ],
    [
      'VP-22',
      'joy',
      'en',
      [
        { name: 'Female Male Voice', lang: 'en-US' },
        { name: 'Google US English', lang: 'en-US' },
      ],
      'Google US English',
    ],
    [
      'VP-23',
      'joya',
      'bn',
      [
        { name: 'Nabanita', lang: 'bn-BD', localService: true },
        {
          name: 'Microsoft Nabanita Online (Natural)',
          lang: 'bn-BD',
          localService: false,
        },
      ],
      'Microsoft Nabanita Online (Natural)',
    ],
    [
      'VP-24',
      'joy',
      'en',
      [
        { name: 'Microsoft Christopher Online (Natural)', lang: 'en-US' },
        { name: 'Microsoft David Desktop', lang: 'en-US' },
      ],
      'Microsoft Christopher Online (Natural)',
    ],
  ];
  it('24/24: exact gender tokens, bn-BD>bn-IN, approved names, no fake language', () => {
    const failures: string[] = [];
    for (const [id, companion, lang, voices, expected] of CASES) {
      const picked = pickVoice(voices, companion, lang);
      const got = picked
        ? expected?.startsWith('bn_')
          ? picked.lang
          : picked.name
        : null;
      if (got !== expected) failures.push(`${id}: got ${got} want ${expected}`);
    }
    expect(failures).toEqual([]);
  });

  it('applies pace rates and emits boundary progress + stop cleanup', () => {
    let captured: {
      rate: number;
      onboundary?: (e: { charIndex: number }) => void;
    } | null = null;
    const cancel = vi.fn();
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [
        {
          name: 'Microsoft Aria Online (Natural)',
          lang: 'en-US',
          localService: true,
        },
      ],
      speak: (u: {
        rate: number;
        onboundary?: (e: { charIndex: number }) => void;
      }) => {
        captured = u;
      },
      cancel,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        rate = 1;
        pitch = 1;
        lang = '';
        voice: unknown = null;
        constructor(public text: string) {}
      },
    );
    const progress: number[] = [];
    const amps: number[] = [];
    try {
      const { outcome, handle } = speakDynamic(
        'Take one slow breath.',
        'joya',
        'en',
        {
          onProgress: (p) => progress.push(p),
          onAmplitude: (a) => amps.push(a),
        },
        'panic-guide',
      );
      expect(outcome).toBe('speaking');
      expect(captured!.rate).toBe(SPEECH_PACE_RATE['panic-guide']);
      expect(SPEECH_PACE_RATE['panic-guide']).toBeLessThan(
        SPEECH_PACE_RATE.greeting,
      );
      expect(SPEECH_PACE_RATE.crisis).toBeLessThan(SPEECH_PACE_RATE.greeting);
      captured!.onboundary?.({ charIndex: 10 });
      expect(progress.some((p) => p > 0.4 && p < 0.6)).toBe(true);
      handle.stop();
      expect(cancel).toHaveBeenCalled();
      expect(amps[amps.length - 1]).toBe(0);
      expect(progress[progress.length - 1]).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

import {
  VadDetector,
  configureVoiceProviders,
  createStreamingSpeaker,
  detectVoiceCapability,
  googleTranslateTtsUrl,
  isApprovedNeuralVoice,
  isEdgeBrowser,
  planDynamicRoute,
  splitSentences,
} from './voice';

describe('provider routing (natural voice, honest fallback)', () => {
  it('device voice first; BN without device voice falls to Google, never English TTS', () => {
    const optIn = {
      edgeProxyUrl: null,
      azureProxyUrl: null,
      allowGoogleTranslate: true,
    };
    expect(
      planDynamicRoute({ lang: 'bn', hasDeviceVoice: true, config: optIn }),
    ).toEqual(['device', 'google-translate']);
    expect(
      planDynamicRoute({ lang: 'bn', hasDeviceVoice: false, config: optIn }),
    ).toEqual(['google-translate']);
    // Default is opt-in: no Google route without consent.
    expect(planDynamicRoute({ lang: 'bn', hasDeviceVoice: false })).toEqual([
      'none',
    ]);
    expect(
      planDynamicRoute({
        lang: 'bn',
        hasDeviceVoice: false,
        config: optIn,
        lowData: true,
      }),
    ).toEqual(['none']);
  });

  it('configured exact-voice proxies outrank Google; crisis never leaves device', () => {
    const config = {
      edgeProxyUrl: 'https://proxy.example/edge',
      azureProxyUrl: 'https://proxy.example/azure',
      allowGoogleTranslate: true,
    };
    expect(
      planDynamicRoute({ lang: 'bn', hasDeviceVoice: false, config }),
    ).toEqual(['edge-proxy', 'azure-proxy', 'google-translate']);
    expect(
      planDynamicRoute({
        lang: 'bn',
        hasDeviceVoice: false,
        pace: 'crisis',
        config,
      }),
    ).toEqual(['none']);
    expect(
      planDynamicRoute({
        lang: 'bn',
        hasDeviceVoice: true,
        pace: 'crisis',
        config,
      }),
    ).toEqual(['device']);
  });

  it('offline or Google disabled with no device voice = no route (caption only)', () => {
    expect(
      planDynamicRoute({ lang: 'bn', hasDeviceVoice: false, online: false }),
    ).toEqual(['none']);
    expect(
      planDynamicRoute({
        lang: 'bn',
        hasDeviceVoice: false,
        config: {
          edgeProxyUrl: null,
          azureProxyUrl: null,
          allowGoogleTranslate: false,
        },
      }),
    ).toEqual(['none']);
  });

  it('Edge native approved neural voices are detected', () => {
    const nabanita = {
      name: 'Microsoft Nabanita Online (Natural) - Bengali (Bangladesh)',
      lang: 'bn-BD',
    };
    expect(isApprovedNeuralVoice(nabanita, 'joya', 'bn')).toBe(true);
    expect(isApprovedNeuralVoice(nabanita, 'joy', 'bn')).toBe(false);
    expect(
      isApprovedNeuralVoice(
        { name: 'Microsoft David Desktop', lang: 'en-US' },
        'joy',
        'en',
      ),
    ).toBe(false);
    expect(
      isEdgeBrowser('Mozilla/5.0 Chrome/143 Safari/537.36 Edg/143.0'),
    ).toBe(true);
    expect(isEdgeBrowser('Mozilla/5.0 Chrome/143 Mobile Safari/537.36')).toBe(
      false,
    );
    const cap = detectVoiceCapability([nabanita], 'joya', 'bn', {
      userAgent: 'Edg/143.0',
      allowOnlineVoice: true,
    });
    expect(cap.approvedNeural).toBe(true);
    expect(cap.edgeBrowser).toBe(true);
    expect(cap.plan[0]).toBe('device');
    // Fail-closed: without explicit online consent an online-only
    // voice (localService not true) is not a device voice and no
    // cloud route is planned.
    const gated = detectVoiceCapability([nabanita], 'joya', 'bn', {
      userAgent: 'Edg/143.0',
    });
    expect(gated.deviceVoice).toBeNull();
    expect(gated.plan).toEqual(['none']);
    const crisis = detectVoiceCapability([nabanita], 'joya', 'bn', {
      allowOnlineVoice: true,
      pace: 'crisis',
    });
    expect(crisis.deviceVoice).toBeNull();
    expect(crisis.plan).toEqual(['none']);
  });

  it('google URL carries tl=bn and the exact chunk text', () => {
    const url = googleTranslateTtsUrl('আমি পাশে আছি।', 'bn');
    expect(url).toContain('tl=bn');
    expect(decodeURIComponent(url.split('&q=')[1])).toBe('আমি পাশে আছি।');
  });
});

describe('sentence chunking', () => {
  it('splits Bangla on danda and English on full stops', () => {
    expect(splitSentences('আমি পাশে আছি। ধীরে শ্বাস নিন।')).toEqual([
      'আমি পাশে আছি।',
      'ধীরে শ্বাস নিন।',
    ]);
    expect(splitSentences('I am here. Breathe slowly!')).toEqual([
      'I am here.',
      'Breathe slowly!',
    ]);
  });

  it('long sentences chunk under the limit without losing words', () => {
    const long = 'word '.repeat(80).trim() + '.';
    const chunks = splitSentences(long, 180);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(180);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(long);
  });

  it('does not mis-split abbreviations or decimals (lib/speech splitter)', () => {
    expect(
      splitSentences('Dr. Rahman said 3.5 minutes. Breathe slowly.'),
    ).toEqual(['Dr. Rahman said 3.5 minutes.', 'Breathe slowly.']);
  });
});

describe('spoken-text normalisation (voice intelligibility)', () => {
  it('strips markdown/emoji/URLs and expands এআই for Bangla TTS', () => {
    expect(
      normalizeForSpeech(
        '**আমি** আপনার এআই সঙ্গী 😊 https://example.com দেখুন।',
        'bn',
      ),
    ).toBe('আমি আপনার এ, আই, সঙ্গী দেখুন।');
  });

  it('speaks 999 and phone numbers digit by digit in Bangla', () => {
    expect(normalizeForSpeech('এখনই ৯৯৯-এ কল করুন।', 'bn')).toBe(
      'এখনই নয় নয় নয় এ কল করুন।',
    );
    expect(
      normalizeForSpeech('কান পেতে রই: 09612-119911, বিকেল ৩টা।', 'bn'),
    ).toBe('কান পেতে রই: শূন্য নয় ছয় এক দুই, এক এক নয় নয় এক এক, বিকেল ৩টা।');
  });

  it('ellipsis/dash become breath pauses; AI expands in English', () => {
    expect(
      normalizeForSpeech(
        "I'm your AI companion... breathe in — and out.",
        'en',
      ),
    ).toBe("I'm your A, I, companion, breathe in, and out.");
  });

  it('plain sentences pass through unchanged (captions stay exact)', () => {
    expect(normalizeForSpeech('আমি আপনার পাশে আছি।', 'bn')).toBe(
      'আমি আপনার পাশে আছি।',
    );
    expect(normalizeForSpeech('I am here with you.', 'en')).toBe(
      'I am here with you.',
    );
  });

  it('BN pace slower, BN pitch flat 1.0, pauses 450/700ms', () => {
    expect(speechPaceRate('greeting', 'bn')).toBe(0.92);
    expect(speechPaceRate('normal', 'bn')).toBe(0.88);
    expect(speechPaceRate('greeting', 'en')).toBe(0.98);
    expect(speechPaceRate('panic-guide', 'bn')).toBe(0.82);
    expect(companionPitch('joya', 'bn')).toBe(1);
    expect(companionPitch('joy', 'bn')).toBe(1);
    expect(companionPitch('joy', 'en')).toBe(0.9);
    expect(SPEECH_CHUNK_PAUSE_MS.normal).toBe(450);
    expect(SPEECH_CHUNK_PAUSE_MS.greeting).toBe(450);
    expect(SPEECH_CHUNK_PAUSE_MS['panic-guide']).toBe(700);
  });
});

describe('VAD state machine', () => {
  it('speech-start once, silence-end after endpoint, blips ignored', () => {
    const events: string[] = [];
    const vad = new VadDetector({
      threshold: 0.02,
      silenceMs: 900,
      minSpeechMs: 180,
      onSpeechStart: () => events.push('start'),
      onSilenceEnd: () => events.push('end'),
    });
    expect(vad.feed(0.001, 0)).toBeNull();
    // confirmMs 220: sustained speech before barge-in fires.
    expect(vad.feed(0.1, 100)).toBeNull();
    expect(vad.feed(0.1, 400)).toBe('speech-start');
    expect(vad.feed(0.001, 800)).toBeNull();
    expect(vad.feed(0.001, 1400)).toBe('silence-end');
    // 50ms blip: no barge-in, no turn endpoint.
    expect(vad.feed(0.1, 2000)).toBeNull();
    expect(vad.feed(0.001, 3000)).toBeNull();
    expect(events).toEqual(['start', 'end']);
  });
});

describe('speakDynamic routing in a browser-like stub', () => {
  class FakeAudio {
    static instances: FakeAudio[] = [];
    preload = '';
    playbackRate = 1;
    preservesPitch = true;
    duration = 2;
    currentTime = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    paused = false;
    constructor(public src: string) {
      FakeAudio.instances.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {}
  }

  const stubBrowser = (
    voices: { name: string; lang: string; localService?: boolean }[],
  ) => {
    clearSpeechDedupe();
    configureVoiceProviders({ allowGoogleTranslate: true });
    const utterances: { text: string }[] = [];
    voices = voices.map((v) => ({ localService: true, ...v }));
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      speak: (u: { text: string }) => {
        utterances.push(u);
        (window.speechSynthesis as { speaking?: boolean }).speaking = true;
      },
      cancel: vi.fn(),
      resume: vi.fn(),
      paused: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        rate = 1;
        pitch = 1;
        lang = '';
        voice: unknown = null;
        onstart: unknown = null;
        onend: unknown = null;
        onerror: unknown = null;
        onboundary: unknown = null;
        constructor(public text: string) {}
      },
    );
    return utterances;
  };

  it('BN reply with only an English device voice speaks via Google BN, never the English voice', async () => {
    FakeAudio.instances = [];
    const utterances = stubBrowser([
      { name: 'Google US English', lang: 'en-US' },
    ]);
    try {
      const routes: string[] = [];
      const { outcome, plan } = speakDynamic(
        'আমি আপনার পাশে আছি।',
        'joya',
        'bn',
        { onRoute: (r) => routes.push(r) },
        'normal',
        { allowOnlineVoice: true },
      );
      expect(outcome).toBe('speaking');
      expect(plan).toEqual(['google-translate']);
      expect(utterances).toHaveLength(0);
      await vi.waitFor(() =>
        expect(FakeAudio.instances.length).toBeGreaterThan(0),
      );
      expect(FakeAudio.instances[0].src).toContain('tl=bn');
      expect(routes).toContain('google-translate');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('BN crisis pace with no Bangla voice does not go to cloud', () => {
    FakeAudio.instances = [];
    stubBrowser([{ name: 'Google US English', lang: 'en-US' }]);
    try {
      const { outcome, plan } = speakDynamic(
        'নিরাপদ না লাগলে ৯৯৯-এ কল করুন।',
        'joya',
        'bn',
        {},
        'crisis',
      );
      expect(outcome).toBe('no-bangla-voice');
      expect(plan).toEqual(['none']);
      expect(FakeAudio.instances).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('async empty voice list reports no-Bangla-voice, not a generic error', async () => {
    FakeAudio.instances = [];
    stubBrowser([]);
    try {
      const onNoVoice = vi.fn();
      const onError = vi.fn();
      speakDynamic('আমি পাশে আছি।', 'joy', 'bn', { onNoVoice, onError });
      await vi.waitFor(
        () => expect(onNoVoice).toHaveBeenCalledWith('no-bangla-voice'),
        { timeout: 2000 },
      );
      expect(onError).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('EN multi-sentence reply chunks into sequential utterances; stop cancels instantly', () => {
    const utterances = stubBrowser([
      {
        name: 'Microsoft Aria Online (Natural)',
        lang: 'en-US',
        localService: true,
      },
    ]);
    try {
      const { outcome, handle } = speakDynamic(
        'I am here with you. Breathe slowly.',
        'joya',
        'en',
      );
      expect(outcome).toBe('speaking');
      expect(utterances).toHaveLength(1);
      expect(utterances[0].text).toBe('I am here with you.');
      handle.stop();
      const synth = window.speechSynthesis as unknown as {
        cancel: ReturnType<typeof vi.fn>;
      };
      expect(synth.cancel).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Google audio error falls through to onError (caption stays)', async () => {
    FakeAudio.instances = [];
    stubBrowser([{ name: 'Google US English', lang: 'en-US' }]);
    try {
      const onError = vi.fn();
      const onEnd = vi.fn();
      speakDynamic(
        'আমি পাশে আছি।',
        'joya',
        'bn',
        { onError, onEnd },
        'normal',
        {
        allowOnlineVoice: true,
        },
      );
      await vi.waitFor(() => expect(FakeAudio.instances.length).toBe(1));
      // Google route: native speed, never time-stretched
      // (stretch smears consonants) or pitch-lowered; pace comes
      // from chunk pauses. (Joy never uses this female voice.)
      expect(FakeAudio.instances[0].playbackRate).toBe(1);
      expect(FakeAudio.instances[0].preservesPitch).toBe(true);
      FakeAudio.instances[0].onerror?.();
      expect(onError).toHaveBeenCalled();
      expect(onEnd).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('configured edge proxy is used with the exact approved voice name', async () => {
    FakeAudio.instances = [];
    stubBrowser([{ name: 'Google US English', lang: 'en-US' }]);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['x'], { type: 'audio/mpeg' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: () => 'blob:fake',
      revokeObjectURL: vi.fn(),
    });
    configureVoiceProviders({ edgeProxyUrl: 'https://proxy.example/tts' });
    try {
      const { plan } = speakDynamic(
        'আমি পাশে আছি।',
        'joy',
        'bn',
        {},
        'normal',
        { allowOnlineVoice: true },
      );
      expect(plan[0]).toBe('edge-proxy');
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      const body = JSON.parse(
        (fetchMock.mock.calls as unknown as [string, { body: string }][])[0][1]
          .body,
      );
      expect(body.voice).toBe('bn-BD-PradeepNeural');
      expect(body.text).toBe('আমি পাশে আছি।');
    } finally {
      configureVoiceProviders({ edgeProxyUrl: null });
      vi.unstubAllGlobals();
    }
  });

  it('streaming speaker speaks complete sentences as they arrive, stop = barge-in', () => {
    const utterances = stubBrowser([
      { name: 'Microsoft Andrew Online (Natural)', lang: 'en-US' },
    ]);
    try {
      const speaker = createStreamingSpeaker('joy', 'en');
      speaker.push('I am here with you. Breathe ');
      expect(utterances).toHaveLength(1);
      expect(utterances[0].text).toBe('I am here with you.');
      speaker.stop();
      expect(speaker.speaking).toBe(false);
      speaker.push('slowly.');
      expect(utterances).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

import {
  LIVE_MIC_CONSTRAINTS,
  clearSpeechDedupe,
  createSpeechOwner,
  deviceTtsCharsPerSecond,
  introSpeechKey,
  liveMicVadGate,
  playFixedLine,
  playScriptLine,
  resolveVoiceAutoOn,
  startLiveMic,
} from './voice';
import { afterEach } from 'vitest';

describe('voice auto-on, live mic, dedupe, disclosure (2026-12-29)', () => {
  class FakeAudio2 {
    static instances: FakeAudio2[] = [];
    preload = '';
    playbackRate = 1;
    preservesPitch = true;
    volume = 1;
    duration = 2;
    currentTime = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public src: string) {
      FakeAudio2.instances.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {}
    removeAttribute() {}
  }

  const stub = (
    voices: { name: string; lang: string; localService?: boolean }[],
    order?: string[],
  ) => {
    FakeAudio2.instances = [];
    clearSpeechDedupe();
    configureVoiceProviders({
      allowGoogleTranslate: true,
      edgeProxyUrl: null,
      azureProxyUrl: null,
    });
    const utterances: { text: string }[] = [];
    vi.stubGlobal('Audio', FakeAudio2);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      speak: (u: { text: string }) => {
        order?.push('speak');
        utterances.push(u);
        (window.speechSynthesis as { speaking?: boolean }).speaking = true;
      },
      cancel: vi.fn(),
      resume: vi.fn(),
      paused: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        rate = 1;
        pitch = 1;
        lang = '';
        voice: unknown = null;
        onstart: unknown = null;
        onend: unknown = null;
        onerror: unknown = null;
        onboundary: unknown = null;
        constructor(public text: string) {}
      },
    );
    return utterances;
  };

  afterEach(() => {
    configureVoiceProviders({
      allowGoogleTranslate: false,
      edgeProxyUrl: null,
      azureProxyUrl: null,
    });
    clearSpeechDedupe();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('firebase sends no-referrer (Google BN route 404s with a Referer) and allows translate media', () => {
    const firebase = readFileSync('firebase.json', 'utf8');
    expect(firebase).toContain('"value": "no-referrer"');
    expect(firebase).toContain('https://translate.google.com');
    expect(firebase).toContain('microphone=(self)');
  });

  it('auto-on: stored prefs never flipped; first-run choice is the consent', () => {
    expect(
      resolveVoiceAutoOn({
        storedPrefs: { muted: true, onlineVoice: false },
        choice: 'start-with-voice',
      }),
    ).toEqual({
      onlineVoice: false,
      muted: true,
      speakGreeting: false,
      consentRecorded: true,
    });
    expect(
      resolveVoiceAutoOn({ storedPrefs: null, choice: 'start-with-voice' }),
    ).toEqual({
      onlineVoice: true,
      muted: false,
      speakGreeting: true,
      consentRecorded: true,
    });
    expect(
      resolveVoiceAutoOn({ storedPrefs: null, choice: 'device-only' }),
    ).toEqual({
      onlineVoice: false,
      muted: false,
      speakGreeting: true,
      consentRecorded: true,
    });
    expect(resolveVoiceAutoOn({ storedPrefs: null, choice: null })).toEqual({
      onlineVoice: false,
      muted: false,
      speakGreeting: false,
      consentRecorded: false,
    });
  });

  it('pickVoice: consented natural online BN beats poor local; device-only pool is strict', () => {
    const voices = [
      {
        name: 'Microsoft Tanishaa Online (Natural)',
        lang: 'bn-IN',
        localService: false,
      },
      { name: 'Bengali Female', lang: 'bn-BD', localService: true },
    ];
    // Intelligibility over locale purity (A/B approved): with
    // online consent the natural bn-IN voice wins; without
    // consent the local bn-BD voice is the only pool.
    expect(
      pickVoice(voices, 'joya', 'bn', { allowOnlineVoice: true })?.lang,
    ).toBe('bn-IN');
    // At equal quality tier bn-BD still beats bn-IN.
    expect(
      pickVoice(
        [
          ...voices,
          {
            name: 'Microsoft Nabanita Online (Natural)',
            lang: 'bn-BD',
            localService: false,
          },
        ],
        'joya',
        'bn',
        { allowOnlineVoice: true },
      )?.name,
    ).toContain('Nabanita');
    expect(
      pickVoice(voices, 'joya', 'bn', { allowOnlineVoice: false })?.lang,
    ).toBe('bn-BD');
    expect(
      pickVoice([voices[0]], 'joya', 'bn', { allowOnlineVoice: false }),
    ).toBeNull();
    // localService undefined is not local (fail-closed).
    expect(
      pickVoice([{ name: 'Bengali', lang: 'bn-BD' }], 'joya', 'bn', {
        allowOnlineVoice: false,
      }),
    ).toBeNull();
  });

  it('VAD: candidate fires for ducking; two coughs cannot combine into barge-in', () => {
    const events: string[] = [];
    const vad = new VadDetector({
      threshold: 0.02,
      confirmMs: 400,
      onCandidate: () => events.push('candidate'),
      onSpeechStart: () => events.push('start'),
    });
    vad.feed(0.1, 0); // cough 1
    vad.feed(0.001, 200); // quiet gap >120ms resets candidate
    vad.feed(0.1, 600); // cough 2
    vad.feed(0.001, 800);
    expect(events).toEqual(['candidate', 'candidate']);
    // Sustained speech confirms; stricter live gate via updateOptions.
    vad.updateOptions(liveMicVadGate('speaking'));
    vad.feed(0.1, 1000);
    expect(vad.feed(0.1, 1300)).toBeNull(); // 300ms < 400ms confirm
    expect(vad.feed(0.1, 1450)).toBe('speech-start');
    expect(events).toContain('start');
  });

  it('speech owner: duplicate intro dropped, switch stops previous, stale seq guarded', () => {
    const owner = createSpeechOwner();
    const stops: string[] = [];
    const start = (label: string) => () => ({
      stop: () => stops.push(label),
    });
    const key1 = introSpeechKey('greeting', 'joya', 'en', 1);
    const first = owner.speak(key1, start('greeting'));
    const dup = owner.speak(key1, start('greeting-again'));
    expect(first.started).toBe(true);
    expect(dup.started).toBe(false);
    expect(stops).toEqual([]);
    const sw = owner.speak(
      introSpeechKey('switch-companion', 'joy', 'en', 2),
      start('switch'),
    );
    expect(sw.started).toBe(true);
    expect(stops).toEqual(['greeting']); // only the switch line audible
    expect(owner.isCurrent(first.seq)).toBe(false);
    expect(owner.isCurrent(sw.seq)).toBe(true);
    owner.stop();
    expect(stops).toEqual(['greeting', 'switch']);
    // Explicit stop clears dedupe so a restart can speak again.
    expect(owner.speak(key1, start('greeting')).started).toBe(true);
  });

  it('live mic constraints request AEC; speaking gate is stricter than listening', () => {
    const audio = LIVE_MIC_CONSTRAINTS.audio as MediaTrackConstraints;
    expect(audio.echoCancellation).toEqual({ ideal: true });
    expect(audio.autoGainControl).toEqual({ ideal: false });
    expect(liveMicVadGate('speaking').confirmMs).toBeGreaterThan(
      liveMicVadGate('listening').confirmMs,
    );
    expect(liveMicVadGate('thinking').threshold).toBeGreaterThan(
      liveMicVadGate('listening').threshold,
    );
  });

  it('live mic: permission denial maps to not-allowed, nothing held open', async () => {
    const onError = vi.fn();
    const handle = await startLiveMic(
      { onError },
      {
        getUserMedia: async () => {
          throw Object.assign(new Error('denied'), {
            name: 'NotAllowedError',
          });
        },
      },
    );
    expect(onError).toHaveBeenCalledWith('not-allowed');
    expect(handle.live).toBe(false);
  });

  it('live mic: no analyser = vad-unavailable and tracks released', async () => {
    const track = { stop: vi.fn(), getSettings: () => ({}) };
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
    } as unknown as MediaStream;
    const onError = vi.fn();
    // jsdom has no AudioContext unless a previous stub leaked one.
    vi.stubGlobal('AudioContext', undefined);
    const handle = await startLiveMic(
      { onError },
      { getUserMedia: async () => stream },
    );
    expect(onError).toHaveBeenCalledWith('vad-unavailable');
    expect(track.stop).toHaveBeenCalled();
    expect(handle.live).toBe(false);
  });

  it('live mic: session runs, mode switches gate, crisis stop releases mic', async () => {
    const track = {
      stop: vi.fn(),
      getSettings: () => ({ echoCancellation: true }),
    };
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
    } as unknown as MediaStream;
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running';
        resume = async () => undefined;
        close = async () => undefined;
        createMediaStreamSource = () => ({ connect: vi.fn() });
        createAnalyser = () => ({
          fftSize: 512,
          frequencyBinCount: 256,
          getByteTimeDomainData: (a: Uint8Array) => a.fill(128),
        });
      },
    );
    const states: boolean[] = [];
    const onSettings = vi.fn();
    const onStop = vi.fn();
    const handle = await startLiveMic(
      {
        onStateChange: (live) => states.push(live),
        onSettings,
        onStop,
      },
      { getUserMedia: async () => stream, sessionCapMs: 60_000 },
    );
    expect(handle.live).toBe(true);
    expect(onSettings).toHaveBeenCalledWith({ echoCancellation: true });
    handle.setMode('speaking');
    expect(handle.mode).toBe('speaking');
    handle.stop('crisis');
    expect(handle.live).toBe(false);
    expect(track.stop).toHaveBeenCalled();
    expect(states).toEqual([true, false]);
    expect(onStop).toHaveBeenCalledWith('crisis');
  });

  it('device-online route is disclosed before the utterance is spoken', () => {
    const order: string[] = [];
    stub(
      [
        {
          name: 'Microsoft Aria Online (Natural)',
          lang: 'en-US',
          localService: false,
        },
      ],
      order,
    );
    const { handle } = speakDynamic(
      'I am here with you.',
      'joya',
      'en',
      { onRoute: (r) => order.push(`route:${r}`) },
      'normal',
      { allowOnlineVoice: true },
    );
    expect(order).toEqual(['route:device-online', 'speak']);
    handle.stop();
  });

  it('crisis/low-data/default-off never construct a Google URL or use an online voice', () => {
    const utterances = stub([
      {
        name: 'Microsoft Nabanita Online (Natural)',
        lang: 'bn-BD',
        localService: false,
      },
    ]);
    const crisis = speakDynamic(
      'নিরাপদ না লাগলে ৯৯৯।',
      'joya',
      'bn',
      {},
      'crisis',
      {
        allowOnlineVoice: true,
      },
    );
    expect(crisis.outcome).toBe('no-bangla-voice');
    const lowData = speakDynamic('আমি পাশে আছি।', 'joya', 'bn', {}, 'normal', {
      allowOnlineVoice: true,
      lowData: true,
    });
    expect(lowData.outcome).toBe('no-bangla-voice');
    const defaultOff = speakDynamic('আমি পাশে আছি।', 'joya', 'bn');
    expect(defaultOff.outcome).toBe('no-bangla-voice');
    expect(FakeAudio2.instances).toHaveLength(0);
    expect(utterances).toHaveLength(0);
  });

  it('Google route disclosed before preload; preloaded chunk reused, ducking works', async () => {
    stub([{ name: 'Google US English', lang: 'en-US', localService: true }]);
    let instancesAtRoute = -1;
    const { handle } = speakDynamic(
      'আমি আপনার পাশে আছি। ধীরে শ্বাস নিন।',
      'joya',
      'bn',
      {
        onRoute: (r) => {
          if (r === 'google-translate')
            instancesAtRoute = FakeAudio2.instances.length;
        },
      },
      'normal',
      { allowOnlineVoice: true },
    );
    // Disclosure fired before preload/current Audio were created.
    expect(instancesAtRoute).toBe(0);
    await vi.waitFor(() => expect(FakeAudio2.instances.length).toBe(2));
    const [preloadedNext, current] = FakeAudio2.instances;
    expect(decodeURIComponent(preloadedNext.src.split('&q=')[1])).toContain(
      'ধীরে',
    );
    handle.setVolume?.(0.3);
    expect(current.volume).toBe(0.3);
    current.onended?.();
    // Chunk 2 plays the preloaded element: no third Audio, so the
    // chunk text was sent to Google exactly once.
    expect(FakeAudio2.instances).toHaveLength(2);
    handle.stop();
  });

  it('watchdog: device utterance that never starts falls through to Google', () => {
    vi.useFakeTimers();
    stub([
      { name: 'Microsoft Aria Desktop', lang: 'en-US', localService: true },
    ]);
    const { plan } = speakDynamic(
      'I am here with you.',
      'joya',
      'en',
      {},
      'normal',
      { allowOnlineVoice: true },
    );
    expect(plan).toEqual(['device', 'google-translate']);
    expect(FakeAudio2.instances).toHaveLength(0);
    vi.advanceTimersByTime(3001);
    expect(FakeAudio2.instances.length).toBeGreaterThan(0);
    expect(FakeAudio2.instances[0].src).toContain('tl=en');
  });

  it('duplicate switch/greeting speech dropped at engine; crisis never deduped', () => {
    stub([]);
    const switchLine = SCRIPT_LINES.find(
      (l) => l.audioId === 'switch_to_joya',
    )!;
    const a = playScriptLine('joya', 'en', switchLine);
    const b = playScriptLine('joya', 'en', switchLine);
    expect(FakeAudio2.instances).toHaveLength(1);
    expect(b.handle).toBe(a.handle);
    const g1 = playFixedLine('joy', 'en', 'greeting');
    const g2 = playFixedLine('joy', 'en', 'greeting');
    expect(g2).toBe(g1);
    const before = FakeAudio2.instances.length;
    playFixedLine('joy', 'en', 'crisis');
    playFixedLine('joy', 'en', 'crisis');
    expect(FakeAudio2.instances.length).toBe(before + 2);
    a.handle.stop();
    g1.stop();
  });

  it('streaming speaker passes consent opts through (online BN can speak)', async () => {
    stub([{ name: 'Google US English', lang: 'en-US', localService: true }]);
    const optOut = createStreamingSpeaker('joya', 'bn');
    optOut.push('আমি পাশে আছি।');
    expect(FakeAudio2.instances).toHaveLength(0);
    optOut.stop();
    const optIn = createStreamingSpeaker('joya', 'bn', {}, 'normal', {
      allowOnlineVoice: true,
    });
    optIn.push('আমি পাশে আছি।');
    await vi.waitFor(() => expect(FakeAudio2.instances.length).toBe(1));
    expect(FakeAudio2.instances[0].src).toContain('tl=bn');
    optIn.stop();
  });

  it('orders inter-sentence breath pauses calmly (panic-guide slowest)', () => {
    expect(SPEECH_CHUNK_PAUSE_MS['panic-guide']).toBeGreaterThan(
      SPEECH_CHUNK_PAUSE_MS.crisis,
    );
    expect(SPEECH_CHUNK_PAUSE_MS.crisis).toBeGreaterThanOrEqual(
      SPEECH_CHUNK_PAUSE_MS.gentle,
    );
    expect(SPEECH_CHUNK_PAUSE_MS.gentle).toBeGreaterThan(
      SPEECH_CHUNK_PAUSE_MS.normal,
    );
  });

  // Device TTS on many Android/iOS engines never fires
  // onboundary; progress must still move (mouth-timer estimate),
  // capped and monotonic, with real boundaries re-anchoring it.
  type FakeUtterance = {
    text: string;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onboundary: ((e: { charIndex: number }) => void) | null;
  };
  const asUtterances = (u: { text: string }[]) =>
    u as unknown as FakeUtterance[];
  const localEn = [
    {
      name: 'Microsoft Aria Online (Natural)',
      lang: 'en-US',
      localService: true,
    },
  ];
  const expectMonotonic = (values: number[]) => {
    for (let i = 1; i < values.length; i += 1) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
    }
  };

  it('device TTS with no boundary events still emits estimated progress', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    const amps: number[] = [];
    speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
      onAmplitude: (a) => amps.push(a),
    });
    expect(utterances).toHaveLength(1);
    (utterances[0] as { onstart?: () => void }).onstart?.();
    vi.advanceTimersByTime(500);
    // ~12 chars/sec at normal pace over a 21-char chunk.
    expect(progress.length).toBeGreaterThan(1);
    expect(progress[progress.length - 1]).toBeGreaterThan(0.2);
    expect(progress[progress.length - 1]).toBeLessThan(0.4);
    expect(amps.length).toBeGreaterThan(1); // mouth timer still drives amplitude
    vi.advanceTimersByTime(500);
    expect(progress[progress.length - 1]).toBeGreaterThan(0.45);
    expectMonotonic(progress);
  });

  it('estimated progress caps at 0.98 of the chunk; only onend completes it', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    const onEnd = vi.fn();
    speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
      onEnd,
    });
    utterances[0].onstart?.();
    vi.advanceTimersByTime(5000); // well past the estimated duration
    expect(progress[progress.length - 1]).toBeCloseTo(0.98, 5);
    expect(Math.max(...progress)).toBeLessThanOrEqual(0.98);
    const atCap = progress.length;
    vi.advanceTimersByTime(1000);
    expect(progress).toHaveLength(atCap); // no repeated capped emissions
    utterances[0].onboundary?.({ charIndex: 21 }); // even a final boundary caps
    expect(progress[progress.length - 1]).toBeLessThanOrEqual(0.98);
    utterances[0].onend?.();
    expect(progress[progress.length - 1]).toBe(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expectMonotonic(progress);
  });

  it('a late boundary behind the estimate never regresses and slows growth', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
    });
    utterances[0].onstart?.();
    vi.advanceTimersByTime(1000);
    const estimated = progress[progress.length - 1];
    expect(estimated).toBeGreaterThan(0.5);
    // Real voice is only at char 5: hold, do not jump back.
    utterances[0].onboundary?.({ charIndex: 5 });
    expect(progress[progress.length - 1]).toBe(estimated);
    const heldCount = progress.length;
    vi.advanceTimersByTime(500);
    // Re-anchored at char 5 with a recalibrated slower pace, the
    // estimate has not caught back up yet: progress holds.
    expect(progress).toHaveLength(heldCount);
    vi.advanceTimersByTime(1500);
    expect(progress[progress.length - 1]).toBeGreaterThan(estimated);
    expectMonotonic(progress);
  });

  it('an ahead boundary jumps forward and the estimate continues from it', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
    });
    utterances[0].onstart?.();
    vi.advanceTimersByTime(200);
    expect(progress[progress.length - 1]).toBeLessThan(0.2);
    utterances[0].onboundary?.({ charIndex: Number.NaN });
    expect(progress.every(Number.isFinite)).toBe(true);
    utterances[0].onboundary?.({ charIndex: 15 });
    expect(progress[progress.length - 1]).toBeCloseTo(15 / 21, 5);
    vi.advanceTimersByTime(200);
    expect(progress[progress.length - 1]).toBeGreaterThan(15 / 21);
    expect(progress[progress.length - 1]).toBeLessThanOrEqual(0.98);
    expectMonotonic(progress);
  });

  it('a boundary before onstart is not reset by onstart', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
    });
    utterances[0].onboundary?.({ charIndex: 10 });
    expect(progress[progress.length - 1]).toBeCloseTo(10 / 21, 5);
    utterances[0].onstart?.();
    vi.advanceTimersByTime(500);
    expect(progress[progress.length - 1]).toBeGreaterThan(10 / 21);
    expectMonotonic(progress);
  });

  it('stop mid-estimate clears the timer; late boundary/onend cannot resurrect it', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    const amps: number[] = [];
    const onEnd = vi.fn();
    const { handle } = speakDynamic('Take one slow breath.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
      onAmplitude: (a) => amps.push(a),
      onEnd,
    });
    utterances[0].onstart?.();
    vi.advanceTimersByTime(500);
    expect(progress[progress.length - 1]).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBeLessThan(1);
    handle.stop(); // mute / barge-in / crisis path
    const synth = window.speechSynthesis as unknown as {
      cancel: ReturnType<typeof vi.fn>;
    };
    expect(synth.cancel).toHaveBeenCalled();
    expect(amps[amps.length - 1]).toBe(0);
    expect(progress[progress.length - 1]).toBe(1);
    const progressCount = progress.length;
    const ampCount = amps.length;
    vi.advanceTimersByTime(2000);
    utterances[0].onboundary?.({ charIndex: 3 });
    utterances[0].onend?.();
    expect(progress).toHaveLength(progressCount);
    expect(amps).toHaveLength(ampCount);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('multi-chunk device TTS: estimate crosses chunks monotonically to 1', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    const onEnd = vi.fn();
    speakDynamic('I am here with you. Breathe slowly now.', 'joya', 'en', {
      onProgress: (p) => progress.push(p),
      onEnd,
    });
    expect(utterances).toHaveLength(1);
    (utterances[0] as { onstart?: () => void }).onstart?.();
    vi.advanceTimersByTime(800);
    expect(progress[progress.length - 1]).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBeLessThan(0.5);
    utterances[0].onend?.();
    // Exact end of chunk 1 (19 of 39 joined chars), not yet 1.
    expect(progress[progress.length - 1]).toBeCloseTo(19 / 39, 5);
    vi.advanceTimersByTime(SPEECH_CHUNK_PAUSE_MS.normal);
    expect(utterances).toHaveLength(2);
    utterances[1].onstart?.();
    vi.advanceTimersByTime(500);
    expect(progress[progress.length - 1]).toBeGreaterThan(19 / 39);
    expect(progress[progress.length - 1]).toBeLessThan(1);
    utterances[1].onend?.();
    expect(progress[progress.length - 1]).toBe(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expectMonotonic(progress);
  });

  it('EN/BN calibration: Bangla starts slower, pace rate scales the estimate', () => {
    expect(deviceTtsCharsPerSecond('bn', 0.9)).toBeLessThan(
      deviceTtsCharsPerSecond('en', 0.9),
    );
    expect(
      deviceTtsCharsPerSecond('en', SPEECH_PACE_RATE['panic-guide']),
    ).toBeLessThan(deviceTtsCharsPerSecond('en', SPEECH_PACE_RATE.normal));
    expect(deviceTtsCharsPerSecond('en', 0.9)).toBeCloseTo(
      deviceTtsCharsPerSecond('en', 1) * 0.9,
      10,
    );
    // Behavioural: a Bangla device utterance with no boundaries moves too.
    vi.useFakeTimers();
    const utterances = asUtterances(
      stub([
        {
          name: 'Microsoft Nabanita Online (Natural)',
          lang: 'bn-BD',
          localService: true,
        },
      ]),
    );
    const progress: number[] = [];
    speakDynamic('আমি আপনার পাশে আছি, ধীরে শ্বাস নিন।', 'joya', 'bn', {
      onProgress: (p) => progress.push(p),
    });
    expect(utterances).toHaveLength(1);
    (utterances[0] as { onstart?: () => void }).onstart?.();
    vi.advanceTimersByTime(1000);
    expect(progress[progress.length - 1]).toBeGreaterThan(0.15);
    expect(progress[progress.length - 1]).toBeLessThan(0.5);
    expectMonotonic(progress);
  });

  it('no estimate before onstart; never-start watchdog still falls through', () => {
    vi.useFakeTimers();
    const utterances = asUtterances(stub(localEn));
    const progress: number[] = [];
    const { plan } = speakDynamic(
      'I am here with you.',
      'joya',
      'en',
      { onProgress: (p) => progress.push(p) },
      'normal',
      { allowOnlineVoice: true },
    );
    expect(plan).toEqual(['device', 'google-translate']);
    expect(utterances).toHaveLength(1);
    vi.advanceTimersByTime(1000); // queued/never started: no fake progress
    expect(progress).toEqual([]);
    vi.advanceTimersByTime(2001); // 3s start watchdog
    expect(FakeAudio2.instances.length).toBeGreaterThan(0);
    expect(FakeAudio2.instances[0].src).toContain('tl=en');
  });
});

import {
  assessDeviceVoiceQuality,
  cancelSpeechSynthesisSafely,
  playAudioUrl,
  sharedAudioElement,
  unlockVoice,
  voiceUnlocked,
} from './voice';

describe('Zone A voice production fix (2027-01-01)', () => {
  class FakeAudio3 {
    static instances: FakeAudio3[] = [];
    static playImpl: () => Promise<void> = () => Promise.resolve();
    preload = '';
    playbackRate = 1;
    preservesPitch = true;
    volume = 1;
    duration = 4;
    currentTime = 0;
    paused = true;
    src = '';
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onplaying: (() => void) | null = null;
    constructor(src = '') {
      this.src = src;
      FakeAudio3.instances.push(this);
    }
    play() {
      this.paused = false;
      return FakeAudio3.playImpl();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {
      this.src = '';
    }
  }

  const stubZoneA = (
    voices: { name: string; lang: string; localService?: boolean }[],
  ) => {
    FakeAudio3.instances = [];
    FakeAudio3.playImpl = () => Promise.resolve();
    clearSpeechDedupe();
    configureVoiceProviders({
      allowGoogleTranslate: true,
      edgeProxyUrl: null,
      azureProxyUrl: null,
      piperSynthesize: null,
    });
    const utterances: Record<string, unknown>[] = [];
    vi.stubGlobal('Audio', FakeAudio3);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      speak: (u: Record<string, unknown>) => {
        utterances.push(u);
        (window.speechSynthesis as { speaking?: boolean }).speaking = true;
      },
      cancel: vi.fn(),
      resume: vi.fn(),
      speaking: false,
      pending: false,
      paused: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        rate = 1;
        pitch = 1;
        lang = '';
        voice: unknown = null;
        onstart: unknown = null;
        onend: unknown = null;
        onerror: unknown = null;
        onboundary: unknown = null;
        constructor(public text: string) {}
      },
    );
    return utterances;
  };

  afterEach(() => {
    configureVoiceProviders({
      allowGoogleTranslate: false,
      edgeProxyUrl: null,
      azureProxyUrl: null,
      piperSynthesize: null,
    });
    clearSpeechDedupe();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('plan: Google never for Joy (BN or EN), never crisis; Piper only when installed', () => {
    const config = {
      edgeProxyUrl: null,
      azureProxyUrl: null,
      allowGoogleTranslate: true,
    };
    for (const lang of ['bn', 'en'] as const) {
      expect(
        planDynamicRoute({
          lang,
          companion: 'joy',
          hasDeviceVoice: false,
          config,
        }),
      ).toEqual(['none']);
      expect(
        planDynamicRoute({
          lang,
          companion: 'joya',
          hasDeviceVoice: false,
          config,
        }),
      ).toEqual(['google-translate']);
    }
    const piperConfig = {
      ...config,
      piperSynthesize: async (...args: unknown[]) => {
        void args;
        return new Blob(['x'], { type: 'audio/wav' });
      },
    };
    expect(
      planDynamicRoute({
        lang: 'bn',
        companion: 'joy',
        hasDeviceVoice: false,
        config: piperConfig,
      }),
    ).toEqual(['piper-local']);
    // Crisis: on-device Piper allowed, Google/proxies never.
    expect(
      planDynamicRoute({
        lang: 'bn',
        companion: 'joya',
        hasDeviceVoice: false,
        pace: 'crisis',
        config: piperConfig,
      }),
    ).toEqual(['piper-local']);
  });

  it('quality gate: poor device voice demoted behind Google/Piper, good voice first', () => {
    const poorBn = { name: 'Bengali', lang: 'bn-BD', localService: true };
    expect(assessDeviceVoiceQuality(poorBn, 'joya', 'bn')).toBe('poor');
    expect(
      assessDeviceVoiceQuality(
        {
          name: 'Microsoft Nabanita Online (Natural)',
          lang: 'bn-BD',
          localService: false,
        },
        'joya',
        'bn',
      ),
    ).toBe('approved');
    expect(
      assessDeviceVoiceQuality(
        { name: 'Microsoft David Desktop', lang: 'en-US', localService: true },
        'joya',
        'en',
      ),
    ).toBe('poor'); // wrong gender for Joya
    const config = {
      edgeProxyUrl: null,
      azureProxyUrl: null,
      allowGoogleTranslate: true,
    };
    expect(
      planDynamicRoute({
        lang: 'bn',
        companion: 'joya',
        hasDeviceVoice: true,
        deviceVoiceQuality: 'poor',
        config,
      }),
    ).toEqual(['google-translate', 'device']);
    expect(
      planDynamicRoute({
        lang: 'bn',
        companion: 'joya',
        hasDeviceVoice: true,
        deviceVoiceQuality: 'good',
        config,
      }),
    ).toEqual(['device', 'google-translate']);
    // Joy + poor BN device voice: device stays (no Google), caption fallback after.
    expect(
      planDynamicRoute({
        lang: 'bn',
        companion: 'joy',
        hasDeviceVoice: true,
        deviceVoiceQuality: 'poor',
        config,
      }),
    ).toEqual(['device']);
  });

  it('Joy BN dynamic with no device voice is caption-only, never Google audio', () => {
    stubZoneA([
      { name: 'Google US English', lang: 'en-US', localService: true },
    ]);
    const { outcome, plan } = speakDynamic(
      'আমি আপনার পাশে আছি।',
      'joy',
      'bn',
      {},
      'normal',
      { allowOnlineVoice: true },
    );
    expect(outcome).toBe('no-bangla-voice');
    expect(plan).toEqual(['none']);
    expect(FakeAudio3.instances).toHaveLength(0);
  });

  it('onStart fires only after play() resolves; rejection is error, never speaking', async () => {
    stubZoneA([]);
    let resolvePlay!: () => void;
    FakeAudio3.playImpl = () =>
      new Promise<void>((resolve) => {
        resolvePlay = resolve;
      });
    const onStart = vi.fn();
    const onError = vi.fn();
    const amps: number[] = [];
    playAudioUrl('/companion/audio/joya/en/greeting.mp3', {
      onStart,
      onError,
      onAmplitude: (a) => amps.push(a),
    });
    await Promise.resolve();
    expect(onStart).not.toHaveBeenCalled();
    expect(amps.filter((a) => a > 0)).toHaveLength(0);
    resolvePlay();
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(onError).not.toHaveBeenCalled();

    FakeAudio3.playImpl = () => Promise.reject(new Error('autoplay'));
    const onStart2 = vi.fn();
    const onError2 = vi.fn();
    playAudioUrl('/companion/audio/joy/en/greeting.mp3', {
      onStart: onStart2,
      onError: onError2,
    });
    await vi.waitFor(() => expect(onError2).toHaveBeenCalledTimes(1));
    expect(onStart2).not.toHaveBeenCalled();
  });

  it('fixed crisis MP3 failure falls back to device TTS of the exact words', async () => {
    const utterances = stubZoneA([
      {
        name: 'Microsoft Andrew Online (Natural)',
        lang: 'en-US',
        localService: true,
      },
    ]);
    const onError = vi.fn();
    const onEnd = vi.fn();
    playFixedLine('joy', 'en', 'crisis', { onError, onEnd });
    expect(FakeAudio3.instances).toHaveLength(1);
    FakeAudio3.instances[0].onerror?.();
    expect(utterances).toHaveLength(1);
    expect(String(utterances[0].text)).toContain('nine nine nine');
    expect(onError).not.toHaveBeenCalled();
    // Drive every chunk; onEnd fires exactly once at the end.
    for (let i = 0; i < 6 && onEnd.mock.calls.length === 0; i += 1) {
      (utterances[i].onend as () => void)?.();
      if (onEnd.mock.calls.length === 0)
        await vi.waitFor(() =>
          expect(utterances.length).toBeGreaterThan(i + 1),
        );
    }
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('canceled device utterance advances to the next route instead of wedging', async () => {
    const utterances = stubZoneA([
      {
        name: 'Microsoft Aria Online (Natural)',
        lang: 'en-US',
        localService: true,
      },
    ]);
    speakDynamic('I am here with you.', 'joya', 'en', {}, 'normal', {
      allowOnlineVoice: true,
    });
    expect(utterances).toHaveLength(1);
    (utterances[0].onerror as (e: { error: string }) => void)?.({
      error: 'canceled',
    });
    await vi.waitFor(() => expect(FakeAudio3.instances.length).toBe(1));
    expect(FakeAudio3.instances[0].src).toContain('tl=en');
  });

  it('speak after a cancel waits out the cooldown (Chrome cancel/speak race)', () => {
    vi.useFakeTimers();
    const utterances = stubZoneA([
      {
        name: 'Microsoft Aria Online (Natural)',
        lang: 'en-US',
        localService: true,
      },
    ]);
    // Idle cancel is a no-op and records nothing.
    expect(cancelSpeechSynthesisSafely()).toBe(false);
    // Stopping a known utterance force-cancels and starts cooldown.
    expect(cancelSpeechSynthesisSafely(true)).toBe(true);
    speakDynamic('I am here with you.', 'joya', 'en');
    expect(utterances).toHaveLength(0);
    vi.advanceTimersByTime(95);
    expect(utterances).toHaveLength(1);
  });

  it('Piper-local route speaks on-device when a synthesiser is installed', async () => {
    stubZoneA([
      { name: 'Google US English', lang: 'en-US', localService: true },
    ]);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: () => 'blob:piper',
      revokeObjectURL: vi.fn(),
    });
    const synthesize = vi.fn(
      async (...args: unknown[]) => {
        void args;
        return new Blob(['x'], { type: 'audio/wav' });
      },
    );
    configureVoiceProviders({ piperSynthesize: synthesize });
    const routes: string[] = [];
    const { outcome, plan } = speakDynamic(
      'আমি আপনার পাশে আছি।',
      'joy',
      'bn',
      { onRoute: (r) => routes.push(r) },
      'normal',
      { allowOnlineVoice: true },
    );
    expect(outcome).toBe('speaking');
    expect(plan).toEqual(['piper-local']);
    await vi.waitFor(() => expect(synthesize).toHaveBeenCalled());
    expect(synthesize.mock.calls[0][1]).toBe('joy');
    expect(routes).toContain('piper-local');
    expect(FakeAudio3.instances[0].src).toBe('blob:piper');
  });

  it('unlockVoice creates the shared element and lines reuse it (src swapped)', async () => {
    stubZoneA([]);
    unlockVoice();
    const shared = sharedAudioElement();
    expect(shared).not.toBeNull();
    await Promise.resolve();
    const before = FakeAudio3.instances.length;
    playAudioUrl('/companion/audio/joy/bn/greeting.mp3');
    // No new element: the gesture-unlocked one plays the line.
    expect(FakeAudio3.instances.length).toBe(before);
    expect((shared as unknown as FakeAudio3).src).toContain('joy/bn/greeting');
    playAudioUrl('/companion/audio/joya/bn/greeting.mp3');
    expect(FakeAudio3.instances.length).toBe(before);
    expect((shared as unknown as FakeAudio3).src).toContain('joya/bn/greeting');
  });

  it('same-gesture real playback marks sharedAudioUnlocked true when unlock clip is superseded', async () => {
    stubZoneA([]);
    let resolveReal!: () => void;
    let calls = 0;
    FakeAudio3.playImpl = () => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error('aborted by src swap'));
      return new Promise<void>((resolve) => {
        resolveReal = resolve;
      });
    };
    unlockVoice();
    playAudioUrl('/companion/audio/joya/bn/greeting.mp3');
    expect(voiceUnlocked()).toBe(false);
    resolveReal();
    await vi.waitFor(() => expect(voiceUnlocked()).toBe(true));
  });

  it('stopping or failing a greeting clears intro dedupe so immediate retry plays', async () => {
    stubZoneA([]);
    const plays = vi.fn(() => Promise.resolve());
    FakeAudio3.playImpl = plays;
    const h1 = playFixedLine('joya', 'en', 'greeting');
    const callsAfter1 = plays.mock.calls.length;
    h1.stop();
    playFixedLine('joya', 'en', 'greeting');
    expect(plays.mock.calls.length).toBe(callsAfter1 + 1);
  });

  it('pausing device TTS defers endWatchdog instead of canceling the utterance', () => {
    vi.useFakeTimers();
    const utterances = stubZoneA([
      { name: 'Zira', lang: 'en-US', localService: true },
    ]);
    const { handle } = speakDynamic('Breathe in slowly.', 'joya', 'en');
    expect(utterances).toHaveLength(1);
    (utterances[0] as { onstart?: () => void }).onstart?.();
    vi.advanceTimersByTime(600); // arm endWatchdog
    handle.pause?.();
    vi.advanceTimersByTime(20_000); // well past normal end watchdog
    // Still paused, never forcibly canceled by watchdog.
    expect(window.speechSynthesis.cancel).not.toHaveBeenCalled();
  });
});
