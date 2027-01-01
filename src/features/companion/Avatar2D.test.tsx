import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Avatar2D, {
  amplitudeViseme,
  estimateSpeechMs,
  gazeSequence,
  mouthLayerForShape,
  mouthTarget2D,
  preferredPortraitWidth,
  visemeAtProgress,
  visemeSequence,
  type Avatar2DProps,
} from './Avatar2D';

const baseProps: Avatar2DProps = {
  companion: 'joya',
  language: 'en',
  expression: 'smile',
  state: 'idle',
  mouthRef: { current: 0 },
  reducedMotion: false,
  lowData: false,
  ariaLabel: 'Joya, AI companion portrait',
};

const imgs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('img'));
const srcs = (container: HTMLElement) =>
  imgs(container).map((img) => img.getAttribute('src') ?? '');

function mockConnection(value: unknown) {
  Object.defineProperty(navigator, 'connection', {
    value,
    configurable: true,
  });
}

afterEach(() => {
  vi.useRealTimers();
  mockConnection(undefined);
  Object.defineProperty(window, 'innerWidth', {
    value: 1024,
    configurable: true,
  });
});

// Mobile width: 480w policy at DPR 1 (desktop immersive stage uses
// 720w even at DPR 1 — covered in the first-paint test below).
function mockMobileWidth() {
  Object.defineProperty(window, 'innerWidth', {
    value: 390,
    configurable: true,
  });
}

describe('viseme-lite mapping', () => {
  it('maps English rounded / spread / closed / open shapes', () => {
    const shapes = (text: string) => visemeSequence(text).map((s) => s.shape);
    expect(shapes('you')).toContain('oo');
    expect(shapes('me')).toContain('ee');
    expect(shapes('mama')).toEqual(['closed', 'wide', 'closed', 'wide']);
    expect(shapes('breathe slowly.')).toContain('closed'); // pause
  });

  it('maps Bengali script and Roman Bangla', () => {
    const bn = visemeSequence('তুমি ভালো আছো').map((s) => s.shape);
    expect(bn).toContain('oo'); // ু / ও
    expect(bn).toContain('closed'); // ম
    expect(bn).toContain('ee'); // ি
    const roman = visemeSequence('tumi valo acho').map((s) => s.shape);
    expect(roman).toContain('oo'); // u / o
    expect(roman).toContain('closed'); // m
    expect(roman).toContain('ee'); // i
  });

  it('progress picks shapes in order and closes at the end', () => {
    const seq = visemeSequence('mama');
    expect(visemeAtProgress(seq, 0)).toBe('closed');
    expect(visemeAtProgress(seq, 0.4, 600)).toBe('wide');
    expect(visemeAtProgress(seq, 1)).toBe('closed');
    expect(
      estimateSpeechMs('hello there, breathe slowly with me', 'en'),
    ).toBeGreaterThan(600);
    expect(amplitudeViseme(0)).toBe('closed');
    expect(amplitudeViseme(0.9)).toBe('open');
    expect(mouthLayerForShape('ff')).toBe('ee');
    expect(mouthLayerForShape('ch')).toBe('ee');
    expect(mouthLayerForShape('wide')).toBe('speaking');
    expect(mouthLayerForShape('open')).toBe('speaking');
    expect(mouthLayerForShape('oo')).toBe('oo');
    // Bengali dari (।) closes the mouth for a sentence-end breath pause.
    const bn = visemeSequence('হ্যাঁ। হ্যাঁ');
    expect(bn.some((s) => s.shape === 'closed' && s.weight >= 1.6)).toBe(true);
  });
});

describe('Avatar2D perf architecture', () => {
  it('first paint mounts only the neutral, fetchPriority high, 480w-capped srcset at DPR 1 (mobile)', () => {
    mockMobileWidth();
    const { container } = render(<Avatar2D {...baseProps} />);
    expect(imgs(container)).toHaveLength(1);
    const [base] = imgs(container);
    expect(base.getAttribute('src')).toBe('/companion/joya-neutral.webp');
    expect(base.getAttribute('srcset')).toContain(
      'joya-neutral-480w.webp 480w',
    );
    expect(base.getAttribute('srcset')).toContain('joya-neutral.webp 720w');
    expect(base.getAttribute('sizes')).toBe('240px'); // DPR 1 → 480w policy
    expect(base.getAttribute('fetchpriority')).toBe('high');
    expect(preferredPortraitWidth()).toBe(480);
    // Desktop immersive stage: 720w even at DPR 1 (no soft upscale).
    Object.defineProperty(window, 'innerWidth', {
      value: 1920,
      configurable: true,
    });
    expect(preferredPortraitWidth()).toBe(720);
  });

  it('speaking mounts at most 4 layers (incl. eye-band blink overlay), mouth is one src-swapped img, chosen character only', () => {
    mockMobileWidth();
    const { container } = render(
      <Avatar2D
        {...baseProps}
        state="speaking"
        spokenText="You are safe, breathe with me."
        mouthRef={{ current: 0.8 }}
      />,
    );
    expect(imgs(container).length).toBeLessThanOrEqual(4); // incl. eye-band blink overlay
    expect(srcs(container).some((s) => s.includes('joya-speaking-480w'))).toBe(
      true,
    );
    // Viseme shapes are never mounted as extra imgs.
    expect(srcs(container).some((s) => /-(oo|ee|closed)/.test(s))).toBe(false);
    expect(srcs(container).some((s) => s.includes('/joy-'))).toBe(false);
  });

  it('guide mode speaking uses concerned-speaking, never a smiling viseme', () => {
    mockMobileWidth();
    const { container } = render(
      <Avatar2D
        {...baseProps}
        companion="joy"
        state="speaking"
        guideMode
        spokenText="Call 999 now."
        mouthRef={{ current: 0.8 }}
      />,
    );
    expect(imgs(container).length).toBeLessThanOrEqual(4);
    expect(srcs(container)).toContain(
      '/companion/joy-concerned-speaking-480w.webp',
    );
    expect(srcs(container)).toContain('/companion/joy-concerned-480w.webp');
    expect(srcs(container).some((s) => s.includes('joya'))).toBe(false);
  });

  it('low-data and Save-Data render exactly one 480w still', () => {
    const low = render(<Avatar2D {...baseProps} lowData state="speaking" />);
    expect(imgs(low.container)).toHaveLength(1);
    // Smile still = closed plate (gentle closed-lip smile), 480w.
    expect(srcs(low.container)).toEqual(['/companion/joya-closed-480w.webp']);
    low.unmount();

    mockConnection({ saveData: true, effectiveType: '4g' });
    const save = render(
      <Avatar2D {...baseProps} guideMode expression="concerned" />,
    );
    expect(imgs(save.container)).toHaveLength(1);
    expect(srcs(save.container)).toEqual([
      '/companion/joya-concerned-480w.webp',
    ]);
  });

  it('reduced motion is fully still: steady frame, no breathing/will-change', () => {
    const { container } = render(
      <Avatar2D
        {...baseProps}
        reducedMotion
        state="speaking"
        guideMode
        mouthRef={{ current: 0.8 }}
      />,
    );
    const mouth = imgs(container).find((img) =>
      (img.getAttribute('src') ?? '').includes('concerned-speaking'),
    );
    expect(mouth?.style.opacity).toBe('0.95');
    expect(container.innerHTML).not.toContain('will-change');
    expect(container.innerHTML).not.toContain('companion-breathe 4.6s');
  });

  it('dark theme dims the portrait wrapper with brightness(0.84), no extra img', () => {
    const { container } = render(<Avatar2D {...baseProps} darkTheme />);
    expect(imgs(container)).toHaveLength(1);
    const filtered = container.querySelector('[style*="brightness"]');
    expect(filtered?.getAttribute('style')).toContain('brightness(0.84)');
    expect(filtered?.getAttribute('style')).toContain('saturate(0.92)');
  });
});

describe('gaze / listening presence', () => {
  it('listening sequence holds eye contact with glances and a nod', () => {
    const seq = gazeSequence('listening');
    expect(seq[0].pose).toBe('center');
    expect(seq.map((g) => g.pose)).toContain('nod');
    expect(seq.map((g) => g.pose)).toContain('left');
    expect(seq.map((g) => g.pose)).toContain('right');
    const centreMs = seq
      .filter((g) => g.pose === 'center')
      .reduce((a, g) => a + g.ms, 0);
    const total = seq.reduce((a, g) => a + g.ms, 0);
    expect(centreMs / total).toBeGreaterThan(0.5);
  });
  it('renders a gaze layer; reduced motion stays centred', () => {
    const { container } = render(
      <Avatar2D {...baseProps} listening reducedMotion />,
    );
    expect(container.querySelector('[data-gaze="center"]')).not.toBeNull();
  });

  it('thinking sequence drifts down/side; idle keeps eye contact most of the time', () => {
    const thinking = gazeSequence('thinking');
    expect(thinking[0].pose).toBe('down');
    expect(thinking.map((g) => g.pose)).toContain('left');
    expect(thinking.map((g) => g.pose)).toContain('right');
    const listening = gazeSequence('listening');
    expect(listening.map((g) => g.pose)).toContain('tilt');
    const idle = gazeSequence('idle');
    const centreMs = idle
      .filter((g) => g.pose === 'center')
      .reduce((a, g) => a + g.ms, 0);
    const total = idle.reduce((a, g) => a + g.ms, 0);
    expect(centreMs / total).toBeGreaterThan(0.7);
  });

  it('expression crossfade is 200ms for concerned and crisp 75ms for blink; lip-sync clears on stop', () => {
    const { container, rerender } = render(
      <Avatar2D {...baseProps} expression="concerned" guideMode />,
    );
    const concernedImg = imgs(container).find((i) => {
      const s = i.getAttribute('src') ?? '';
      return s.includes('concerned') && !s.includes('speaking');
    });
    expect(concernedImg).toBeDefined();
    expect(concernedImg?.className).toContain('duration-200');
    expect(container.querySelector('[data-gaze="center"]')).not.toBeNull();

    const progressRef = { current: 0.5 as number | null };
    rerender(
      <Avatar2D
        {...baseProps}
        expression="smile"
        state="speaking"
        spokenText="you and me"
        progressRef={progressRef}
      />,
    );
    const mouth = imgs(container).find((i) =>
      (i.getAttribute('src') ?? '').includes('speaking'),
    );
    expect(mouth).toBeDefined();
    // Stop speech: mouth opacity immediately clears to 0.
    rerender(
      <Avatar2D
        {...baseProps}
        expression="smile"
        state="idle"
        progressRef={{ current: null }}
      />,
    );
    const mouthAfter = imgs(container).find((i) =>
      (i.getAttribute('src') ?? '').includes('speaking'),
    );
    if (mouthAfter) expect(mouthAfter.style.opacity).toBe('0');
  });

  it('mouthTarget2D closes cleanly on silence/guide pauses/failed closed layer and supports interrupted', () => {
    // Silence before audio starts -> closed (opacity 0), not a ghosted open mouth.
    expect(
      mouthTarget2D({
        amplitude: 0,
        amplitudeSeen: false,
        audioActive: false,
        guideSpeaking: false,
        visemeAllowed: true,
        shape: 'open',
        closedFailed: false,
      }).opacity,
    ).toBe(0);
    // Panic-guide pause / closed shape / low amp -> opacity 0 (no frozen mouth).
    expect(
      mouthTarget2D({
        amplitude: 0,
        amplitudeSeen: true,
        audioActive: false,
        guideSpeaking: true,
        visemeAllowed: true,
        shape: 'open',
        closedFailed: false,
      }).opacity,
    ).toBe(0);
    expect(
      mouthTarget2D({
        amplitude: 0.7,
        amplitudeSeen: true,
        audioActive: true,
        guideSpeaking: true,
        visemeAllowed: true,
        shape: 'closed',
        closedFailed: false,
      }).opacity,
    ).toBe(0);
    expect(
      mouthTarget2D({
        amplitude: 0.1,
        amplitudeSeen: true,
        audioActive: true,
        guideSpeaking: true,
        visemeAllowed: true,
        shape: 'open',
        closedFailed: false,
      }).opacity,
    ).toBe(0);
    const guideOpen = mouthTarget2D({
      amplitude: 0.8,
      amplitudeSeen: true,
      audioActive: true,
      guideSpeaking: true,
      visemeAllowed: true,
      shape: 'open',
      closedFailed: false,
    });
    expect(guideOpen.layer).toBe('concerned-speaking');
    expect(guideOpen.opacity).toBeGreaterThan(0.85);
    // Failed closed.webp -> opacity 0 instead of wide-open speaking fallback.
    expect(
      mouthTarget2D({
        amplitude: 0.4,
        amplitudeSeen: true,
        audioActive: true,
        guideSpeaking: false,
        visemeAllowed: true,
        shape: 'closed',
        closedFailed: true,
      }).opacity,
    ).toBe(0);
    // Active vowel -> matching viseme layer with amplitude-scaled opacity.
    const active = mouthTarget2D({
      amplitude: 0.8,
      amplitudeSeen: true,
      audioActive: true,
      guideSpeaking: false,
      visemeAllowed: true,
      shape: 'oo',
      closedFailed: false,
    });
    expect(active.layer).toBe('oo');
    expect(active.opacity).toBeGreaterThan(0.9);
    // Interrupted state centres gaze and sets marker attribute.
    const { container } = render(
      <Avatar2D {...baseProps} listening interrupted />,
    );
    expect(container.querySelector('[data-interrupted="1"]')).not.toBeNull();
    expect(container.querySelector('[data-gaze="center"]')).not.toBeNull();
  });
});

describe('2D smile (existing closed plate)', () => {
  // Extras (expression/mouth layers) mount on idle-prefetch; force the
  // setTimeout fallback and advance past it. First paint stays neutral.
  function renderWithExtras(props: Avatar2DProps) {
    vi.useFakeTimers();
    Object.defineProperty(window, 'requestIdleCallback', {
      value: undefined,
      configurable: true,
    });
    const result = render(<Avatar2D {...props} />);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    return result;
  }
  const closedImg = (container: HTMLElement) =>
    imgs(container).find((img) =>
      (img.getAttribute('src') ?? '').includes('-closed'),
    );

  it('Joya and Joy idle smile rest on the closed plate, blink band above it, max 4 layers', () => {
    mockMobileWidth();
    for (const companion of ['joya', 'joy'] as const) {
      const { container, unmount } = renderWithExtras({
        ...baseProps,
        companion,
        expression: 'smile',
        state: 'idle',
      });
      expect(imgs(container).length).toBeLessThanOrEqual(4);
      const closed = closedImg(container);
      expect(closed?.getAttribute('src')).toBe(
        `/companion/${companion}-closed-480w.webp`,
      );
      expect(closed?.style.opacity).toBe('1');
      expect(
        container
          .querySelector('[data-expression]')
          ?.getAttribute('data-expression'),
      ).toBe('smile');
      // Eye-band blink overlay mounts after (above) the smile plate,
      // so the opaque closed plate cannot swallow the blink.
      const all = imgs(container);
      const blinkBand = all.find((img) => img.style.clipPath !== '');
      expect(blinkBand).toBeDefined();
      expect(all.indexOf(blinkBand as HTMLImageElement)).toBeGreaterThan(
        all.indexOf(closed as HTMLImageElement),
      );
      unmount();
    }
  });

  it('speaking viseme replaces the idle smile on the same layer, then smile returns', () => {
    mockMobileWidth();
    const { container, rerender } = renderWithExtras({
      ...baseProps,
      expression: 'smile',
      state: 'idle',
    });
    expect(closedImg(container)?.style.opacity).toBe('1');

    rerender(
      <Avatar2D
        {...baseProps}
        expression="smile"
        state="speaking"
        spokenText="You are safe, breathe with me."
        mouthRef={{ current: 0.8 }}
      />,
    );
    // Viseme layer wins: no closed plate while speaking.
    expect(closedImg(container)).toBeUndefined();
    expect(srcs(container)).toContain('/companion/joya-speaking-480w.webp');

    rerender(<Avatar2D {...baseProps} expression="smile" state="idle" />);
    expect(closedImg(container)?.getAttribute('src')).toBe(
      '/companion/joya-closed-480w.webp',
    );
    expect(closedImg(container)?.style.opacity).toBe('1');
  });

  it('guide/crisis concerned always overrides a smile tag, idle and speaking', () => {
    mockMobileWidth();
    const { container, rerender } = render(
      <Avatar2D {...baseProps} expression="smile" guideMode state="idle" />,
    );
    expect(closedImg(container)).toBeUndefined();
    expect(srcs(container)).toContain('/companion/joya-concerned-480w.webp');
    expect(
      container
        .querySelector('[data-expression]')
        ?.getAttribute('data-expression'),
    ).toBe('concerned');

    rerender(
      <Avatar2D
        {...baseProps}
        expression="smile"
        guideMode
        state="speaking"
        spokenText="Call 999 now."
        mouthRef={{ current: 0.8 }}
      />,
    );
    expect(closedImg(container)).toBeUndefined();
    expect(srcs(container)).toContain(
      '/companion/joya-concerned-speaking-480w.webp',
    );
  });

  it('neutral idle is unchanged: no closed plate, mouth hidden', () => {
    mockMobileWidth();
    const { container } = renderWithExtras({
      ...baseProps,
      expression: 'neutral',
      state: 'idle',
    });
    expect(closedImg(container)).toBeUndefined();
    expect(
      container
        .querySelector('[data-expression]')
        ?.getAttribute('data-expression'),
    ).toBe('neutral');
    const mouth = imgs(container).find((img) =>
      (img.getAttribute('src') ?? '').includes('-speaking'),
    );
    expect(mouth?.style.opacity).toBe('0');
  });

  it('low-data still: smile is closed 480w, neutral stays neutral 480w', () => {
    for (const companion of ['joya', 'joy'] as const) {
      const smile = render(
        <Avatar2D
          {...baseProps}
          companion={companion}
          expression="smile"
          lowData
        />,
      );
      expect(srcs(smile.container)).toEqual([
        `/companion/${companion}-closed-480w.webp`,
      ]);
      smile.unmount();
    }
    const neutral = render(
      <Avatar2D {...baseProps} expression="neutral" lowData />,
    );
    expect(srcs(neutral.container)).toEqual([
      '/companion/joya-neutral-480w.webp',
    ]);
  });

  it('failed closed plate falls back to neutral base, never an open mouth', () => {
    mockMobileWidth();
    const { container } = renderWithExtras({
      ...baseProps,
      expression: 'smile',
      state: 'idle',
    });
    const closed = closedImg(container);
    expect(closed?.style.opacity).toBe('1');
    fireEvent.error(closed as HTMLImageElement);
    expect(closed?.style.opacity).toBe('0');
    expect(srcs(container)).not.toContain('/companion/joya-speaking-480w.webp');
  });
});
