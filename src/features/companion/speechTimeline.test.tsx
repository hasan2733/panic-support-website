import { render, screen, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPhrases,
  buildSpeechTimeline,
  createSpeechTimelineClock,
  resolveIdleExpression,
  resolveSegmentExpression,
  sampleTimeline,
  splitTimelineSentences,
  toAvatarExpression,
} from './speechTimeline';
import {
  DEFAULT_COMPANION_PREFS,
  readCompanionPrefs,
  writeCompanionPrefs,
} from './companionChoice';
import { expressionMorphWeights } from './avatar3d/avatar3dEngine';
import CompanionDebugOverlay from './CompanionDebugOverlay';
import Avatar2D from './Avatar2D';
import { playAudioUrl } from './voice';

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('speechTimeline (single shared clock)', () => {
  it('splits EN and BN sentences without breaking words or danda', () => {
    expect(
      splitTimelineSentences('I am right here with you. Breathe out slowly.'),
    ).toEqual(['I am right here with you.', 'Breathe out slowly.']);
    expect(
      splitTimelineSentences('আমি এখানেই আপনার পাশে আছি। ধীরে শ্বাস ছাড়ুন।'),
    ).toEqual(['আমি এখানেই আপনার পাশে আছি।', 'ধীরে শ্বাস ছাড়ুন।']);
  });

  it('builds whole-word phrase groups covering [0..1] for EN and BN', () => {
    const en = buildPhrases(
      'Take one gentle breath, let your shoulders drop.',
      24,
    );
    expect(en.length).toBeGreaterThan(1);
    expect(en[0].startRatio).toBe(0);
    expect(en[en.length - 1].endRatio).toBe(1);
    expect(en.map((p) => p.text).join(' ')).toBe(
      'Take one gentle breath, let your shoulders drop.',
    );

    const bn = buildPhrases(
      'একটু থামুন, কাঁধ দুটি ছেড়ে দিন এবং ধীরে ধীরে শ্বাস ছাড়ুন।',
      24,
    );
    expect(bn.length).toBeGreaterThan(1);
    expect(bn[bn.length - 1].endRatio).toBe(1);
    expect(bn.map((p) => p.text).join(' ')).toBe(
      'একটু থামুন, কাঁধ দুটি ছেড়ে দিন এবং ধীরে ধীরে শ্বাস ছাড়ুন।',
    );
  });

  it('tracks segment start/end, phrase highlight, and silence pause with 0ms fake-clock drift', () => {
    let t = 1000;
    const clock = createSpeechTimelineClock({ now: () => t });
    const tl = buildSpeechTimeline({
      displayText:
        'I am sitting right here with you. Let your shoulders drop softly.',
      lang: 'en',
      pace: 'normal',
    });
    expect(tl.segments).toHaveLength(2);
    expect(tl.segments[0].pauseAfterMs).toBeGreaterThan(0);

    clock.start(tl);
    const s0Start = clock.snapshot();
    expect(s0Start.status).toBe('playing');
    expect(s0Start.segmentIndex).toBe(0);
    expect(s0Start.phraseIndex).toBe(0);
    expect(s0Start.mouthAllowed).toBe(true);
    expect(s0Start.elapsedMs).toBe(0);

    // Advance partway into segment 0 -> phrase advances, mouth stays allowed.
    const mid0 = Math.round(
      (tl.segments[0].endMs - tl.segments[0].startMs) * 0.9,
    );
    t = 1000 + mid0;
    const s0Mid = clock.snapshot();
    expect(s0Mid.segmentIndex).toBe(0);
    expect(s0Mid.phraseIndex).toBeGreaterThanOrEqual(
      Math.min(1, tl.segments[0].phrases.length - 1),
    );
    expect(s0Mid.mouthAllowed).toBe(true);

    // Enter punctuation pause between segment 0 and segment 1 -> mouth shuts immediately.
    t = 1000 + tl.segments[0].endMs + 20;
    const sPause = clock.snapshot();
    expect(sPause.inPause).toBe(true);
    expect(sPause.mouthAllowed).toBe(false);

    // Enter segment 1 -> segment index flips right at startMs (0ms drift).
    t = 1000 + tl.segments[1].startMs;
    const s1 = clock.snapshot();
    expect(s1.segmentIndex).toBe(1);
    expect(s1.phraseIndex).toBe(0);
    expect(s1.inPause).toBe(false);
    expect(s1.mouthAllowed).toBe(true);
  });

  it('freezes highlight & closes mouth on pause, continues on resume, resets on stop/replay', () => {
    let t = 0;
    const clock = createSpeechTimelineClock({ now: () => t });
    clock.start(
      buildSpeechTimeline({
        displayText: 'First stay steady right where you are. Now let go.',
        lang: 'en',
        pace: 'normal',
      }),
    );

    t = 1200;
    const beforePause = clock.snapshot();
    expect(beforePause.mouthAllowed).toBe(true);

    clock.pause();
    t = 5000; // time passes while paused
    const whilePaused = clock.snapshot();
    expect(whilePaused.status).toBe('paused');
    expect(whilePaused.elapsedMs).toBe(beforePause.elapsedMs);
    expect(whilePaused.phraseIndex).toBe(beforePause.phraseIndex);
    expect(whilePaused.segmentProgress).toBe(beforePause.segmentProgress);
    expect(whilePaused.mouthAllowed).toBe(false);

    clock.resume();
    expect(clock.snapshot().status).toBe('playing');
    expect(clock.snapshot().elapsedMs).toBe(beforePause.elapsedMs);
    expect(clock.snapshot().mouthAllowed).toBe(true);
    t = 5300;
    expect(clock.snapshot().elapsedMs).toBe(beforePause.elapsedMs + 300);

    clock.replay();
    expect(clock.snapshot().status).toBe('playing');
    expect(clock.snapshot().elapsedMs).toBe(0);
    expect(clock.snapshot().segmentIndex).toBe(0);
    expect(clock.snapshot().phraseIndex).toBe(0);

    clock.stop();
    const afterStop = clock.snapshot();
    expect(afterStop.status).toBe('idle');
    expect(afterStop.segmentIndex).toBe(-1);
    expect(afterStop.phraseIndex).toBe(-1);
    expect(afterStop.mouthAllowed).toBe(false);
  });

  it('gates mouth movement off for muted, caption-only, loading, and crisis popup', () => {
    const tl = buildSpeechTimeline({
      displayText: 'Take one slow breath with me.',
      lang: 'en',
      pace: 'normal',
    });
    for (const flag of [
      { muted: true },
      { captionOnly: true },
      { loading: true },
      { crisisPopup: true },
    ]) {
      const snap = sampleTimeline(tl, 400, 'playing', flag);
      expect(snap.mouthAllowed).toBe(false);
    }
    // Crisis popup also overrides expression to crisis (never smiling).
    const crisisSnap = sampleTimeline(tl, 400, 'playing', {
      crisisPopup: true,
    });
    expect(crisisSnap.expressionState).toBe('crisis');
    expect(crisisSnap.avatarExpression).toBe('concerned');
  });

  it('appends streaming sentences mid-playback without shifting segment 0', () => {
    let t = 0;
    const clock = createSpeechTimelineClock({ now: () => t });
    clock.start(
      buildSpeechTimeline({
        displayText: 'I hear you right now.',
        lang: 'en',
        pace: 'normal',
      }),
    );
    const seg0Before = clock.getTimeline()!.segments[0];
    t = 400;
    clock.append('Notice your feet resting firmly on the floor.');

    const tl = clock.getTimeline()!;
    expect(tl.segments).toHaveLength(2);
    expect(tl.segments[0].startMs).toBe(seg0Before.startMs);
    expect(tl.segments[0].endMs).toBe(seg0Before.endMs);
    expect(tl.segments[0].pauseAfterMs).toBeGreaterThan(0);
    expect(tl.segments[1].startMs).toBe(
      tl.segments[0].endMs + tl.segments[0].pauseAfterMs,
    );

    // Per-segment progress sync keeps segment 0 anchored instead of jumping to seg 1.
    clock.syncSegmentProgress(0, 0.99);
    expect(clock.snapshot().segmentIndex).toBe(0);

    // Handoff to segment 1 seeks cleanly to seg 1 startMs (0ms drift).
    clock.seekToSegment(1);
    expect(clock.snapshot().segmentIndex).toBe(1);
    expect(clock.snapshot().elapsedMs).toBe(tl.segments[1].startMs);
    expect(clock.snapshot().expressionState).toBe('speaking-guide');
  });

  it('preserves Roman Bangla caption text alongside BN-script spoken twin', () => {
    const tl = buildSpeechTimeline({
      displayText: 'Ami ekhanei apnar pashe achi. Dhire shash chharun.',
      spokenText: 'আমি এখানেই আপনার পাশে আছি। ধীরে শ্বাস ছাড়ুন।',
      lang: 'bn',
      pace: 'panic-guide',
    });
    expect(tl.segments).toHaveLength(2);
    expect(tl.segments[0].displayText).toContain('Ami ekhanei');
    expect(tl.segments[0].spokenText).toContain('আমি এখানেই');
    expect(tl.segments[1].displayText).toContain('Dhire shash');
    expect(tl.segments[1].spokenText).toContain('ধীরে শ্বাস');
  });

  it('resolves realistic reply expressions with zero smile on crisis/grief/offline', () => {
    expect(
      resolveSegmentExpression({
        displayText: 'Please call 999 right now.',
        spokenText: 'Please call 999 right now.',
        pace: 'crisis',
        mode: 'crisis',
        emotion: 'warm',
        crisisActive: true,
      }),
    ).toBe('crisis');
    expect(
      resolveSegmentExpression({
        displayText: 'That sounds really heavy and painful.',
        spokenText: 'That sounds really heavy and painful.',
        pace: 'gentle',
      }),
    ).toBe('concerned');
    expect(
      resolveSegmentExpression({
        displayText: 'শ্বাস নিন চার গুনুন, ছাড়ুন ছয় গুনুন।',
        spokenText: 'শ্বাস নিন চার গুনুন, ছাড়ুন ছয় গুনুন।',
        pace: 'panic-guide',
      }),
    ).toBe('speaking-guide');
    expect(
      resolveSegmentExpression({
        displayText: 'Showing saved text.',
        spokenText: 'Showing saved text.',
        pace: 'normal',
        offline: true,
      }),
    ).toBe('offline-error');

    expect(toAvatarExpression('crisis')).toBe('concerned');
    expect(toAvatarExpression('concerned')).toBe('concerned');
    expect(toAvatarExpression('speaking-guide')).toBe('concerned');
    expect(toAvatarExpression('offline-error')).toBe('neutral');
    expect(toAvatarExpression('listening')).toBe('neutral');
    expect(toAvatarExpression('thinking')).toBe('neutral');
    expect(resolveIdleExpression({ crisisPopup: true })).toBe('crisis');
    expect(resolveIdleExpression({ offline: true })).toBe('offline-error');
    expect(resolveIdleExpression({ listening: true })).toBe('listening');
    expect(resolveIdleExpression({ thinking: true })).toBe('thinking');
  });

  it('handles long Bengali multi-sentence replies without empty segments', () => {
    const longBn =
      'আপনি এখন নিরাপদ আছেন, এই মুহূর্তে তাড়াহুড়ো করার কিছু নেই। আপনার পায়ের পাতা মেঝেতে রাখুন এবং ধীরে ধীরে শ্বাস ছাড়ুন। আপনি চাইলে আমরা একসাথে কয়েক সেকেন্ড চুপ করে থাকতে পারি।';
    const tl = buildSpeechTimeline({
      displayText: longBn,
      spokenText: longBn,
      lang: 'bn',
      pace: 'gentle',
    });
    expect(tl.segments).toHaveLength(3);
    expect(tl.totalDurationMs).toBeGreaterThan(5000);
    expect(tl.segments.every((s) => s.phrases.length >= 1)).toBe(true);
    expect(tl.segments[1].expression).toBe('speaking-guide');
  });
});

describe('approved subtitle prefs, smile damping, Avatar2D paused, voice pause, and debug overlay', () => {
  it('defaults and persists captionSize and captionHighlight prefs', () => {
    expect(DEFAULT_COMPANION_PREFS.captionsOn).toBe(true);
    expect(DEFAULT_COMPANION_PREFS.captionSize).toBe('normal');
    expect(DEFAULT_COMPANION_PREFS.captionHighlight).toBe(true);

    writeCompanionPrefs({
      ...DEFAULT_COMPANION_PREFS,
      captionSize: 'large',
      captionHighlight: false,
      captionsOn: false,
    });
    const loaded = readCompanionPrefs();
    expect(loaded.captionSize).toBe('large');
    expect(loaded.captionHighlight).toBe(false);
    expect(loaded.captionsOn).toBe(false);
  });

  it('keeps zero smile on crisis/concerned/interrupted/idle and restrained smile elsewhere', () => {
    expect(expressionMorphWeights('concerned', false).mouthSmile ?? 0).toBe(0);
    expect(expressionMorphWeights('smile', true).mouthSmile ?? 0).toBe(0);
    expect(
      expressionMorphWeights('neutral', false, 'interrupted').mouthSmile ?? 0,
    ).toBe(0);
    expect(expressionMorphWeights('neutral', false).mouthSmile ?? 0).toBe(0);
    expect(
      expressionMorphWeights('neutral', false, 'listening').mouthSmile ?? 0,
    ).toBeLessThanOrEqual(0.1);
    expect(
      expressionMorphWeights('smile', false, 'speaking').mouthSmile ?? 0,
    ).toBeLessThanOrEqual(0.15);
    expect(
      expressionMorphWeights('smile', false, 'calm').mouthSmile ?? 0,
    ).toBeLessThanOrEqual(0.3);
  });

  it('closes Avatar2D mouth immediately when paused=true and exposes expressionState', () => {
    const { container } = render(
      <Avatar2D
        companion="joya"
        language="en"
        expression="neutral"
        state="speaking"
        paused
        expressionState="speaking-calm"
        mouthRef={{ current: 0.9 }}
        reducedMotion={false}
        lowData={false}
        ariaLabel="Joya, AI companion portrait"
      />,
    );
    const root = container.querySelector('[data-avatar-state]');
    expect(root?.getAttribute('data-avatar-state')).toBe('paused');
    expect(root?.getAttribute('data-mouth-shape')).toBe('closed');
    expect(root?.getAttribute('data-expression-state')).toBe('speaking-calm');
  });

  it('exposes pause()/resume() on playAudioUrl handle and zeroes amplitude on pause', () => {
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    const amps: number[] = [];
    const handle = playAudioUrl('/companion/audio/joya-en-greeting.mp3', {
      onAmplitude: (v) => amps.push(v),
    });
    expect(typeof handle.pause).toBe('function');
    expect(typeof handle.resume).toBe('function');
    handle.pause?.();
    expect(pauseSpy).toHaveBeenCalled();
    expect(amps[amps.length - 1]).toBe(0);
    handle.resume?.();
    expect(playSpy).toHaveBeenCalled();
    handle.stop();
  });

  it('renders CompanionDebugOverlay metrics from shared refs', () => {
    vi.useFakeTimers();
    const clock = createSpeechTimelineClock({ now: () => 500 });
    clock.start(
      buildSpeechTimeline({
        displayText: 'I am here with you.',
        lang: 'en',
        pace: 'normal',
      }),
    );
    const mouthEl = document.createElement('div');
    mouthEl.setAttribute('data-mouth-shape', 'oo');
    const rootEl = document.createElement('div');
    rootEl.appendChild(mouthEl);

    render(
      <CompanionDebugOverlay
        clockRef={{ current: clock }}
        mouthRef={{ current: 0.42 }}
        audioProgressRef={{ current: null }}
        driftMsRef={{ current: 12 }}
        avatarRootRef={{ current: rootEl }}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(150);
    });
    const overlay = screen.getByLabelText('Companion sync debug overlay');
    expect(overlay.textContent).toContain('seg: 0');
    expect(overlay.textContent).toContain('drift: 12ms');
    expect(overlay.textContent).toContain('mouth: oo');
    expect(overlay.textContent).toContain('expr: speaking-calm');
  });
});

describe('timeline held until real audio (Zone A)', () => {
  it('awaitingAudio holds mouth/phrase at 0 until resume from onStart', () => {
    let now = 0;
    const clock = createSpeechTimelineClock({ now: () => now });
    clock.start(
      buildSpeechTimeline({
        displayText: 'I am here with you. Breathe slowly.',
        lang: 'en',
        pace: 'normal',
      }),
      { awaitingAudio: true },
    );
    now = 5000; // timer time passes, audio never started
    const held = clock.snapshot();
    expect(held.status).toBe('paused');
    expect(held.elapsedMs).toBe(0);
    expect(held.mouthAllowed).toBe(false);
    expect(held.segmentProgress).toBe(0);
    clock.resume(); // real onStart
    now = 5500;
    const playing = clock.snapshot();
    expect(playing.status).toBe('playing');
    expect(playing.elapsedMs).toBe(500);
    expect(playing.mouthAllowed).toBe(true);
  });
});
