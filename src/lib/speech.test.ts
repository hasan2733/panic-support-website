import { describe, expect, it, vi } from 'vitest';
import {
  MAX_UTTERANCE_CHARS,
  pickVoice,
  speakInSentences,
  splitSentences,
} from './speech';

describe('splitSentences', () => {
  it('splits English on . ! and ?', () => {
    expect(splitSentences('Hello there. How are you? I am fine!')).toEqual([
      'Hello there.',
      'How are you?',
      'I am fine!',
    ]);
  });

  it('splits Bangla on the danda and keeps ? and !', () => {
    expect(splitSentences('আমি ভালো আছি। তুমি কেমন আছো? ঠিক আছে!')).toEqual([
      'আমি ভালো আছি।',
      'তুমি কেমন আছো?',
      'ঠিক আছে!',
    ]);
  });

  it('splits mixed Bangla and English text', () => {
    expect(splitSentences('শ্বাস নিন। Breathe slowly. আপনি পারবেন।')).toEqual([
      'শ্বাস নিন।',
      'Breathe slowly.',
      'আপনি পারবেন।',
    ]);
  });

  it('keeps a trailing sentence that has no final punctuation', () => {
    expect(splitSentences('First one. And then the rest')).toEqual([
      'First one.',
      'And then the rest',
    ]);
  });

  it('does not split inside numbers or after common abbreviations', () => {
    expect(splitSentences('Breathe for 3.5 seconds. Dr. Khan agrees.')).toEqual(
      ['Breathe for 3.5 seconds.', 'Dr. Khan agrees.'],
    );
    expect(splitSentences('Use e.g. a slow count.')).toEqual([
      'Use e.g. a slow count.',
    ]);
  });

  it('does not treat a list number as a sentence', () => {
    expect(splitSentences('1. Breathe in\n2. Breathe out')).toEqual([
      '1. Breathe in',
      '2. Breathe out',
    ]);
  });

  it('keeps repeated punctuation and closing quotes with their sentence, and pauses at an ellipsis', () => {
    expect(splitSentences('Wait... what?! "Yes." (Really.) Done')).toEqual([
      'Wait...',
      'what?!',
      '"Yes."',
      '(Really.)',
      'Done',
    ]);
  });

  it('treats line breaks as boundaries and skips blank lines', () => {
    expect(splitSentences('Line one\nLine two.\n\nLine three')).toEqual([
      'Line one',
      'Line two.',
      'Line three',
    ]);
    expect(splitSentences('a\r\nb')).toEqual(['a', 'b']);
  });

  it('returns nothing for empty or punctuation-only text', () => {
    expect(splitSentences('')).toEqual([]);
    expect(splitSentences('   \n  ')).toEqual([]);
    expect(splitSentences('... !!! ।')).toEqual([]);
  });

  it('cuts a very long sentence at a comma or space', () => {
    const long = `${'word, '.repeat(80)}end.`;
    const parts = splitSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts)
      expect(part.length).toBeLessThanOrEqual(MAX_UTTERANCE_CHARS);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(
      long.replace(/\s+/g, ' ').trim(),
    );
  });

  it('cuts a very long run without spaces', () => {
    const parts = splitSentences('x'.repeat(MAX_UTTERANCE_CHARS * 2 + 5));
    expect(parts.length).toBe(3);
    expect(parts.join('')).toBe('x'.repeat(MAX_UTTERANCE_CHARS * 2 + 5));
  });
});

function fakeSynth() {
  const spoken: SpeechSynthesisUtterance[] = [];
  const calls: string[] = [];
  return {
    spoken,
    calls,
    cancel: vi.fn(() => calls.push('cancel')),
    speak: vi.fn((u: SpeechSynthesisUtterance) => {
      calls.push('speak');
      spoken.push(u);
    }),
  };
}

const makeUtterance = (text: string) => ({ text }) as SpeechSynthesisUtterance;

describe('speakInSentences', () => {
  it('cancels earlier speech first, then queues one utterance per sentence in order', () => {
    const synth = fakeSynth();
    const count = speakInSentences(synth, makeUtterance, 'One. Two! Three?', {
      onEnd: vi.fn(),
    });
    expect(count).toBe(3);
    expect(synth.calls).toEqual(['cancel', 'speak', 'speak', 'speak']);
    expect(synth.spoken.map((u) => u.text)).toEqual(['One.', 'Two!', 'Three?']);
    expect(synth.spoken.every((u) => u.rate === 0.95)).toBe(true);
  });

  it('calls onEnd only after every sentence has finished', () => {
    const synth = fakeSynth();
    const onEnd = vi.fn();
    speakInSentences(synth, makeUtterance, 'One. Two. Three.', { onEnd });
    synth.spoken[0].onend?.(new Event('end') as SpeechSynthesisEvent);
    synth.spoken[1].onend?.(new Event('end') as SpeechSynthesisEvent);
    expect(onEnd).not.toHaveBeenCalled();
    synth.spoken[2].onend?.(new Event('end') as SpeechSynthesisEvent);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps going when a middle sentence fails, and ends once all have settled', () => {
    const synth = fakeSynth();
    const onEnd = vi.fn();
    speakInSentences(synth, makeUtterance, 'One. Two. Three.', { onEnd });
    synth.spoken[0].onend?.(new Event('end') as SpeechSynthesisEvent);
    synth.spoken[1].onerror?.(new Event('error') as SpeechSynthesisErrorEvent);
    expect(onEnd).not.toHaveBeenCalled();
    synth.spoken[2].onend?.(new Event('end') as SpeechSynthesisEvent);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ends when the last sentence fails after the others finished', () => {
    const synth = fakeSynth();
    const onEnd = vi.fn();
    speakInSentences(synth, makeUtterance, 'One. Two.', { onEnd });
    synth.spoken[0].onend?.(new Event('end') as SpeechSynthesisEvent);
    synth.spoken[1].onerror?.(new Event('error') as SpeechSynthesisErrorEvent);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ignores late events from a queue that a newer one replaced', () => {
    const synth = fakeSynth();
    const first = vi.fn();
    const second = vi.fn();
    speakInSentences(synth, makeUtterance, 'One. Two.', { onEnd: first });
    const old = [...synth.spoken];
    speakInSentences(synth, makeUtterance, 'Three.', { onEnd: second });
    old.forEach((u) =>
      u.onerror?.(new Event('error') as SpeechSynthesisErrorEvent),
    );
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    synth.spoken[2].onend?.(new Event('end') as SpeechSynthesisEvent);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('uses the given rate', () => {
    const synth = fakeSynth();
    speakInSentences(synth, makeUtterance, 'One.', {
      rate: 1.2,
      onEnd: vi.fn(),
    });
    expect(synth.spoken[0].rate).toBe(1.2);
  });

  it('still cancels earlier speech but queues nothing for empty text', () => {
    const synth = fakeSynth();
    expect(
      speakInSentences(synth, makeUtterance, ' ', { onEnd: vi.fn() }),
    ).toBe(0);
    expect(synth.calls).toEqual(['cancel']);
  });
});

describe('pickVoice', () => {
  const voice = (lang: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
    ({
      lang,
      name: lang,
      default: false,
      localService: false,
      ...extra,
    }) as SpeechSynthesisVoice;

  it('prefers an exact bn-BD voice, then any Bangla voice', () => {
    const voices = [voice('en-US'), voice('bn-IN'), voice('bn-BD')];
    expect(pickVoice(voices, 'bn-BD')?.lang).toBe('bn-BD');
    expect(pickVoice(voices.slice(0, 2), 'bn-BD')?.lang).toBe('bn-IN');
  });

  it('picks an English voice for English and null when none matches', () => {
    expect(pickVoice([voice('bn-BD'), voice('en-GB')], 'en-US')?.lang).toBe(
      'en-GB',
    );
    expect(pickVoice([voice('en-US')], 'bn-BD')).toBeNull();
    expect(pickVoice([], 'bn-BD')).toBeNull();
  });

  it('sets lang and voice on every utterance', () => {
    const synth = fakeSynth();
    const bn = voice('bn-BD');
    speakInSentences(synth, makeUtterance, 'শ্বাস নিন। আপনি পারবেন।', {
      lang: 'bn-BD',
      voice: bn,
      onEnd: vi.fn(),
    });
    expect(synth.spoken).toHaveLength(2);
    expect(
      synth.spoken.every((u) => u.lang === 'bn-BD' && u.voice === bn),
    ).toBe(true);
  });
});
