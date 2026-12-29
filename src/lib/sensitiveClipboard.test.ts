import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SENSITIVE_CLIPBOARD_CLEAR_MS,
  cancelSensitiveClipboardClear,
  copySensitiveText,
} from './sensitiveClipboard';

function stubClipboard(initial = '') {
  let value = initial;
  const board = {
    writeText: vi.fn(async (text: string) => {
      value = text;
    }),
    readText: vi.fn(async () => value),
  };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: board,
  });
  return {
    board,
    get value() {
      return value;
    },
    set value(next: string) {
      value = next;
    },
  };
}

describe('copySensitiveText (#511)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cancelSensitiveClipboardClear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('copies, then clears after 60s while the clipboard still holds our value', async () => {
    const clip = stubClipboard();
    await copySensitiveText('https://example.test/#share=secret');
    expect(clip.value).toBe('https://example.test/#share=secret');

    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS - 1);
    expect(clip.value).toBe('https://example.test/#share=secret');

    await vi.advanceTimersByTimeAsync(1);
    expect(clip.board.readText).toHaveBeenCalledTimes(1);
    expect(clip.value).toBe('');
  });

  it('never clears text the user copied afterwards', async () => {
    const clip = stubClipboard();
    await copySensitiveText('emergency message');
    clip.value = 'something the user copied later';

    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS);
    expect(clip.value).toBe('something the user copied later');
    expect(clip.board.writeText).toHaveBeenCalledTimes(1);
  });

  it('does not blind-clear when read-back is denied', async () => {
    const clip = stubClipboard();
    clip.board.readText.mockRejectedValue(new Error('denied'));
    await copySensitiveText('emergency message');

    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS);
    // Honest limitation: without read-back we cannot prove the
    // clipboard is still ours, so it is left untouched.
    expect(clip.value).toBe('emergency message');
    expect(clip.board.writeText).toHaveBeenCalledTimes(1);
  });

  it('does not blind-clear when readText is unavailable', async () => {
    const clip = stubClipboard();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clip.board.writeText },
    });
    await copySensitiveText('emergency message');

    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS);
    expect(clip.value).toBe('emergency message');
    expect(clip.board.writeText).toHaveBeenCalledTimes(1);
  });

  it('a newer sensitive copy supersedes the older timer', async () => {
    const clip = stubClipboard();
    await copySensitiveText('first');
    await vi.advanceTimersByTimeAsync(30_000);
    await copySensitiveText('second');

    // The first copy's deadline passes: the fresher copy stays.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(clip.value).toBe('second');

    await vi.advanceTimersByTimeAsync(30_000);
    expect(clip.value).toBe('');
  });

  it('rejects when the copy itself is denied, scheduling nothing', async () => {
    const clip = stubClipboard();
    clip.board.writeText.mockRejectedValue(new Error('denied'));
    await expect(copySensitiveText('secret')).rejects.toThrow('denied');

    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS);
    expect(clip.board.readText).not.toHaveBeenCalled();
  });

  it('rejects when no clipboard API exists (offline/old browser path)', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    await expect(copySensitiveText('secret')).rejects.toThrow(
      'clipboard unavailable',
    );
  });

  it('survives a refused clear write without throwing', async () => {
    const clip = stubClipboard();
    await copySensitiveText('secret');
    clip.board.writeText.mockRejectedValue(new Error('not focused'));
    await vi.advanceTimersByTimeAsync(SENSITIVE_CLIPBOARD_CLEAR_MS);
    expect(clip.board.readText).toHaveBeenCalledTimes(1);
  });
});
