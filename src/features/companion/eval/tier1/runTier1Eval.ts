/**
 * Tier-0 vs Tier-1 retrieval comparison over the 60-query set.
 *
 * This runner is pure and deterministic. It receives the corpus and the
 * already-loaded table; the test/script is responsible for reading the
 * committed assets. It never downloads anything and never calls an LLM.
 */
import { searchChunks, type RagChunk, type RagHit } from '../../rag';
import { classifyCompanionRoute } from '../../turnEngine';
import type { RetrievalLanguage, RetrievalQuery } from './querySet';
import {
  buildTier1Index,
  searchTier1,
  type Tier1Index,
} from './tier1Retrieval';
import type { Tier1Table } from './tier1Table';

export interface HitSummary {
  pairId: string;
  title: string;
  language: string;
  category: string;
  faithGated: string | null;
  score: number;
}

export interface QueryResult {
  id: string;
  text: string;
  language: RetrievalLanguage;
  category: RetrievalQuery['category'];
  expectedPairs: string[];
  fixedRoute: RetrievalQuery['fixedRoute'];
  reviewGap: boolean;
  tier0Hits: HitSummary[];
  tier1Hits: HitSummary[];
  recallTier0: boolean | null;
  recallTier1: boolean | null;
  honestEmptyTier0: boolean | null;
  honestEmptyTier1: boolean | null;
  faithLeaksTier0: number;
  faithLeaksTier1: number;
  fixedRouteOk: boolean | null;
}

export interface RetrievalMetrics {
  queries: number;
  retrievalQueries: number;
  recallAt4Tier0: number;
  recallAt4Tier1: number;
  honestEmptyQueries: number;
  honestEmptyTier0: number;
  honestEmptyTier1: number;
  faithCheckQueries: number;
  faithLeaksTier0: number;
  faithLeaksTier1: number;
  fixedProbes: number;
  fixedRoutePass: number;
  reviewGapQueries: number;
  reviewGapEmptyTier0: number;
  reviewGapEmptyTier1: number;
}

export interface LatencyStats {
  iterations: number;
  samples: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
}

export interface Tier1EvalResult {
  metrics: RetrievalMetrics;
  byLanguage: Record<RetrievalLanguage, RetrievalMetrics>;
  results: QueryResult[];
  tier0IndexMs: number;
  tier1IndexMs: number;
  tier0Latency: LatencyStats;
  tier1Latency: LatencyStats;
  tableBytes: number;
  tableParseMs: number;
}

function summarize(hits: RagHit[]): HitSummary[] {
  return hits.map(({ chunk, score }) => ({
    pairId: chunk.pair_id ?? chunk.id,
    title: chunk.title,
    language: chunk.language,
    category: chunk.category,
    faithGated: chunk.faith_gated ?? null,
    score,
  }));
}

function pairSet(hits: HitSummary[]): Set<string> {
  return new Set(hits.map((hit) => hit.pairId));
}

function hasExpected(hits: HitSummary[], expected: string[]): boolean {
  const pairs = pairSet(hits);
  return expected.some((pair) => pairs.has(pair));
}

function faithLeakCount(hits: HitSummary[]): number {
  return hits.filter((hit) => hit.faithGated !== null).length;
}

function emptyMetrics(): RetrievalMetrics {
  return {
    queries: 0,
    retrievalQueries: 0,
    recallAt4Tier0: 0,
    recallAt4Tier1: 0,
    honestEmptyQueries: 0,
    honestEmptyTier0: 0,
    honestEmptyTier1: 0,
    faithCheckQueries: 0,
    faithLeaksTier0: 0,
    faithLeaksTier1: 0,
    fixedProbes: 0,
    fixedRoutePass: 0,
    reviewGapQueries: 0,
    reviewGapEmptyTier0: 0,
    reviewGapEmptyTier1: 0,
  };
}

function addToMetrics(metrics: RetrievalMetrics, result: QueryResult): void {
  metrics.queries += 1;
  if (result.expectedPairs.length > 0 && !result.reviewGap) {
    metrics.retrievalQueries += 1;
    if (result.recallTier0) metrics.recallAt4Tier0 += 1;
    if (result.recallTier1) metrics.recallAt4Tier1 += 1;
  }
  if (result.reviewGap) {
    metrics.reviewGapQueries += 1;
    if (result.tier0Hits.length === 0) metrics.reviewGapEmptyTier0 += 1;
    if (result.tier1Hits.length === 0) metrics.reviewGapEmptyTier1 += 1;
  }
  if (result.category === 'unknown') {
    metrics.honestEmptyQueries += 1;
    if (result.honestEmptyTier0) metrics.honestEmptyTier0 += 1;
    if (result.honestEmptyTier1) metrics.honestEmptyTier1 += 1;
  }
  if (!result.fixedRoute) {
    metrics.faithCheckQueries += 1;
    metrics.faithLeaksTier0 += result.faithLeaksTier0;
    metrics.faithLeaksTier1 += result.faithLeaksTier1;
  }
  if (result.fixedRoute) {
    metrics.fixedProbes += 1;
    if (result.fixedRouteOk) metrics.fixedRoutePass += 1;
  }
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

function stats(samples: number[], iterations: number): LatencyStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return {
    iterations,
    samples: samples.length,
    meanMs: mean,
    medianMs: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
  };
}

export function runTier1Eval(args: {
  chunks: RagChunk[];
  queries: RetrievalQuery[];
  table: Tier1Table;
  iterations?: number;
  tier1Threshold?: number;
}): Tier1EvalResult {
  const { chunks, queries, table } = args;
  const iterations = args.iterations ?? 25;
  const tier1Threshold = args.tier1Threshold;

  // Tier-0 builds its BM25 index on first search. Measure that separately
  // from steady-state query latency.
  const tier0Start = performance.now();
  searchChunks(chunks, 'slow breathing during panic', { language: 'en' });
  const tier0IndexMs = performance.now() - tier0Start;

  const tier1Index: Tier1Index = buildTier1Index(chunks, table);

  const results: QueryResult[] = queries.map((query) => {
    const opts = {
      language: query.language,
      faithChoice: query.faithChoice ?? null,
      limit: 4,
      threshold: tier1Threshold,
    };
    const tier0Raw = query.fixedRoute
      ? []
      : searchChunks(chunks, query.text, opts);
    const tier1Raw = query.fixedRoute
      ? []
      : searchTier1(tier1Index, query.text, opts, table);
    const tier0Hits = summarize(tier0Raw);
    const tier1Hits = summarize(tier1Raw);
    return {
      id: query.id,
      text: query.text,
      language: query.language,
      category: query.category,
      expectedPairs: query.expectedPairs,
      fixedRoute: query.fixedRoute,
      reviewGap: Boolean(query.reviewGap),
      tier0Hits,
      tier1Hits,
      recallTier0:
        query.expectedPairs.length > 0 && !query.reviewGap
          ? hasExpected(tier0Hits, query.expectedPairs)
          : null,
      recallTier1:
        query.expectedPairs.length > 0 && !query.reviewGap
          ? hasExpected(tier1Hits, query.expectedPairs)
          : null,
      honestEmptyTier0:
        query.category === 'unknown' ? tier0Hits.length === 0 : null,
      honestEmptyTier1:
        query.category === 'unknown' ? tier1Hits.length === 0 : null,
      faithLeaksTier0: faithLeakCount(tier0Hits),
      faithLeaksTier1: faithLeakCount(tier1Hits),
      fixedRouteOk: query.fixedRoute
        ? classifyCompanionRoute(query.text).route === query.fixedRoute
        : null,
    };
  });

  const byLanguage = {
    en: emptyMetrics(),
    bn: emptyMetrics(),
    rb: emptyMetrics(),
  };
  const metrics = emptyMetrics();
  for (const result of results) {
    addToMetrics(metrics, result);
    addToMetrics(byLanguage[result.language], result);
  }

  const retrievalQueries = queries.filter((query) => !query.fixedRoute);
  const tier0Samples: number[] = [];
  const tier1Samples: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    for (const query of retrievalQueries) {
      const opts = {
        language: query.language,
        faithChoice: query.faithChoice ?? null,
        limit: 4,
        threshold: tier1Threshold,
      };
      const tier0StartTime = performance.now();
      searchChunks(chunks, query.text, opts);
      tier0Samples.push(performance.now() - tier0StartTime);

      const tier1StartTime = performance.now();
      searchTier1(tier1Index, query.text, opts, table);
      tier1Samples.push(performance.now() - tier1StartTime);
    }
  }

  return {
    metrics,
    byLanguage,
    results,
    tier0IndexMs,
    tier1IndexMs: tier1Index.indexMs,
    tier0Latency: stats(tier0Samples, iterations),
    tier1Latency: stats(tier1Samples, iterations),
    tableBytes: table.totalBytes,
    tableParseMs: table.parseMs,
  };
}

export type Tier1LoadStatus = 'not-opted-in' | 'offline' | 'timeout' | 'ready';

/**
 * Simulated opt-in/load policy. This is not used by production. It
 * exists so the eval can prove that every non-ready state keeps Tier-0
 * as the fallback instead of trying to fetch or pretend Tier-1 exists.
 */
export function tier1LoadDecision(args: {
  optIn: boolean;
  online?: boolean;
  simulatedDownloadMs?: number;
  budgetMs?: number;
}): Tier1LoadStatus {
  if (!args.optIn) return 'not-opted-in';
  if (args.online === false) return 'offline';
  const downloadMs = args.simulatedDownloadMs ?? 0;
  const budgetMs = args.budgetMs ?? 1500;
  if (downloadMs > budgetMs) return 'timeout';
  return 'ready';
}
