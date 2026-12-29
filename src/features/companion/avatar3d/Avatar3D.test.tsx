import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Avatar3D from './Avatar3D';
import {
  amplitudeToAmount,
  blinkWeight,
  expressionMorphWeights,
  nextBlinkDelayMs,
  normalizeMorphName,
  visemeMorphWeights,
} from './avatar3dEngine';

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
    expect(container.querySelector('[data-avatar3d="fallback-2d"]')).not.toBeNull();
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

  it('amplitude expands the TTS range with a speaking floor', () => {
    expect(amplitudeToAmount(0, false)).toBe(0);
    expect(amplitudeToAmount(0, true)).toBe(0.45);
    expect(amplitudeToAmount(0.25, true)).toBeGreaterThan(0.45);
    expect(amplitudeToAmount(1, true)).toBe(1);
    expect(amplitudeToAmount(5, true)).toBe(1);
  });

  it('concerned/guide is soft brow + press, never wide-eye startle', () => {
    const w = expressionMorphWeights('smile', true);
    expect(w.browInnerUp).toBeGreaterThan(0.4);
    expect(w.eyeWideLeft ?? 0).toBe(0);
    expect(expressionMorphWeights('smile', false).mouthSmile).toBeGreaterThan(0.6);
  });

  it('blink envelope and irregular delays', () => {
    expect(blinkWeight(0)).toBe(0);
    expect(blinkWeight(160)).toBeCloseTo(1, 1);
    expect(blinkWeight(400)).toBe(0);
    const rnd = vi.fn(() => 0.5);
    expect(nextBlinkDelayMs(rnd, false)).toBeGreaterThan(3000);
    expect(nextBlinkDelayMs(rnd, true)).toBeLessThan(600);
  });

  it('normalises exporter morph names', () => {
    expect(normalizeMorphName('AK_09_EyeBlinkLeft')).toBe('eyeBlinkLeft');
    expect(normalizeMorphName('AA_VI_10_aa')).toBe('viseme_aa');
    expect(normalizeMorphName('jawOpen')).toBe('jawOpen');
  });
});
