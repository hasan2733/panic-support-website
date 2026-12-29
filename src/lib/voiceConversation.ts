/**
 * Voice conversation turn-taking for chat (issue #344).
 *
 * A single explicit state machine replaces separate listening/speaking
 * booleans, so recognition and spoken replies can never overlap and
 * every error/timeout/unmount path settles in a defined state.
 * Pure and DOM-free: AIChat owns the browser speech objects and feeds
 * their callbacks in as events. Async callbacks carry the generation
 * they were created in; stale events (e.g. an utterance end arriving
 * after barge-in) are no-ops, mirroring the speech queue guard in
 * speech.ts. Free browser Web Speech APIs only — no paid service and
 * no companion voice engine import (bundle stays small).
 */

export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface VoiceConversationState {
  phase: VoicePhase;
  /** Message currently being read aloud, when phase is 'speaking'. */
  speakingId: string | null;
  /** Bumped on every turn change; async callbacks must match it. */
  generation: number;
  /**
   * Conversation loop: after a spoken reply ends, return to listening.
   * Only ever true when the user explicitly opted into auto-send
   * conversation mode; review-before-send stays the default.
   */
  loop: boolean;
}

export type VoiceConversationEvent =
  | { type: 'START_LISTEN' }
  | { type: 'LISTEN_END'; generation: number }
  | { type: 'SEND' }
  | { type: 'REPLY_SPEAK'; id: string }
  | { type: 'SPEAK_END'; generation: number }
  | { type: 'STOP' }
  | { type: 'ERROR'; generation?: number }
  | { type: 'RESET' }
  | { type: 'SET_LOOP'; loop: boolean };

export const initialVoiceConversationState: VoiceConversationState = {
  phase: 'idle',
  speakingId: null,
  generation: 0,
  loop: false,
};

export function voiceConversationReducer(
  state: VoiceConversationState,
  event: VoiceConversationEvent,
): VoiceConversationState {
  switch (event.type) {
    case 'START_LISTEN':
      // Barge-in: starting to listen while a reply is spoken is the
      // point. While a reply is being generated (thinking) the mic
      // stays closed so turns cannot overlap.
      if (state.phase === 'listening' || state.phase === 'thinking')
        return state;
      return {
        ...state,
        phase: 'listening',
        speakingId: null,
        generation: state.generation + 1,
      };
    case 'LISTEN_END':
      if (event.generation !== state.generation) return state;
      if (state.phase !== 'listening') return state;
      return { ...state, phase: 'idle', speakingId: null };
    case 'SEND':
      return {
        ...state,
        phase: 'thinking',
        speakingId: null,
        generation: state.generation + 1,
      };
    case 'REPLY_SPEAK':
      return {
        ...state,
        phase: 'speaking',
        speakingId: event.id,
        generation: state.generation + 1,
      };
    case 'SPEAK_END': {
      if (event.generation !== state.generation) return state;
      if (state.phase !== 'speaking') return state;
      return {
        ...state,
        phase: state.loop ? 'listening' : 'idle',
        speakingId: null,
        generation: state.generation + 1,
      };
    }
    case 'STOP':
    case 'RESET':
      return {
        ...state,
        phase: 'idle',
        speakingId: null,
        generation: state.generation + 1,
      };
    case 'ERROR':
      if (
        event.generation !== undefined &&
        event.generation !== state.generation
      )
        return state;
      return {
        ...state,
        phase: 'idle',
        speakingId: null,
        generation: state.generation + 1,
      };
    case 'SET_LOOP':
      return { ...state, loop: event.loop };
  }
}

/** Recognition-language override: follow the app, or pin EN/Bangla. */
export type VoiceLangOverride = 'auto' | 'en-US' | 'bn-BD';

export function parseVoiceLangOverride(
  value: string | null,
): VoiceLangOverride {
  return value === 'en-US' || value === 'bn-BD' ? value : 'auto';
}

/**
 * Recognition language follows the app language (EN/Bangla) unless the
 * user pinned an override. Never navigator.language, and never a
 * silent fallback to the other language: if the browser cannot
 * recognise the chosen language, the caller surfaces that honestly.
 */
export function resolveRecognitionLang(
  override: VoiceLangOverride,
  appLanguage: string,
): 'en-US' | 'bn-BD' {
  if (override !== 'auto') return override;
  return appLanguage === 'bn' ? 'bn-BD' : 'en-US';
}

export const VOICE_LANG_STORAGE_KEY = 'psw_voice_lang';
export const VOICE_AUTOSEND_STORAGE_KEY = 'psw_voice_autosend';
