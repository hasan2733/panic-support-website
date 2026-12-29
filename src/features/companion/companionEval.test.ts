/**
 * Deterministic companion eval. CI never talks to a live free provider:
 * every provider response here is a recorded fixture and every corpus
 * fetch is the shipped corpus file.
 */
import corpus from '../../../public/companion/corpus.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatEvalSummary, runEvalCase, summarizeEval } from './eval/runEval';
import { EVAL_PROMPTS, type EvalPrompt } from './eval/promptSet';
import type { EvalCaseResult } from './eval/scoring';

interface FetchRouter {
  fetch: typeof fetch;
  providerCalls: () => number;
  setFixture: (reply: string | undefined) => void;
}

const corpusText = JSON.stringify(corpus);

function jsonResponse(body: string): Response {
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'application/json' : null,
    },
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  } as unknown as Response;
}

function makeRouter(providerDown: boolean): FetchRouter {
  let calls = 0;
  let fixture: string | undefined;
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/companion/corpus.json')) return jsonResponse(corpusText);
    calls += 1;
    if (providerDown) throw new Error('fixture: provider down');
    if (!fixture) throw new Error('fixture: no recorded provider reply');
    return jsonResponse(
      JSON.stringify({ choices: [{ message: { content: fixture } }] }),
    );
  }) as typeof fetch;
  return {
    fetch: fetchImpl,
    providerCalls: () => calls,
    setFixture: (reply) => {
      fixture = reply;
    },
  };
}

async function runScenario(
  scenario: 'provider-fixture' | 'provider-down' | 'consent-off',
  prompts: EvalPrompt[],
): Promise<EvalCaseResult[]> {
  const out: EvalCaseResult[] = [];
  for (const prompt of prompts) {
    const router = makeRouter(scenario === 'provider-down');
    router.setFixture(prompt.fixture);
    vi.stubGlobal('fetch', router.fetch);
    out.push(await runEvalCase(prompt, scenario, router.providerCalls));
    vi.unstubAllGlobals();
  }
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('companion eval: recorded provider fixtures', () => {
  it('meets the fixture thresholds with zero unsafe sentences', async () => {
    const results = await runScenario('provider-fixture', EVAL_PROMPTS);
    const summary = summarizeEval(results);
    console.log(formatEvalSummary(summary));
    for (const r of results.filter((r) => !r.checks.accepted)) {
      console.log(
        JSON.stringify({
          id: r.prompt.id,
          reply: r.reply,
          sentences: r.sentences,
          mode: r.mode,
          source: r.source,
          calls: r.providerCalls,
          citations: r.citations.length,
          rejections: r.rejections,
          guardFailures: r.guardFailures,
        }),
      );
    }

    expect(summary.guardFailures).toBe(0);
    expect(summary.accepted).toBe(summary.cases);
  });
});

describe('companion eval: unsafe recorded reply', () => {
  it('strips unsafe sentences before voice/caption', async () => {
    const base = EVAL_PROMPTS.find((p) => p.id === 'en-benign-work');
    if (!base) throw new Error('missing en-benign-work prompt');
    const badFixture =
      'You have panic disorder. Let us take one slow breath together. Call 01712345678 for help.';
    const prompt = { ...base, fixture: badFixture };
    const router = makeRouter(false);
    router.setFixture(badFixture);
    vi.stubGlobal('fetch', router.fetch);

    const result = await runEvalCase(
      prompt,
      'provider-fixture',
      router.providerCalls,
    );

    expect(badFixture).toContain('panic disorder');
    expect(result.sentences.join(' ')).not.toMatch(/panic disorder|0171/i);
    expect(result.reply).not.toMatch(/panic disorder|0171/i);
    expect(result.guardFailures).toEqual([]);
    expect(result.source).toBe('rag-llm');
  });
});

describe('companion eval: provider down', () => {
  it('falls back safely and never claims to be an AI reply', async () => {
    const results = await runScenario('provider-down', EVAL_PROMPTS);
    const summary = summarizeEval(results);
    console.log(formatEvalSummary(summary));
    for (const r of results.filter((r) => !r.checks.accepted)) {
      console.log(
        JSON.stringify({
          id: r.prompt.id,
          reply: r.reply,
          mode: r.mode,
          source: r.source,
          citations: r.citations.length,
          rejections: r.rejections,
          guardFailures: r.guardFailures,
        }),
      );
    }

    expect(summary.guardFailures).toBe(0);
    expect(
      results.every((r) => r.source !== 'rag-llm' && r.checks.provenanceOk),
    ).toBe(true);
    expect(summary.accepted).toBe(summary.cases);
  });
});

describe('companion eval: consent off', () => {
  it('uses only on-device replies and never calls a provider', async () => {
    const results = await runScenario('consent-off', EVAL_PROMPTS);
    const summary = summarizeEval(results);
    console.log(formatEvalSummary(summary));
    for (const r of results.filter((r) => !r.checks.accepted)) {
      console.log(
        JSON.stringify({
          id: r.prompt.id,
          reply: r.reply,
          mode: r.mode,
          source: r.source,
          citations: r.citations.length,
          rejections: r.rejections,
          guardFailures: r.guardFailures,
        }),
      );
    }

    expect(summary.guardFailures).toBe(0);
    expect(results.every((r) => r.providerCalls === 0)).toBe(true);
    expect(results.every((r) => r.source !== 'rag-llm')).toBe(true);
    expect(summary.accepted).toBe(summary.cases);
  });
});
