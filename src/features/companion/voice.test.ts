// @ts-expect-error node builtins have no types in this project
import { existsSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCRIPT_LINES } from './scriptLibrary';
import {
  SCRIPT_AUDIO_GROUPS,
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
          expect(existsSync(join('public', url)), url).toBe(
            true,
          );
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

import { SPEECH_PACE_RATE, pickVoice, speakDynamic } from './voice';
import { vi } from 'vitest';
describe('voice picking scoring (VP-01..24)', () => {
  const CASES: [string, 'joya'|'joy', 'en'|'bn', {name:string;lang:string;localService?:boolean}[], string|null][] = [
  ["VP-01","joy","en",[{"name": "Google UK English Female", "lang": "en-GB"}, {"name": "Google UK English Male", "lang": "en-GB"}],"Google UK English Male"],
  ["VP-02","joya","en",[{"name": "Google UK English Male", "lang": "en-GB"}, {"name": "Google UK English Female", "lang": "en-GB"}],"Google UK English Female"],
  ["VP-03","joya","bn",[{"name": "Microsoft Tanishaa Online (Natural)", "lang": "bn-IN"}, {"name": "Microsoft Nabanita Online (Natural)", "lang": "bn-BD"}],"Microsoft Nabanita Online (Natural)"],
  ["VP-04","joy","bn",[{"name": "Microsoft Bashkar Online (Natural)", "lang": "bn-IN"}, {"name": "Microsoft Pradeep Online (Natural)", "lang": "bn-BD"}],"Microsoft Pradeep Online (Natural)"],
  ["VP-05","joya","bn",[{"name": "Google US English", "lang": "en-US"}, {"name": "Samantha", "lang": "en-US"}],null],
  ["VP-06","joy","en",[{"name": "Microsoft Nabanita Online (Natural)", "lang": "bn-BD"}],null],
  ["VP-07","joya","en",[{"name": "Microsoft Zira Desktop", "lang": "en-US"}, {"name": "Microsoft Aria Online (Natural)", "lang": "en-US"}],"Microsoft Aria Online (Natural)"],
  ["VP-08","joy","en",[{"name": "Microsoft David Desktop", "lang": "en-US"}, {"name": "Microsoft Andrew Online (Natural)", "lang": "en-US"}],"Microsoft Andrew Online (Natural)"],
  ["VP-09","joya","en",[{"name": "Daniel", "lang": "en-GB"}, {"name": "Samantha", "lang": "en-US"}],"Samantha"],
  ["VP-10","joy","en",[{"name": "Samantha", "lang": "en-US"}, {"name": "Daniel", "lang": "en-GB"}],"Daniel"],
  ["VP-11","joya","bn",[{"name": "\u09ac\u09be\u0982\u09b2\u09be", "lang": "bn_BD"}, {"name": "\u09ac\u09be\u0982\u09b2\u09be", "lang": "bn_IN"}],"bn_BD"],
  ["VP-12","joy","bn",[{"name": "Bengali", "lang": "bn-IN"}, {"name": "Bengali (Bangladesh)", "lang": "bn-BD"}],"Bengali (Bangladesh)"],
  ["VP-13","joya","bn",[{"name": "Microsoft Pradeep Online (Natural)", "lang": "bn-BD"}, {"name": "Microsoft Tanishaa Online (Natural)", "lang": "bn-IN"}],"Microsoft Tanishaa Online (Natural)"],
  ["VP-14","joy","bn",[{"name": "Microsoft Nabanita Online (Natural)", "lang": "bn-BD"}, {"name": "Microsoft Bashkar Online (Natural)", "lang": "bn-IN"}],"Microsoft Bashkar Online (Natural)"],
  ["VP-15","joya","en",[{"name": "Microsoft Maria Online (Natural)", "lang": "en-US"}, {"name": "Microsoft Zira Desktop", "lang": "en-US"}],"Microsoft Zira Desktop"],
  ["VP-16","joya","en",[],null],
  ["VP-17","joy","en",[{"name": "Google US English", "lang": "en-US"}],"Google US English"],
  ["VP-18","joya","en",[{"name": "Karen", "lang": "en-AU"}, {"name": "Moira", "lang": "en-IE"}],"Karen"],
  ["VP-19","joy","en",[{"name": "Rishi", "lang": "en-IN"}, {"name": "Karen", "lang": "en-AU"}],"Rishi"],
  ["VP-20","joya","bn",[{"name": "Google \u09ac\u09be\u0982\u09b2\u09be", "lang": "bn-IN"}],"Google \u09ac\u09be\u0982\u09b2\u09be"],
  ["VP-21","joya","en",[{"name": "Microsoft Jenny Online (Natural)", "lang": "en-US"}, {"name": "Microsoft Aria Online (Natural)", "lang": "en-US"}],"Microsoft Jenny Online (Natural)"],
  ["VP-22","joy","en",[{"name": "Female Male Voice", "lang": "en-US"}, {"name": "Google US English", "lang": "en-US"}],"Google US English"],
  ["VP-23","joya","bn",[{"name": "Nabanita", "lang": "bn-BD", "localService": true}, {"name": "Microsoft Nabanita Online (Natural)", "lang": "bn-BD", "localService": false}],"Microsoft Nabanita Online (Natural)"],
  ["VP-24","joy","en",[{"name": "Microsoft Christopher Online (Natural)", "lang": "en-US"}, {"name": "Microsoft David Desktop", "lang": "en-US"}],"Microsoft Christopher Online (Natural)"]
  ];
  it('24/24: exact gender tokens, bn-BD>bn-IN, approved names, no fake language', () => {
    const failures: string[] = [];
    for (const [id, companion, lang, voices, expected] of CASES) {
      const picked = pickVoice(voices, companion, lang);
      const got = picked ? (expected?.startsWith('bn_') ? picked.lang : picked.name) : null;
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
      getVoices: () => [{ name: 'Microsoft Aria Online (Natural)', lang: 'en-US' }],
      speak: (u: { rate: number; onboundary?: (e: { charIndex: number }) => void }) => {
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
      expect(SPEECH_PACE_RATE['panic-guide']).toBeLessThan(SPEECH_PACE_RATE.greeting);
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
