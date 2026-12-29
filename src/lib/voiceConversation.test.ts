import { describe, expect, it } from 'vitest';
import {
  initialVoiceConversationState,
  parseVoiceLangOverride,
  resolveRecognitionLang,
  voiceConversationReducer,
  type VoiceConversationState,
} from './voiceConversation';

const run = (
  events: Parameters<typeof voiceConversationReducer>[1][],
  from: VoiceConversationState = initialVoiceConversationState,
) => events.reduce(voiceConversationReducer, from);

describe('voiceConversationReducer (#344)', () => {
  it('walks idle -> listening -> thinking -> speaking -> idle', () => {
    let s = run([{ type: 'START_LISTEN' }]);
    expect(s.phase).toBe('listening');
    s = voiceConversationReducer(s, { type: 'SEND' });
    expect(s.phase).toBe('thinking');
    s = voiceConversationReducer(s, { type: 'REPLY_SPEAK', id: 'm1' });
    expect(s.phase).toBe('speaking');
    expect(s.speakingId).toBe('m1');
    s = voiceConversationReducer(s, {
      type: 'SPEAK_END',
      generation: s.generation,
    });
    expect(s.phase).toBe('idle');
    expect(s.speakingId).toBeNull();
  });

  it('returns to listening after speaking only in loop mode', () => {
    const loop = run([
      { type: 'SET_LOOP', loop: true },
      { type: 'SEND' },
      { type: 'REPLY_SPEAK', id: 'm1' },
    ]);
    const ended = voiceConversationReducer(loop, {
      type: 'SPEAK_END',
      generation: loop.generation,
    });
    expect(ended.phase).toBe('listening');
  });

  it('allows barge-in from speaking but not while thinking', () => {
    const speaking = run([{ type: 'REPLY_SPEAK', id: 'm1' }]);
    expect(
      voiceConversationReducer(speaking, { type: 'START_LISTEN' }).phase,
    ).toBe('listening');
    const thinking = run([{ type: 'SEND' }]);
    expect(voiceConversationReducer(thinking, { type: 'START_LISTEN' })).toBe(
      thinking,
    );
  });

  it('ignores stale-generation async events', () => {
    const speaking = run([{ type: 'REPLY_SPEAK', id: 'm1' }]);
    const barged = voiceConversationReducer(speaking, {
      type: 'START_LISTEN',
    });
    // The cancelled reply's late end must not end the new listen turn.
    expect(
      voiceConversationReducer(barged, {
        type: 'SPEAK_END',
        generation: speaking.generation,
      }),
    ).toBe(barged);
    expect(
      voiceConversationReducer(barged, {
        type: 'LISTEN_END',
        generation: speaking.generation,
      }),
    ).toBe(barged);
    expect(
      voiceConversationReducer(barged, {
        type: 'ERROR',
        generation: speaking.generation,
      }),
    ).toBe(barged);
  });

  it('settles in idle on stop, error, reset and listen end', () => {
    for (const from of [
      run([{ type: 'START_LISTEN' }]),
      run([{ type: 'SEND' }]),
      run([{ type: 'REPLY_SPEAK', id: 'm1' }]),
    ]) {
      expect(voiceConversationReducer(from, { type: 'STOP' }).phase).toBe(
        'idle',
      );
      expect(voiceConversationReducer(from, { type: 'ERROR' }).phase).toBe(
        'idle',
      );
      expect(voiceConversationReducer(from, { type: 'RESET' }).phase).toBe(
        'idle',
      );
    }
    const listening = run([{ type: 'START_LISTEN' }]);
    expect(
      voiceConversationReducer(listening, {
        type: 'LISTEN_END',
        generation: listening.generation,
      }).phase,
    ).toBe('idle');
  });
});

describe('recognition language (#344)', () => {
  it('follows the app language by default', () => {
    expect(resolveRecognitionLang('auto', 'bn')).toBe('bn-BD');
    expect(resolveRecognitionLang('auto', 'en')).toBe('en-US');
  });

  it('lets an explicit override win over the app language', () => {
    expect(resolveRecognitionLang('en-US', 'bn')).toBe('en-US');
    expect(resolveRecognitionLang('bn-BD', 'en')).toBe('bn-BD');
  });

  it('parses stored overrides safely', () => {
    expect(parseVoiceLangOverride('bn-BD')).toBe('bn-BD');
    expect(parseVoiceLangOverride('en-US')).toBe('en-US');
    expect(parseVoiceLangOverride('fr-FR')).toBe('auto');
    expect(parseVoiceLangOverride(null)).toBe('auto');
  });
});
