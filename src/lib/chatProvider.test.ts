import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KEYLESS_MODELS,
  fetchLiveKeylessModels,
  resolveKeylessModel,
} from './chatProvider';
import type { KeylessModelOption } from './chatProvider';

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

const discovered: KeylessModelOption = {
  id: 'llm7:example-model',
  backend: 'llm7',
  model: 'example-model',
  label: 'Example model',
  badge: 'Test',
  note: 'Synthetic test fixture',
};

describe('resolveKeylessModel', () => {
  it('resolves a built-in model using its full stored ID', () => {
    expect(resolveKeylessModel('local:cbt-coach')).toMatchObject({
      id: 'local:cbt-coach',
      backend: 'local',
      model: 'local-cbt',
    });
  });

  it('resolves a discovered model when its ID matches', () => {
    expect(resolveKeylessModel(discovered.id, [discovered])).toEqual(
      discovered,
    );
  });

  it('keeps the built-in entry if a discovered entry has the same ID', () => {
    const collision = { ...discovered, id: 'local:cbt-coach' };

    expect(resolveKeylessModel(collision.id, [collision])).toMatchObject({
      backend: 'local',
      model: 'local-cbt',
    });
  });

  it('falls back to the first built-in model if a saved ID is no longer available', () => {
    expect(resolveKeylessModel('llm7:removed-model', [discovered])).toBe(
      KEYLESS_MODELS[0],
    );
  });
});

describe('fetchLiveKeylessModels', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives up on a hung discovery endpoint instead of lingering', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      ),
    );
    const pending = fetchLiveKeylessModels();
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(pending).resolves.toEqual([]);
  });
});
