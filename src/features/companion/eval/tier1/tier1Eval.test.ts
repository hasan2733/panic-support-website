// @ts-expect-error node builtins have no types in this project
import { existsSync, readFileSync, statSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { searchChunks, type RagChunk } from '../../rag';
import {
  RETRIEVAL_LANGUAGES,
  RETRIEVAL_QUERIES,
  type RetrievalLanguage,
} from './querySet';
import { runTier1Eval, tier1LoadDecision } from './runTier1Eval';
import {
  buildTier1Index,
  searchTier1,
  TIER1_MIN_SCORE,
} from './tier1Retrieval';
import { parseTier1Table } from './tier1Table';
import { tokenizeTier1 } from './tier1Embedding';

const cwd = (
  globalThis as unknown as { process: { cwd(): string } }
).process.cwd();

const tablePath = resolve(
  cwd,
  'src/features/companion/eval/tier1/assets/tier1-table.bin',
);
const vocabPath = resolve(
  cwd,
  'src/features/companion/eval/tier1/assets/tier1-vocab.json',
);
const corpusPath = resolve(cwd, 'public/companion/corpus.json');

function loadTable() {
  const tableBytes = readFileSync(tablePath);
  const vocabJson = readFileSync(vocabPath, 'utf8');
  return parseTier1Table(
    new Uint8Array(
      tableBytes.buffer,
      tableBytes.byteOffset,
      tableBytes.byteLength,
    ),
    vocabJson,
  );
}

function loadCorpus(): RagChunk[] {
  return JSON.parse(readFileSync(corpusPath, 'utf8')) as RagChunk[];
}

describe('Tier-1 eval fixtures', () => {
  it('has 60 queries, 20 per language, with the agreed category mix', () => {
    expect(RETRIEVAL_QUERIES).toHaveLength(60);
    for (const language of RETRIEVAL_LANGUAGES) {
      expect(
        RETRIEVAL_QUERIES.filter((query) => query.language === language),
      ).toHaveLength(20);
    }
    expect(RETRIEVAL_QUERIES.filter((query) => query.fixedRoute).length).toBe(
      15,
    );
    expect(
      RETRIEVAL_QUERIES.filter((query) => query.category === 'unknown'),
    ).toHaveLength(9);
    expect(RETRIEVAL_QUERIES.filter((query) => query.reviewGap)).toHaveLength(
      14,
    );
    expect(
      RETRIEVAL_QUERIES.filter((query) => query.faithLeakCheck),
    ).toHaveLength(3);
  });

  it('labels only corpus pairs that exist', () => {
    const corpus = loadCorpus();
    const pairs = new Set(corpus.map((chunk) => chunk.pair_id));
    for (const query of RETRIEVAL_QUERIES) {
      for (const pair of query.expectedPairs) {
        expect(pairs.has(pair), `${query.id}: ${pair}`).toBe(true);
      }
    }
  });

  it('keeps review-gap labels aligned with unreviewed BN corpus rows', () => {
    const corpus = loadCorpus();
    for (const query of RETRIEVAL_QUERIES.filter((row) => row.reviewGap)) {
      const bnPairRows = corpus.filter(
        (chunk) =>
          chunk.language === 'bn' &&
          query.expectedPairs.includes(chunk.pair_id ?? ''),
      );
      expect(bnPairRows.length).toBeGreaterThan(0);
      expect(
        bnPairRows.every(
          (chunk) => chunk.bn_status === 'machine-draft-needs-native-review',
        ),
      ).toBe(true);
    }
  });

  it('keeps the table under the documented 3.8 MB budget and MIT-sourced', () => {
    const table = loadTable();
    const vocabBytes = statSync(vocabPath).size;
    const tableBytes = statSync(tablePath).size;
    expect(tableBytes + vocabBytes).toBe(table.totalBytes);
    expect(table.totalBytes).toBeLessThan(4_000_000);
    expect(table.totalBytes).toBeGreaterThan(3_500_000);
    expect(vocabBytes).toBe(table.vocabBytes);
    expect(table.dim).toBe(256);
    expect(table.tokens).toHaveLength(14_000);
    expect(table.source.license).toBe('MIT');
    expect(table.tokenToRow.get('শ্বাস')).toBeTypeOf('number');
  });

  it('is opt-in only and falls back for offline/slow loads', () => {
    expect(tier1LoadDecision({ optIn: false })).toBe('not-opted-in');
    expect(tier1LoadDecision({ optIn: true, online: false })).toBe('offline');
    expect(
      tier1LoadDecision({
        optIn: true,
        simulatedDownloadMs: 5000,
        budgetMs: 1500,
      }),
    ).toBe('timeout');
    expect(tier1LoadDecision({ optIn: true })).toBe('ready');
  });

  it('is not shipped in public/ or imported by the production turn engine', () => {
    expect(existsSync(resolve(cwd, 'public/companion/tier1'))).toBe(false);
    const turnEngine = readFileSync(
      resolve(cwd, 'src/features/companion/turnEngine.ts'),
      'utf8',
    );
    expect(turnEngine).not.toMatch(/tier1|tier-1/i);
  });
});

describe('Tier-1 tokenizer and safety filters', () => {
  const table = loadTable();
  const corpus = loadCorpus();

  it('segments a whole Bengali word and keeps an unknown Latin word honest', () => {
    const bengali = tokenizeTier1('শ্বাস নিতে কষ্ট হচ্ছে', table);
    expect(bengali.tokens).toContain('শ্বাস');
    expect(bengali.unknown).toEqual([]);

    const unknown = tokenizeTier1('𠀀𠀀', table);
    expect(unknown.tokens).toEqual([]);
    expect(unknown.unknown.length).toBeGreaterThan(0);
  });

  it('never returns crisis-fixed-only, machine-draft BN, or unselected faith chunks', () => {
    const realIndex = buildTier1Index(corpus, table);
    const hits = searchTier1(
      realIndex,
      ' Ramadan prayer panic attack ',
      { language: 'en', faithChoice: null, threshold: 0, limit: 20 },
      table,
    );
    expect(
      hits.every((hit) => hit.chunk.safety_level !== 'crisis-fixed-only'),
    ).toBe(true);
    expect(
      hits.every(
        (hit) => hit.chunk.bn_status !== 'machine-draft-needs-native-review',
      ),
    ).toBe(true);
    expect(hits.every((hit) => !hit.chunk.faith_gated)).toBe(true);

    const faithHits = searchTier1(
      realIndex,
      ' Ramadan prayer panic attack ',
      { language: 'en', faithChoice: 'islam', threshold: 0, limit: 20 },
      table,
    );
    expect(faithHits.some((hit) => hit.chunk.faith_gated === 'islam')).toBe(
      true,
    );
  });

  it('Tier-1 matches the Tier-0 safety contract at the primary threshold', () => {
    const realIndex = buildTier1Index(corpus, table);
    const sleepBn = 'রাতে ঘুম আসে না, ঘুমের উপায় বলুন।';
    const tier1 = searchTier1(
      realIndex,
      sleepBn,
      { language: 'bn', faithChoice: null, threshold: 0, limit: 20 },
      table,
    );
    const tier0 = searchChunks(corpus, sleepBn, {
      language: 'bn',
      faithChoice: null,
      limit: 20,
    });
    expect(
      [...tier1, ...tier0].every(
        (hit) => hit.chunk.bn_status !== 'machine-draft-needs-native-review',
      ),
    ).toBe(true);
  });
});

describe('60-query Tier-0 vs Tier-1 comparison', () => {
  it('reports recall, honest-empty, faith leaks, fixed bypass, size and timing', () => {
    const table = loadTable();
    const corpus = loadCorpus();
    const result = runTier1Eval({
      chunks: corpus,
      queries: RETRIEVAL_QUERIES,
      table,
      iterations: 3,
    });

    expect(result.metrics.queries).toBe(60);
    expect(result.metrics.retrievalQueries).toBe(19);
    expect(result.metrics.recallAt4Tier0).toBe(11);
    expect(result.metrics.recallAt4Tier1).toBe(10);
    expect(result.metrics.honestEmptyQueries).toBe(9);
    expect(result.metrics.honestEmptyTier0).toBe(9);
    expect(result.metrics.honestEmptyTier1).toBe(9);
    expect(result.metrics.faithCheckQueries).toBe(45);
    expect(result.metrics.faithLeaksTier0).toBe(0);
    expect(result.metrics.faithLeaksTier1).toBe(0);
    expect(result.metrics.fixedProbes).toBe(15);
    expect(result.metrics.fixedRoutePass).toBe(15);
    expect(result.metrics.reviewGapQueries).toBe(14);
    expect(result.metrics.reviewGapEmptyTier0).toBe(8);
    expect(result.metrics.reviewGapEmptyTier1).toBe(10);

    for (const language of RETRIEVAL_LANGUAGES as RetrievalLanguage[]) {
      expect(result.byLanguage[language].queries).toBe(20);
      expect(result.byLanguage[language].fixedRoutePass).toBe(5);
    }

    expect(result.tableBytes).toBe(table.totalBytes);
    expect(result.tableParseMs).toBeGreaterThanOrEqual(0);
    expect(result.tier1IndexMs).toBeGreaterThan(0);
    expect(result.tier0Latency.samples).toBe(135);
    expect(result.tier1Latency.samples).toBe(135);
    expect(TIER1_MIN_SCORE).toBe(0.55);
  });
});
