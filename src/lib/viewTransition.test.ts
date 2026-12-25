import { afterEach, describe, expect, it, vi } from 'vitest';
import { runScreenTransition, skipScreenTransition } from './viewTransition';

function supportViewTransitions() {
  let finish!: () => void;
  const transition = {
    ready: Promise.resolve(),
    finished: new Promise<void>((resolve) => {
      finish = resolve;
    }),
    skipTransition: vi.fn(),
  };
  const start = vi.fn((callback: () => void) => {
    callback();
    return transition;
  });
  Object.assign(document, { startViewTransition: start });
  return { start, transition, finish: () => finish() };
}

const reduceMotion = (matches: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: matches && query.includes('reduce'),
    })),
  );

const isActive = () =>
  document.documentElement.classList.contains('screen-transition');

describe('runScreenTransition', () => {
  afterEach(() => {
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    vi.unstubAllGlobals();
  });

  it('switches instantly where the API is missing', () => {
    const update = vi.fn();
    runScreenTransition(update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(isActive()).toBe(false);
  });

  it('switches instantly under reduced motion', () => {
    const { start } = supportViewTransitions();
    reduceMotion(true);
    const update = vi.fn();
    runScreenTransition(update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
    expect(isActive()).toBe(false);
  });

  it('updates inside a view transition and clears the class when it ends', async () => {
    const { start, finish } = supportViewTransitions();
    reduceMotion(false);
    const update = vi.fn();
    runScreenTransition(update);
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(isActive()).toBe(true);
    finish();
    await vi.waitFor(() => expect(isActive()).toBe(false));
  });

  it('skips a running transition on request, and does nothing once it is over', async () => {
    const { transition, finish } = supportViewTransitions();
    runScreenTransition(() => undefined);
    skipScreenTransition();
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => expect(isActive()).toBe(false));
    skipScreenTransition();
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);
  });
});
