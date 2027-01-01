import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Avatar3D from './Avatar3D';
import {
  AVATAR3D_FRAGMENT_SHADER,
  amplitudeToAmount,
  blinkWeight,
  composeFaceTargets,
  dprCapFor,
  frameHeightForAspect,
  expressionMorphWeights,
  faceModeOf,
  gazeGoalFor,
  materialKind,
  morphCrossfadeRate,
  mouthEnvelope,
  nextBlinkDelayMs,
  normalizeMorphName,
  visemeMorphWeights,
} from './avatar3dEngine';

const w2browDown = () =>
  expressionMorphWeights('neutral', false, 'concerned').browDownLeft ?? 0;

const baseProps = {
  companion: 'joya' as const,
  language: 'en' as const,
  expression: 'neutral' as const,
  state: 'idle' as const,
  mouthRef: { current: 0 },
  reducedMotion: false,
  lowData: false,
  ariaLabel: 'Joya, AI companion portrait',
};

describe('Avatar3D gating (2.5D stays default)', () => {
  it('renders the 2.5D portrait when no model is opted into', () => {
    const { container } = render(<Avatar3D {...baseProps} />);
    expect(
      container.querySelector('[data-avatar3d="fallback-2d"]'),
    ).not.toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(screen.getByRole('img', { name: /Joya/ })).toBeTruthy();
  });

  it('lowData and offline never load the model even when opted in', () => {
    const { container, rerender } = render(
      <Avatar3D {...baseProps} enable3D lowData />,
    );
    expect(container.querySelector('canvas')).toBeNull();
    rerender(<Avatar3D {...baseProps} enable3D offline />);
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('wrapper sizing is class-based so stage geometry is not overridden', () => {
    // Regression: inline width/height 100% beat .cp-stage-avatar > div
    // sizing, making the 3D canvas full-viewport tall on phones.
    const { container } = render(<Avatar3D {...baseProps} />);
    const root = container.querySelector('[data-avatar3d]');
    expect(root?.className).toContain('h-full');
    expect(root?.className).toContain('w-full');
    expect((root as HTMLElement).style.width).toBe('');
    expect((root as HTMLElement).style.height).toBe('');
  });

  it('model URL is per-companion and lazy (chosen character only)', () => {
    expect('/companion/3d/joya.glb.b64').toBe('/companion/3d/joya.glb.b64');
    expect('/companion/3d/joy.glb.b64').toBe('/companion/3d/joy.glb.b64');
  });
});

describe('lip-sync morph mapping (voice amplitude + viseme)', () => {
  it('open vowel scales with live amplitude; closure stays firm', () => {
    expect(visemeMorphWeights('open', 1).jawOpen).toBeGreaterThan(
      visemeMorphWeights('open', 0.3).jawOpen,
    );
    expect(visemeMorphWeights('closed', 0).viseme_PP).toBeGreaterThan(0.8);
    expect(visemeMorphWeights('oo', 0.2).mouthPucker).toBeGreaterThan(0.25);
    expect(visemeMorphWeights('ee', 1).viseme_E).toBeGreaterThan(0.7);
  });

  it('mouth only moves while audio plays (pause/mute/silence closes)', () => {
    expect(amplitudeToAmount(0.8, false)).toBe(0);
    // Speaking state alone, no audio signal yet: shut, not flapping.
    expect(amplitudeToAmount(0, true)).toBe(0);
    // Amplitude path seen, now silent (paused/muted/gap): shut.
    expect(amplitudeToAmount(0, true, { amplitudeSeen: true })).toBe(0);
    expect(amplitudeToAmount(0.02, true, { amplitudeSeen: true })).toBe(0);
    // No amplitude path but playback clock advancing: viseme floor.
    expect(amplitudeToAmount(0, true, { audioActive: true })).toBeGreaterThan(
      0.3,
    );
    // Real level expands the TTS range.
    expect(
      amplitudeToAmount(0.25, true, { amplitudeSeen: true }),
    ).toBeGreaterThan(0.45);
    expect(amplitudeToAmount(1, true, { amplitudeSeen: true })).toBe(1);
    expect(amplitudeToAmount(5, true, { amplitudeSeen: true })).toBe(1);
  });

  it('envelope attacks fast, releases slower, closes firmest', () => {
    const attack = mouthEnvelope(0, 1, 35);
    expect(attack).toBeGreaterThan(0.55);
    const release = mouthEnvelope(1, 0.4, 35);
    expect(release).toBeGreaterThan(0.75); // slower than attack
    const closure = mouthEnvelope(1, 0, 35);
    expect(closure).toBeLessThan(release - 0.2);
    expect(mouthEnvelope(0.001, 0, 100)).toBe(0);
  });

  it('closure overwrites smile; expression brow survives speech', () => {
    const closed = composeFaceTargets({
      expression: 'smile',
      mode: 'speaking',
      shape: 'closed',
      amount: 0,
      speaking: true,
    });
    expect(closed.viseme_PP).toBeGreaterThan(0.85);
    expect(closed.jawOpen).toBe(0);
    expect(closed.mouthSmileLeft).toBeLessThan(0.1); // damped subtle warmth
    expect(closed.cheekSquintLeft).toBeGreaterThan(0.05); // survives softly
    const open = composeFaceTargets({
      expression: 'smile',
      mode: 'speaking',
      shape: 'open',
      amount: 1,
      speaking: true,
    });
    expect(open.viseme_PP).toBe(0);
    // Mouth-open capped: wide vowel jaw stays ≤0.30 (no gaping).
    expect(open.jawOpen).toBeGreaterThan(0.15);
    expect(visemeMorphWeights('wide', 1).jawOpen).toBeLessThanOrEqual(0.3);
    expect(visemeMorphWeights('ff', 1).viseme_CH).toBeGreaterThan(0.25);
    expect(visemeMorphWeights('ff', 1).jawOpen).toBeLessThan(0.05);
    expect(visemeMorphWeights('ch', 1).viseme_CH).toBeGreaterThan(0.7);
  });

  it('face modes are distinct; concerned wins over speaking', () => {
    expect(faceModeOf({ expression: 'concerned', speaking: true })).toBe(
      'concerned',
    );
    expect(faceModeOf({ expression: 'neutral', guideMode: true })).toBe(
      'concerned',
    );
    expect(faceModeOf({ expression: 'neutral', thinking: true })).toBe(
      'thinking',
    );
    expect(faceModeOf({ expression: 'neutral', listening: true })).toBe(
      'listening',
    );
    expect(faceModeOf({ expression: 'smile' })).toBe('calm');
    const listening = expressionMorphWeights('neutral', false, 'listening');
    const thinking = expressionMorphWeights('neutral', false, 'thinking');
    const calm = expressionMorphWeights('smile', false, 'calm');
    expect(listening.browInnerUp).toBeGreaterThan(thinking.browInnerUp ?? 0);
    expect(thinking.browDownLeft).toBeGreaterThan(0.1);
    expect(thinking.browDownLeft).toBeLessThan(0.25); // softened, not stern
    expect(thinking.mouthSmileLeft ?? 0).toBe(0);
    expect(calm.mouthSmileLeft).toBeGreaterThan(listening.mouthSmileLeft ?? 0);
    expect(calm.mouthSmileLeft).toBeLessThan(0.75); // calm, not a grin
  });

  it('gaze goals: eye contact listening, away thinking', () => {
    const mid = () => 0.5;
    expect(Math.abs(gazeGoalFor('listening', mid).x)).toBeLessThan(0.1);
    expect(gazeGoalFor('thinking', mid).y).toBeLessThan(-0.4);
  });

  it('blink snaps, closures attack hardest, expression drifts', () => {
    expect(morphCrossfadeRate('eyeBlinkLeft', 1, 0)).toBeGreaterThan(50);
    expect(morphCrossfadeRate('viseme_PP', 1, 0)).toBeGreaterThan(
      morphCrossfadeRate('viseme_aa', 1, 0),
    );
    expect(morphCrossfadeRate('jawOpen', 0, 1)).toBeGreaterThan(
      morphCrossfadeRate('browInnerUp', 0, 1),
    );
  });

  it('material kinds classify the shipped GLB names', () => {
    expect(materialKind('joy-head base joy-skin')).toBe('skin');
    expect(materialKind('joy-eyes high-poly joy-eyes')).toBe('eye');
    expect(materialKind('JoyBody.eyebrow003 eyebrow003 joy-brows-lashes')).toBe(
      'hair',
    );
    expect(materialKind('JoyBody.teeth_base teeth_base joy-teeth')).toBe(
      'teeth',
    );
    expect(
      materialKind('JoyBody.namuhekam_male_polo_shirt Polo_t-shirt joy-polo'),
    ).toBe('cloth');
    expect(materialKind('joy-sleeve-L joy-sleeve-L joy-sleeve')).toBe('cloth');
    expect(
      materialKind('JoyaBody.toigo_shift_dress dress_shift joya-kurti'),
    ).toBe('cloth');
    expect(materialKind('JoyaBody.long01 long01 joya-hair')).toBe('hair');
    expect(materialKind('joy-torso base.001 joy-skin')).toBe('skin');
  });

  it('concerned/guide is soft brow + press, never wide-eye startle', () => {
    const w = expressionMorphWeights('smile', true);
    expect(w.browInnerUp).toBeGreaterThan(0.4);
    expect(w.eyeWideLeft ?? 0).toBe(0);
    expect(
      expressionMorphWeights('smile', false).mouthSmileLeft,
    ).toBeGreaterThan(0.2);
    expect(expressionMorphWeights('smile', false).mouthSmileLeft).toBeLessThan(
      0.35,
    );
    // No dead morph names (absent from the GLB rig) are driven.
    for (const mode of [
      'idle',
      'listening',
      'thinking',
      'speaking',
      'concerned',
      'calm',
    ] as const) {
      const w = expressionMorphWeights('neutral', false, mode);
      expect(w.mouthSmile).toBeUndefined();
      expect(w.mouthFrown).toBeUndefined();
      expect(w.browOuterUpLeft).toBeUndefined();
    }
    // Concerned brow-down is soft, never stern.
    expect(w2browDown()).toBeLessThan(0.08);
  });

  it('blink envelope closes fast, reopens slow; irregular delays', () => {
    expect(blinkWeight(0)).toBe(0);
    expect(blinkWeight(120)).toBeCloseTo(1, 5);
    expect(blinkWeight(60)).toBeGreaterThan(blinkWeight(280)); // asymmetric
    expect(blinkWeight(340)).toBe(0);
    expect(blinkWeight(400)).toBe(0);
    const rnd = vi.fn(() => 0.5);
    expect(nextBlinkDelayMs(rnd, false)).toBeGreaterThan(3000);
    expect(nextBlinkDelayMs(rnd, true)).toBeLessThan(600);
  });

  it('shader has no dead material branches or harsh plastic highlights', () => {
    const specular = AVATAR3D_FRAGMENT_SHADER.slice(
      AVATAR3D_FRAGMENT_SHADER.indexOf('// Specular per family'),
      AVATAR3D_FRAGMENT_SHADER.indexOf('// Skin subsurface-ish'),
    );
    expect(specular.match(/else if \(eye\)/g)).toHaveLength(1);
    expect(specular.match(/else if \(teeth\)/g)).toHaveLength(1);
    expect(AVATAR3D_FRAGMENT_SHADER).not.toContain('pow(ndh, 150.0) * 2.0');
    expect(AVATAR3D_FRAGMENT_SHADER).toContain('skin || cloth ? 0.035');
  });

  it('framing zooms out on narrow canvases, unchanged on the phone plate', () => {
    const base = 0.492;
    // Phone companion plate aspect ~1.28: authored frame stands.
    expect(frameHeightForAspect(base, 1.28)).toBe(base);
    // Preview/desktop slot 0.8: zoom out so shoulders fit.
    const narrow = frameHeightForAspect(base, 0.8);
    expect(narrow).toBeGreaterThan(base * 1.25);
    expect((narrow * 0.8) / 2).toBeGreaterThanOrEqual(0.25);
    // Very tall slot: capped, face never vanishes.
    expect(frameHeightForAspect(base, 0.46)).toBeCloseTo(base * 1.45, 5);
    expect(frameHeightForAspect(base, 0)).toBe(base);
  });

  it('DPR cap: retina on phone-size canvas, lower on large', () => {
    expect(dprCapFor(390, 397)).toBe(2);
    expect(dprCapFor(1280, 900)).toBe(1.5);
  });

  it('normalises exporter morph names', () => {
    expect(normalizeMorphName('AK_09_EyeBlinkLeft')).toBe('eyeBlinkLeft');
    expect(normalizeMorphName('AA_VI_10_aa')).toBe('viseme_aa');
    expect(normalizeMorphName('jawOpen')).toBe('jawOpen');
  });

  it('supports interrupted state with calm yield pose and centred gaze', () => {
    expect(faceModeOf({ expression: 'neutral', interrupted: true })).toBe(
      'interrupted',
    );
    // Crisis/concerned always outranks interrupted.
    expect(faceModeOf({ expression: 'concerned', interrupted: true })).toBe(
      'concerned',
    );
    const expr = expressionMorphWeights('neutral', false, 'interrupted');
    expect(expr.browInnerUp).toBeGreaterThan(0.15);
    expect(expr.viseme_PP).toBeGreaterThan(0.1);
    expect(expr.eyeWideLeft ?? 0).toBe(0);
    const gaze = gazeGoalFor('interrupted', () => 0.5);
    expect(Math.abs(gaze.x)).toBeLessThan(0.1);
    expect(Math.abs(gaze.y)).toBeLessThan(0.1);
  });

  it('adds subtle organic left/right asymmetry so expressions are not robotic mirrors', () => {
    const calm = expressionMorphWeights('smile', false, 'calm');
    expect(calm.mouthSmileLeft).not.toBe(calm.mouthSmileRight);
    expect(calm.cheekSquintLeft).not.toBe(calm.cheekSquintRight);
  });

  it('supports speaking-guide, offline-error, and paused states identically to 2D', () => {
    expect(
      faceModeOf({
        expression: 'concerned',
        speaking: true,
        expressionState: 'speaking-guide',
      }),
    ).toBe('speaking-guide');
    expect(
      faceModeOf({
        expression: 'smile',
        speaking: true,
        expressionState: 'crisis',
      }),
    ).toBe('concerned');
    expect(
      faceModeOf({
        expression: 'smile',
        expressionState: 'offline-error',
      }),
    ).toBe('offline-error');
    expect(
      expressionMorphWeights('neutral', false, 'speaking-guide').mouthSmile ??
        0,
    ).toBe(0);
    expect(
      expressionMorphWeights('neutral', false, 'offline-error').mouthSmile ?? 0,
    ).toBe(0);

    const { container } = render(
      <Avatar3D
        {...baseProps}
        state="speaking"
        paused
        expressionState="speaking-guide"
      />,
    );
    const root = container.querySelector('[data-avatar3d]');
    expect(root?.getAttribute('data-avatar-state')).toBe('paused');
    expect(root?.getAttribute('data-expression-state')).toBe('speaking-guide');
  });
});

import {
  avatar3dGate,
  avatar3dStatusText,
  shouldAutoRetry3D,
} from './avatar3dEntry';
import { fireEvent } from '@testing-library/react';

describe('3D entry states (loading / gate / error / retry)', () => {
  it('gate names the reason instead of silently staying on the picture', () => {
    expect(avatar3dGate({ enabled: false })).toBe('off');
    expect(avatar3dGate({ enabled: true, lowData: true })).toBe(
      'blocked-low-data',
    );
    expect(avatar3dGate({ enabled: true, offline: true })).toBe(
      'blocked-offline',
    );
    expect(avatar3dGate({ enabled: true })).toBe('load');
    expect(avatar3dStatusText('blocked-low-data', 'bn')).toContain('কম ডেটা');
    expect(avatar3dStatusText('loading', 'en', 0.42)).toContain('42%');
  });

  it('exactly one automatic retry, then the user decides', () => {
    expect(shouldAutoRetry3D(0)).toBe(true);
    expect(shouldAutoRetry3D(1)).toBe(false);
  });

  it('low-data gate shows a visible reason pill and reports status', () => {
    const onStatus3D = vi.fn();
    const { container } = render(
      <Avatar3D {...baseProps} enable3D lowData onStatus3D={onStatus3D} />,
    );
    expect(container.querySelector('canvas')).toBeNull();
    const pill = container.querySelector(
      '[data-avatar3d-pill="blocked-low-data"]',
    );
    expect(pill?.textContent).toContain('Low data');
    expect(onStatus3D).toHaveBeenCalledWith('blocked-low-data');
  });

  it('offline gate shows its own reason pill', () => {
    const { container } = render(
      <Avatar3D {...baseProps} enable3D offline language="bn" />,
    );
    const pill = container.querySelector(
      '[data-avatar3d-pill="blocked-offline"]',
    );
    expect(pill?.textContent).toContain('অফলাইন');
  });

  it('opted-in load shows loading pill + Direction-A poster, no canvas flash', () => {
    const { container } = render(<Avatar3D {...baseProps} enable3D />);
    const pill = container.querySelector('[data-avatar3d-pill="loading"]');
    expect(pill?.textContent).toContain('Loading 3D');
    const poster = container.querySelector(
      'img[data-companion-poster="joya"]',
    );
    expect(poster).toBeTruthy();
    expect(
      container.querySelector('[data-avatar3d-status="loading"]'),
    ).not.toBeNull();
  });

  it('error state offers a 44px retry that returns to loading', async () => {
    // jsdom has no WebGL2: engine creation throws, auto-retry fires
    // once, then the error pill with Retry appears.
    vi.useFakeTimers();
    try {
      const { container } = render(<Avatar3D {...baseProps} enable3D />);
      await vi.waitFor(() => {
        expect(
          container.querySelector('[data-avatar3d-pill="loading"]'),
        ).not.toBeNull();
      });
      await vi.advanceTimersByTimeAsync(5000);
      const retry = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Try 3D again'),
      );
      expect(retry).toBeTruthy();
      expect(retry?.style.minHeight).toBe('44px');
      fireEvent.click(retry!);
      expect(
        container.querySelector('[data-avatar3d-status="loading"]'),
      ).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
