import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWakeLock } from './useWakeLock';

interface MockSentinel {
  released: boolean;
  release: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  fireRelease: () => void;
}

function makeSentinel(): MockSentinel {
  const listeners = new Set<() => void>();
  const sentinel: MockSentinel = {
    released: false,
    release: vi.fn(async () => {
      sentinel.released = true;
      sentinel.fireRelease();
    }),
    addEventListener: vi.fn((_type: string, fn: () => void) => {
      listeners.add(fn);
    }),
    removeEventListener: vi.fn((_type: string, fn: () => void) => {
      listeners.delete(fn);
    }),
    fireRelease: () => {
      sentinel.released = true;
      listeners.forEach((fn) => fn());
    },
  };
  return sentinel;
}

function installWakeLock(
  request: ReturnType<typeof vi.fn>,
) {
  Object.defineProperty(window.navigator, 'wakeLock', {
    configurable: true,
    value: { request },
  });
}

function removeWakeLock() {
  Object.defineProperty(window.navigator, 'wakeLock', {
    configurable: true,
    value: undefined,
  });
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
}

afterEach(() => {
  removeWakeLock();
  setVisibility('visible');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useWakeLock (#507)', () => {
  it('reports unsupported and never requests when the API is absent', () => {
    removeWakeLock();
    const { result } = renderHook(() => useWakeLock(true));
    expect(result.current.supported).toBe(false);
    expect(result.current.held).toBe(false);
  });

  it('does not acquire while inactive (opt-in off by default)', async () => {
    const request = vi.fn(async () => makeSentinel());
    installWakeLock(request);
    const { result } = renderHook(() => useWakeLock(false));
    expect(result.current.supported).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(result.current.held).toBe(false);
  });

  it('acquires on activation and releases on deactivation', async () => {
    const sentinel = makeSentinel();
    const request = vi.fn(async () => sentinel);
    installWakeLock(request);
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) => useWakeLock(active),
      { initialProps: { active: false } },
    );
    rerender({ active: true });
    await act(async () => undefined);
    expect(request).toHaveBeenCalledWith('screen');
    expect(result.current.held).toBe(true);

    rerender({ active: false });
    expect(sentinel.release).toHaveBeenCalled();
    expect(result.current.held).toBe(false);
  });

  it('releases on unmount', async () => {
    const sentinel = makeSentinel();
    installWakeLock(vi.fn(async () => sentinel));
    const { unmount } = renderHook(() => useWakeLock(true));
    await act(async () => undefined);
    unmount();
    expect(sentinel.release).toHaveBeenCalled();
  });

  it('re-acquires after the browser auto-releases on hide and visibility returns', async () => {
    const first = makeSentinel();
    const second = makeSentinel();
    const request = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    installWakeLock(request);
    const { result } = renderHook(() => useWakeLock(true));
    await act(async () => undefined);
    expect(result.current.held).toBe(true);

    // Browser auto-release when hidden.
    act(() => first.fireRelease());
    expect(result.current.held).toBe(false);

    setVisibility('hidden');
    expect(request).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.held).toBe(true);
  });

  it('auto-releases at the cap and does not re-acquire', async () => {
    vi.useFakeTimers();
    const sentinel = makeSentinel();
    const request = vi.fn(async () => sentinel);
    installWakeLock(request);
    const { result } = renderHook(() => useWakeLock(true, 60_000));
    await act(async () => undefined);
    expect(result.current.held).toBe(true);

    act(() => vi.advanceTimersByTime(60_000));
    expect(sentinel.release).toHaveBeenCalled();
    expect(result.current.held).toBe(false);
    expect(result.current.capped).toBe(true);

    setVisibility('visible');
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('treats a rejected request as a calm failed state, not an error', async () => {
    installWakeLock(
      vi.fn(async () => {
        throw new Error('NotAllowedError');
      }),
    );
    const { result } = renderHook(() => useWakeLock(true));
    await act(async () => undefined);
    expect(result.current.supported).toBe(true);
    expect(result.current.held).toBe(false);
    expect(result.current.failed).toBe(true);
  });

  it('releases a lock that resolves after deactivation', async () => {
    const sentinel = makeSentinel();
    let resolveRequest: (s: MockSentinel) => void = () => undefined;
    const request = vi.fn(
      () =>
        new Promise<MockSentinel>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    installWakeLock(request);
    const { rerender } = renderHook(
      ({ active }: { active: boolean }) => useWakeLock(active),
      { initialProps: { active: true } },
    );
    rerender({ active: false });
    await act(async () => {
      resolveRequest(sentinel);
    });
    expect(sentinel.release).toHaveBeenCalled();
  });
});
