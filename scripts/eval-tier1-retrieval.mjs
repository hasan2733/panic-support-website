#!/usr/bin/env node
/**
 * Run the eval-only Tier-1 vs Tier-0 comparison.
 *
 * Reads only committed fixtures/assets. No network, no LLM, no provider
 * key. This is not part of the app or CI.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://eval.local/',
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.self = dom.window;
globalThis.localStorage = dom.window.localStorage;

const tableBytes = readFileSync(
  new URL(
    '../src/features/companion/eval/tier1/assets/tier1-table.bin',
    import.meta.url,
  ),
);
const vocabJson = readFileSync(
  new URL(
    '../src/features/companion/eval/tier1/assets/tier1-vocab.json',
    import.meta.url,
  ),
  'utf8',
);
const chunks = JSON.parse(
  readFileSync(
    new URL('../public/companion/corpus.json', import.meta.url),
    'utf8',
  ),
);

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
});

try {
  const { parseTier1Table } = await server.ssrLoadModule(
    '/src/features/companion/eval/tier1/tier1Table.ts',
  );
  const { runTier1Eval, tier1LoadDecision } = await server.ssrLoadModule(
    '/src/features/companion/eval/tier1/runTier1Eval.ts',
  );
  const { RETRIEVAL_QUERIES } = await server.ssrLoadModule(
    '/src/features/companion/eval/tier1/querySet.ts',
  );

  const table = parseTier1Table(
    new Uint8Array(
      tableBytes.buffer,
      tableBytes.byteOffset,
      tableBytes.byteLength,
    ),
    vocabJson,
  );
  const result = runTier1Eval({
    chunks,
    queries: RETRIEVAL_QUERIES,
    table,
    iterations: 25,
  });

  const thresholds = [0.45, 0.5, 0.55, 0.6, 0.65];
  const sensitivity = thresholds.map((threshold) => {
    const run = runTier1Eval({
      chunks,
      queries: RETRIEVAL_QUERIES,
      table,
      iterations: 1,
      tier1Threshold: threshold,
    });
    return {
      threshold,
      metrics: run.metrics,
      byLanguage: run.byLanguage,
    };
  });

  const failures = result.results
    .filter(
      (row) =>
        row.recallTier1 === false ||
        row.faithLeaksTier0 > 0 ||
        row.faithLeaksTier1 > 0 ||
        row.fixedRouteOk === false,
    )
    .map((row) => ({
      id: row.id,
      text: row.text,
      expectedPairs: row.expectedPairs,
      tier0Hits: row.tier0Hits.map((hit) => hit.pairId),
      tier1Hits: row.tier1Hits.map((hit) => hit.pairId),
      faithLeaksTier0: row.faithLeaksTier0,
      faithLeaksTier1: row.faithLeaksTier1,
      fixedRouteOk: row.fixedRouteOk,
    }));

  const report = {
    queryCount: RETRIEVAL_QUERIES.length,
    download: {
      tableBytes: table.binBytes,
      vocabBytes: table.vocabBytes,
      totalBytes: table.totalBytes,
      totalMiB: table.totalBytes / (1024 * 1024),
    },
    load: {
      parseMs: result.tableParseMs,
      tier0IndexMs: result.tier0IndexMs,
      tier1IndexMs: result.tier1IndexMs,
    },
    latency: {
      tier0: result.tier0Latency,
      tier1: result.tier1Latency,
    },
    metrics: result.metrics,
    byLanguage: result.byLanguage,
    rows: result.results.map((row) => ({
      id: row.id,
      language: row.language,
      category: row.category,
      expectedPairs: row.expectedPairs,
      reviewGap: row.reviewGap,
      recallTier0: row.recallTier0,
      recallTier1: row.recallTier1,
      honestEmptyTier0: row.honestEmptyTier0,
      honestEmptyTier1: row.honestEmptyTier1,
      tier0Hits: row.tier0Hits.map((hit) => hit.pairId),
      tier1Hits: row.tier1Hits.map((hit) => hit.pairId),
    })),
    lowData: {
      noOptIn: tier1LoadDecision({ optIn: false }),
      offline: tier1LoadDecision({ optIn: true, online: false }),
      slow: tier1LoadDecision({
        optIn: true,
        simulatedDownloadMs: 5000,
        budgetMs: 1500,
      }),
      ready: tier1LoadDecision({ optIn: true }),
    },
    sensitivity,
    failures,
  };

  console.log(JSON.stringify(report, null, 2));
} finally {
  await server.close();
}

// Firebase/Vite handles can keep the one-shot CLI alive.
process.exit(process.exitCode ?? 0);
