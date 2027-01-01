import { describe, expect, it } from 'vitest';
import {
  BARGE_IN_TOTAL_TARGET_MS,
  classifyRecognitionError,
  finalTranscriptAction,
  isSafariBanglaUnsupported,
  isSelfTranscript,
  isTerminalRecognitionError,
  latencySummary,
  percentile,
  restartDecision,
} from './liveConversation';

describe('live conversation policy', () => {
  it('barge-in budget is confirm 400 + stop 150 = 550ms', () => {
    expect(BARGE_IN_TOTAL_TARGET_MS).toBe(550);
  });

  it('restart loop is bounded and never restarts in crisis/terminal', () => {
    expect(
      restartDecision({
        live: true,
        crisisActive: false,
        restartAt: [],
        now: 1000,
      }),
    ).toEqual({ restart: true, delayMs: 200, reason: 'early-end' });
    expect(
      restartDecision({
        live: true,
        crisisActive: false,
        restartAt: [100, 200, 300],
        now: 1000,
      }).restart,
    ).toBe(false);
    // Old restarts fall out of the window.
    expect(
      restartDecision({
        live: true,
        crisisActive: false,
        restartAt: [0, 1, 2],
        now: 20_000,
      }).restart,
    ).toBe(true);
    expect(
      restartDecision({ live: true, crisisActive: true, restartAt: [], now: 0 })
        .restart,
    ).toBe(false);
    expect(
      restartDecision({
        live: true,
        crisisActive: false,
        restartAt: [],
        now: 0,
        lastError: 'not-allowed',
      }).restart,
    ).toBe(false);
    expect(
      restartDecision({
        live: false,
        crisisActive: false,
        restartAt: [],
        now: 0,
      }).restart,
    ).toBe(false);
  });

  it('terminal vs retryable recognition errors', () => {
    expect(
      isTerminalRecognitionError(classifyRecognitionError('not-allowed')),
    ).toBe(true);
    expect(
      isTerminalRecognitionError(
        classifyRecognitionError('language-not-supported'),
      ),
    ).toBe(true);
    expect(
      isTerminalRecognitionError(classifyRecognitionError('network')),
    ).toBe(false);
    expect(
      isTerminalRecognitionError(classifyRecognitionError('no-speech')),
    ).toBe(false);
    expect(classifyRecognitionError(undefined)).toBe('unknown');
  });

  it('Safari Bangla unsupported is detected, Chrome BN is not blamed', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    expect(
      isSafariBanglaUnsupported({
        speechLang: 'bn',
        error: 'service-not-allowed',
        userAgent: iphone,
      }),
    ).toBe(true);
    expect(
      isSafariBanglaUnsupported({
        speechLang: 'en',
        error: 'service-not-allowed',
        userAgent: iphone,
      }),
    ).toBe(false);
    expect(
      isSafariBanglaUnsupported({
        speechLang: 'bn',
        error: 'network',
        userAgent: iphone,
      }),
    ).toBe(false);
  });

  it('echo guard drops self-transcript, keeps short real replies', () => {
    const caption = 'I am here with you, take one slow breath out';
    expect(
      isSelfTranscript({
        heard: 'take one slow breath out',
        caption,
        msSinceSpeechEnd: 300,
        speaking: false,
      }),
    ).toBe(true);
    expect(
      isSelfTranscript({
        heard: 'yes',
        caption,
        msSinceSpeechEnd: 300,
        speaking: false,
      }),
    ).toBe(false);
    expect(
      isSelfTranscript({
        heard: 'my chest feels tight today',
        caption,
        msSinceSpeechEnd: 300,
        speaking: false,
      }),
    ).toBe(false);
    // Outside the echo tail, even a repeat is the user speaking.
    expect(
      isSelfTranscript({
        heard: 'take one slow breath out',
        caption,
        msSinceSpeechEnd: 5000,
        speaking: false,
      }),
    ).toBe(false);
  });

  it('final transcript: live auto-sends, push-to-talk reviews', () => {
    expect(
      finalTranscriptAction({ live: true, text: 'hello', bargedIn: false }),
    ).toBe('auto-send');
    expect(
      finalTranscriptAction({ live: false, text: 'hello', bargedIn: false }),
    ).toBe('review');
    expect(
      finalTranscriptAction({ live: true, text: '  ', bargedIn: true }),
    ).toBe('recover-empty');
    expect(
      finalTranscriptAction({ live: true, text: '', bargedIn: false }),
    ).toBe('ignore-empty');
  });

  it('latency percentiles + target check', () => {
    const samples = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 6000];
    expect(percentile(samples, 50)).toBe(1600);
    expect(percentile(samples, 95)).toBe(6000);
    expect(latencySummary(samples).meetsTarget).toBe(false);
    expect(latencySummary([900, 1100, 1300]).meetsTarget).toBe(true);
    expect(latencySummary([])).toEqual({
      n: 0,
      p50: null,
      p95: null,
      meetsTarget: false,
    });
  });
});
