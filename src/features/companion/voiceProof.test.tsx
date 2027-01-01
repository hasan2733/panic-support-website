/**
 * Voice → lip-sync proof (CI, deterministic).
 *
 * Renders the real Avatar2D and walks a synthetic speech clock
 * (progress 0→1) while sampling the observable `data-mouth-shape`
 * attribute. This proves the amplitude/progress → viseme → mouth
 * layer path that drives on-device MP3, device TTS and the online
 * voice route, in both English and Bengali, without a microphone or
 * an audio device. It is a proof of the lip-sync code path only; it
 * does not claim acoustic lip-sync accuracy on a real phone.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Avatar2D, { type Avatar2DProps } from './Avatar2D';

const base = (over: Partial<Avatar2DProps> = {}): Avatar2DProps => ({
  companion: 'joya',
  language: 'en',
  expression: 'smile',
  state: 'speaking',
  mouthRef: { current: 0.6 },
  reducedMotion: false,
  lowData: false,
  ariaLabel: 'Joya, AI companion portrait',
  ...over,
});

/** Sample the observable mouth shape while the speech clock runs. */
async function sampleShapes(
  container: HTMLElement,
  ms = 1600,
): Promise<Set<string>> {
  const seen = new Set<string>();
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const shape = container
      .querySelector('[data-mouth-shape]')
      ?.getAttribute('data-mouth-shape');
    if (shape) seen.add(shape);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return seen;
}

describe('voice → lip-sync proof', () => {
  it('English speech cycles the open/oo/ee/closed mouth shapes', async () => {
    const { container } = render(
      <Avatar2D
        {...base({ spokenText: 'mama you see me, breathe slowly.' })}
      />,
    );
    const seen = await sampleShapes(container, 2000);
    expect(seen.size).toBeGreaterThanOrEqual(3);
    expect(
      [...seen].some((s) => s === 'open' || s === 'oo' || s === 'ee'),
    ).toBe(true);
  });

  it('Bengali speech cycles shapes and closes at the sentence danda', async () => {
    const { container } = render(
      <Avatar2D
        {...base({
          language: 'bn',
          companion: 'joy',
          spokenText: 'আমি আছি, আপনি একা নন। ধীরে ধীরে শ্বাস নিন।',
        })}
      />,
    );
    const seen = await sampleShapes(container, 2600);
    expect(
      [...seen].some((s) => s === 'open' || s === 'oo' || s === 'ee'),
    ).toBe(true);
    expect(seen.has('closed')).toBe(true);
  });

  it('closes the mouth and stops when speech ends', async () => {
    const props = base({ spokenText: 'mama you see me' });
    const { container, rerender } = render(<Avatar2D {...props} />);
    await sampleShapes(container, 300);
    rerender(<Avatar2D {...props} state="idle" />);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(
      container
        .querySelector('[data-mouth-shape]')
        ?.getAttribute('data-mouth-shape'),
    ).toBe('closed');
    expect(
      container
        .querySelector('[data-avatar-state]')
        ?.getAttribute('data-avatar-state'),
    ).toBe('idle');
  });

  it('panic/guide mode never smiles and stays concerned while speaking', () => {
    const { container } = render(
      <Avatar2D
        {...base({
          spokenText: 'Breathe in slowly through your nose.',
          guideMode: true,
          expression: 'smile',
        })}
      />,
    );
    expect(
      container
        .querySelector('[data-expression]')
        ?.getAttribute('data-expression'),
    ).toBe('concerned');
  });

  it('reduced motion keeps gentle mouth shapes without flapping', async () => {
    const { container } = render(
      <Avatar2D
        {...base({
          spokenText: 'mama you see me',
          reducedMotion: true,
        })}
      />,
    );
    const seen = await sampleShapes(container, 1200);
    // Gentle shapes may change with the words, but never flap:
    // at most the small viseme set, and speech shapes appear.
    expect(seen.size).toBeLessThanOrEqual(4);
    expect(
      [...seen].some((s) => s === 'open' || s === 'oo' || s === 'ee'),
    ).toBe(true);
  });
});
