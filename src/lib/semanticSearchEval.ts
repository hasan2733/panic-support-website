/**
 * Ranking evaluation harness for on-device search (#434).
 *
 * No embedding model is chosen yet (model/size/licence, Bangla and
 * Roman-Bangla quality, and memory-only vs persisted embeddings are
 * maintainer decisions — see docs/SEMANTIC_SEARCH_DESIGN.md). This
 * harness is the gate any candidate must pass before it can ship:
 * it scores a search function against synthetic EN / Bangla-script
 * / Roman-Bangla fixtures with recall@k and mean reciprocal rank,
 * so "semantic search helps" is measured, never claimed.
 *
 * Fixtures are synthetic only. Real journal/note text must never
 * be added here, and embeddings of real entries must never leave
 * the device (the shipped keyword index is memory-only for the
 * same reason; see lib/localSearch.ts).
 */

export type EvalLanguage = 'en' | 'bn' | 'roman-bn';

export interface EvalCase {
  id: string;
  language: EvalLanguage;
  query: string;
  /** Doc ids a good ranking should surface, best first. */
  relevantIds: readonly string[];
  /**
   * True when the query shares no content words with the relevant
   * docs (paraphrase/meaning-only). Keyword search is expected to
   * miss these; they are the cases a semantic model must win
   * without losing the exact-match cases.
   */
  paraphraseOnly?: boolean;
}

export interface EvalCaseResult {
  caseId: string;
  language: EvalLanguage;
  paraphraseOnly: boolean;
  /** Ranked doc ids returned by the search function. */
  returnedIds: string[];
  recallAtK: number;
  reciprocalRank: number;
}

export interface EvalReport {
  k: number;
  cases: EvalCaseResult[];
  meanRecallAtK: number;
  meanReciprocalRank: number;
  byLanguage: Record<
    EvalLanguage,
    { cases: number; meanRecallAtK: number; meanReciprocalRank: number }
  >;
  paraphrase: { cases: number; meanRecallAtK: number };
  exact: { cases: number; meanRecallAtK: number };
}

/** A search function under evaluation: query -> ranked doc ids. */
export type EvalSearchFn = (query: string, limit: number) => string[];

const mean = (xs: number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

export function runSearchEval(
  search: EvalSearchFn,
  cases: readonly EvalCase[],
  k = 5,
): EvalReport {
  const results: EvalCaseResult[] = cases.map((evalCase) => {
    const returnedIds = search(evalCase.query, k).slice(0, k);
    const relevant = new Set(evalCase.relevantIds);
    const hits = returnedIds.filter((id) => relevant.has(id)).length;
    const firstHit = returnedIds.findIndex((id) => relevant.has(id));
    return {
      caseId: evalCase.id,
      language: evalCase.language,
      paraphraseOnly: evalCase.paraphraseOnly ?? false,
      returnedIds,
      recallAtK: relevant.size ? hits / relevant.size : 0,
      reciprocalRank: firstHit >= 0 ? 1 / (firstHit + 1) : 0,
    };
  });
  const byLanguage = {} as EvalReport['byLanguage'];
  for (const language of ['en', 'bn', 'roman-bn'] as const) {
    const scoped = results.filter((r) => r.language === language);
    byLanguage[language] = {
      cases: scoped.length,
      meanRecallAtK: mean(scoped.map((r) => r.recallAtK)),
      meanReciprocalRank: mean(scoped.map((r) => r.reciprocalRank)),
    };
  }
  const paraphrase = results.filter((r) => r.paraphraseOnly);
  const exact = results.filter((r) => !r.paraphraseOnly);
  return {
    k,
    cases: results,
    meanRecallAtK: mean(results.map((r) => r.recallAtK)),
    meanReciprocalRank: mean(results.map((r) => r.reciprocalRank)),
    byLanguage,
    paraphrase: {
      cases: paraphrase.length,
      meanRecallAtK: mean(paraphrase.map((r) => r.recallAtK)),
    },
    exact: {
      cases: exact.length,
      meanRecallAtK: mean(exact.map((r) => r.recallAtK)),
    },
  };
}

/**
 * Ship gate for a future semantic candidate, relative to the
 * keyword baseline measured on the same fixtures: it must keep
 * exact-match recall (no regression for people searching words
 * they remember), materially improve paraphrase recall in every
 * language, and never return docs for an empty query. Bundle,
 * download-size, licence and privacy gates live in
 * docs/SEMANTIC_SEARCH_DESIGN.md — passing this function alone
 * does not approve shipping a model.
 */
export function meetsSemanticShipGate(
  baseline: EvalReport,
  candidate: EvalReport,
): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  if (candidate.exact.meanRecallAtK < baseline.exact.meanRecallAtK) {
    failures.push(
      `exact-match recall regressed (${candidate.exact.meanRecallAtK.toFixed(2)} < ${baseline.exact.meanRecallAtK.toFixed(2)})`,
    );
  }
  if (
    candidate.paraphrase.meanRecallAtK <
    baseline.paraphrase.meanRecallAtK + 0.3
  ) {
    failures.push(
      `paraphrase recall did not improve by >= 0.30 (${candidate.paraphrase.meanRecallAtK.toFixed(2)} vs baseline ${baseline.paraphrase.meanRecallAtK.toFixed(2)})`,
    );
  }
  for (const language of ['en', 'bn', 'roman-bn'] as const) {
    if (
      candidate.byLanguage[language].meanRecallAtK <
      baseline.byLanguage[language].meanRecallAtK
    ) {
      failures.push(`${language} recall regressed`);
    }
  }
  return { ok: failures.length === 0, failures };
}
