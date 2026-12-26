import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYLESS_MODELS, resolveKeylessModel } from './chatProvider';
import type { KeylessModelOption } from './chatProvider';
import {
  KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS,
  KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
  KEYLESS_STREAM_IDLE_TIMEOUT_MS,
  KeylessAttemptError,
  buildKeylessFallbackChain,
  classifyKeylessFailure,
  keylessCooldownRemainingMs,
  keylessHttpError,
  recordKeylessOutcome,
  resetKeylessHealth,
  runKeylessAutoRoute,
} from './keylessAutoRoute';

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

const offline = resolveKeylessModel('local:cbt-coach');

beforeEach(() => {
  resetKeylessHealth();
});
const ids = (models: readonly KeylessModelOption[]) => models.map((m) => m.id);

describe('buildKeylessFallbackChain', () => {
  it('tries the selected model first, then fast LLM7 models, then Pollinations', () => {
    expect(
      ids(buildKeylessFallbackChain(resolveKeylessModel('llm7:gemma4:31b'))),
    ).toEqual([
      'llm7:gemma4:31b',
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'pollinations:openai',
      'pollinations:ovh-reasoning',
    ]);
  });

  it('does not repeat the selected model in the fallback order', () => {
    expect(
      ids(
        buildKeylessFallbackChain(
          resolveKeylessModel('llm7:mistral-Nemo-Instruct-2407'),
        ),
      ),
    ).toEqual([
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'llm7:gemma4:31b',
      'pollinations:openai',
      'pollinations:ovh-reasoning',
    ]);
    expect(
      ids(
        buildKeylessFallbackChain(
          resolveKeylessModel('pollinations:ovh-reasoning'),
        ),
      ),
    ).toEqual([
      'pollinations:ovh-reasoning',
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'llm7:gemma4:31b',
      'pollinations:openai',
    ]);
  });

  it('never puts the offline guide in the cloud chain', () => {
    for (const model of KEYLESS_MODELS) {
      expect(
        buildKeylessFallbackChain(model).every((m) => m.backend !== 'local'),
      ).toBe(true);
    }
    expect(buildKeylessFallbackChain(offline)).toEqual([]);
  });

  it('tries a selected live-discovered model first, without adding other extras', () => {
    const discovered: KeylessModelOption = {
      id: 'llm7:example-model',
      backend: 'llm7',
      model: 'example-model',
      label: 'Example model',
      badge: 'Test',
      note: 'Synthetic test fixture',
    };
    const other: KeylessModelOption = { ...discovered, id: 'llm7:other-model' };
    const chain = buildKeylessFallbackChain(discovered, [
      ...KEYLESS_MODELS,
      discovered,
      other,
    ]);
    expect(ids(chain)).toEqual([
      'llm7:example-model',
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'llm7:gemma4:31b',
      'pollinations:openai',
      'pollinations:ovh-reasoning',
    ]);
  });
});

describe('runKeylessAutoRoute', () => {
  const chain = buildKeylessFallbackChain(
    resolveKeylessModel('llm7:gemma4:31b'),
  );

  it('returns the selected model reply without switching when it works', async () => {
    const onSwitch = vi.fn();
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async () => 'A calm answer.',
      offlineReply: () => 'offline',
      onSwitch,
    });
    expect(result).toMatchObject({
      reply: 'A calm answer.',
      usedOffline: false,
      switched: false,
      attempts: ['llm7:gemma4:31b'],
    });
    expect(onSwitch).not.toHaveBeenCalled();
  });

  it('routes to the next model on a rate limit and reports the switch', async () => {
    const tried: string[] = [];
    const switches: string[] = [];
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async (model) => {
        tried.push(model.id);
        if (model.id === 'llm7:gemma4:31b') throw new Error('rate limit (429)');
        return 'Mistral answer.';
      },
      offlineReply: () => 'offline',
      onSwitch: (from, to) => switches.push(`${from.id} -> ${to.id}`),
    });
    expect(tried).toEqual([
      'llm7:gemma4:31b',
      'llm7:mistral-Nemo-Instruct-2407',
    ]);
    expect(switches).toEqual([
      'llm7:gemma4:31b -> llm7:mistral-Nemo-Instruct-2407',
    ]);
    expect(result).toMatchObject({
      reply: 'Mistral answer.',
      usedOffline: false,
      switched: true,
    });
    expect(result.model.id).toBe('llm7:mistral-Nemo-Instruct-2407');
  });

  it('treats an empty reply and a timeout as failures and keeps routing', async () => {
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async (model) => {
        if (model.id === 'llm7:gemma4:31b') return '   ';
        if (model.id === 'llm7:mistral-Nemo-Instruct-2407') {
          throw new Error('The model took too long to reply.');
        }
        return 'GPT-OSS answer.';
      },
      offlineReply: () => 'offline',
    });
    expect(result.attempts).toEqual([
      'llm7:gemma4:31b',
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
    ]);
    expect(result.reply).toBe('GPT-OSS answer.');
  });

  it('falls back to the offline guide when every keyless model fails', async () => {
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async (model) => {
        throw new Error(`${model.label} unavailable (500)`);
      },
      offlineReply: () => 'Offline CBT reply.',
    });
    expect(result.attempts).toEqual(ids(chain));
    expect(result).toMatchObject({
      reply: 'Offline CBT reply.',
      usedOffline: true,
      switched: true,
    });
    expect(result.model.id).toBe('local:cbt-coach');
  });

  it('stops immediately on abort instead of routing or answering offline', async () => {
    const attempt = vi.fn(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    const offlineReply = vi.fn(() => 'offline');
    await expect(
      runKeylessAutoRoute({
        chain,
        offlineModel: offline,
        attempt,
        offlineReply,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(offlineReply).not.toHaveBeenCalled();
  });
});

describe('failure classification and health memory', () => {
  it('classifies HTTP statuses and network failures', () => {
    const gemma = resolveKeylessModel('llm7:gemma4:31b');
    expect(keylessHttpError(gemma, 429).kind).toBe('rate-limit');
    expect(keylessHttpError(gemma, 402).kind).toBe('rate-limit');
    expect(keylessHttpError(gemma, 503).kind).toBe('provider-down');
    expect(keylessHttpError(gemma, 400).kind).toBe('other');
    expect(classifyKeylessFailure(new TypeError('Failed to fetch'))).toBe(
      'provider-down',
    );
    expect(
      classifyKeylessFailure(new KeylessAttemptError('slow', 'timeout')),
    ).toBe('timeout');
    expect(classifyKeylessFailure(new Error('???'))).toBe('other');
  });

  it('parses Retry-After seconds into the cooldown', () => {
    const gemma = resolveKeylessModel('llm7:gemma4:31b');
    const err = keylessHttpError(gemma, 429, '90');
    expect(err.retryAfterMs).toBe(90_000);
    const now = 1_000_000;
    recordKeylessOutcome(
      gemma.id,
      { ok: false, kind: err.kind, retryAfterMs: err.retryAfterMs },
      now,
    );
    // Longer than the 60s rate-limit base: the provider's word wins.
    expect(keylessCooldownRemainingMs(gemma.id, now)).toBe(90_000);
  });

  it('cools a failed model down, doubles on repeats, clears on success', () => {
    const now = 1_000_000;
    recordKeylessOutcome(
      'llm7:gemma4:31b',
      { ok: false, kind: 'rate-limit' },
      now,
    );
    expect(keylessCooldownRemainingMs('llm7:gemma4:31b', now)).toBe(60_000);
    recordKeylessOutcome(
      'llm7:gemma4:31b',
      { ok: false, kind: 'rate-limit' },
      now,
    );
    expect(keylessCooldownRemainingMs('llm7:gemma4:31b', now)).toBe(120_000);
    recordKeylessOutcome('llm7:gemma4:31b', { ok: true }, now);
    expect(keylessCooldownRemainingMs('llm7:gemma4:31b', now)).toBe(0);
  });

  it('orders cooling models after healthy ones, selected included', () => {
    const now = Date.now();
    recordKeylessOutcome(
      'llm7:gemma4:31b',
      { ok: false, kind: 'rate-limit' },
      now,
    );
    recordKeylessOutcome(
      'pollinations:openai',
      { ok: false, kind: 'provider-down' },
      now,
    );
    const chain = buildKeylessFallbackChain(
      resolveKeylessModel('llm7:gemma4:31b'),
      KEYLESS_MODELS,
      now,
    );
    // Healthy first in fallback order; cooling last, soonest recovery
    // (30s provider-down) before the 60s rate limit.
    expect(ids(chain)).toEqual([
      'llm7:mistral-Nemo-Instruct-2407',
      'llm7:gpt-oss:20b',
      'pollinations:ovh-reasoning',
      'pollinations:openai',
      'llm7:gemma4:31b',
    ]);
  });

  it('keeps per-attempt timeouts sane and bounded', () => {
    expect(KEYLESS_FIRST_RESPONSE_TIMEOUT_MS).toBeLessThanOrEqual(20_000);
    expect(KEYLESS_STREAM_IDLE_TIMEOUT_MS).toBeLessThan(
      KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
    );
    expect(KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS).toBeGreaterThan(
      KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
    );
    expect(KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});

describe('provider-down deferral', () => {
  const chain = buildKeylessFallbackChain(
    resolveKeylessModel('llm7:gemma4:31b'),
  );

  it('tries the other provider before more models of a down provider', async () => {
    const tried: string[] = [];
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async (model) => {
        tried.push(model.id);
        if (model.backend === 'llm7') {
          throw keylessHttpError(model, 503);
        }
        return 'Pollinations answer.';
      },
      offlineReply: () => 'offline',
    });
    expect(tried).toEqual(['llm7:gemma4:31b', 'pollinations:openai']);
    expect(result.reply).toBe('Pollinations answer.');
  });

  it('does not defer same-provider models after a rate limit or timeout', async () => {
    for (const failure of [
      (m: KeylessModelOption) => keylessHttpError(m, 429),
      () => new KeylessAttemptError('slow', 'timeout'),
    ]) {
      resetKeylessHealth();
      const tried: string[] = [];
      await runKeylessAutoRoute({
        chain,
        offlineModel: offline,
        attempt: async (model) => {
          tried.push(model.id);
          if (model.id === 'llm7:gemma4:31b') throw failure(model);
          return 'Mistral answer.';
        },
        offlineReply: () => 'offline',
      });
      expect(tried).toEqual([
        'llm7:gemma4:31b',
        'llm7:mistral-Nemo-Instruct-2407',
      ]);
    }
  });

  it('records outcomes so the next chain avoids the failed model', async () => {
    await runKeylessAutoRoute({
      chain,
      offlineModel: offline,
      attempt: async (model) => {
        if (model.id === 'llm7:gemma4:31b') {
          throw keylessHttpError(model, 429);
        }
        return 'Mistral answer.';
      },
      offlineReply: () => 'offline',
    });
    expect(keylessCooldownRemainingMs('llm7:gemma4:31b')).toBeGreaterThan(0);
    expect(keylessCooldownRemainingMs('llm7:mistral-Nemo-Instruct-2407')).toBe(
      0,
    );
    expect(
      buildKeylessFallbackChain(resolveKeylessModel('llm7:gemma4:31b'))[0].id,
    ).toBe('llm7:mistral-Nemo-Instruct-2407');
  });
});
