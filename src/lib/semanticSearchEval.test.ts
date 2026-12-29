/**
 * #434: baseline measurement of the shipped keyword search on
 * synthetic EN / Bangla / Roman-Bangla fixtures, plus the ship
 * gate a future embedding candidate must pass. Paraphrase cases
 * document the known keyword gap honestly — they are expected to
 * score low until a model is chosen and passes the gate.
 */
import { describe, expect, it } from 'vitest';
import {
  buildLocalSearchIndex,
  queryLocalSearch,
  type SearchDoc,
} from './localSearch';
import {
  meetsSemanticShipGate,
  runSearchEval,
  type EvalCase,
} from './semanticSearchEval';

const docs: SearchDoc[] = [
  {
    id: 'bus',
    source: 'journal',
    title: 'Crowded bus ride',
    body: 'My heart was racing and my chest felt tight in the crowd',
    createdAt: 1,
  },
  {
    id: 'night',
    source: 'journal',
    title: 'রাতে ঘুম আসছে না',
    body: 'খুব ভয় লাগছে, বুক ধড়ফড় করছে, ঘুম ভেঙে যাচ্ছে',
    createdAt: 2,
  },
  {
    id: 'office',
    source: 'journal',
    title: 'Office meeting',
    body: 'khub bhoy lagchilo, ghum kom hoyeche, buk dhorphor kore',
    createdAt: 3,
  },
  {
    id: 'walk',
    source: 'quick',
    title: 'Morning walk',
    body: 'Walking by the lake in the morning felt peaceful and calm',
    createdAt: 4,
  },
];

const cases: EvalCase[] = [
  {
    id: 'en-exact',
    language: 'en',
    query: 'heart racing crowd',
    relevantIds: ['bus'],
  },
  { id: 'bn-exact', language: 'bn', query: 'ঘুম ভয়', relevantIds: ['night'] },
  {
    id: 'roman-exact',
    language: 'roman-bn',
    query: 'bhoy ghum',
    relevantIds: ['office'],
  },
  // Meaning-only: no shared content words with the relevant doc.
  {
    id: 'en-paraphrase',
    language: 'en',
    query: 'panic in public transport',
    relevantIds: ['bus'],
    paraphraseOnly: true,
  },
  {
    id: 'bn-paraphrase',
    language: 'bn',
    query: 'রাতে আতঙ্কে জেগে ওঠা',
    relevantIds: ['night'],
    paraphraseOnly: true,
  },
  {
    id: 'roman-paraphrase',
    language: 'roman-bn',
    query: 'rate atonke jege utha',
    relevantIds: ['office'],
    paraphraseOnly: true,
  },
];

const keywordSearch = () => {
  const index = buildLocalSearchIndex(docs);
  return (query: string, limit: number) =>
    queryLocalSearch(index, query, { limit }).map((r) => r.doc.id);
};

describe('semantic search eval harness (#434)', () => {
  it('measures the shipped keyword baseline per language', () => {
    const report = runSearchEval(keywordSearch(), cases, 5);
    // Exact/remembered-word search works in all three scripts.
    expect(report.exact.meanRecallAtK).toBe(1);
    expect(report.byLanguage.en.cases).toBe(2);
    expect(report.byLanguage.bn.cases).toBe(2);
    expect(report.byLanguage['roman-bn'].cases).toBe(2);
    // The paraphrase gap is real and recorded, not hidden: this
    // is the number a semantic candidate must beat via the gate.
    expect(report.paraphrase.meanRecallAtK).toBeLessThan(1);
  });

  it('empty query returns nothing', () => {
    expect(keywordSearch()('', 5)).toEqual([]);
    expect(keywordSearch()('   ', 5)).toEqual([]);
  });

  it('ship gate rejects a candidate that only matches the baseline', () => {
    const baseline = runSearchEval(keywordSearch(), cases, 5);
    const same = runSearchEval(keywordSearch(), cases, 5);
    const gate = meetsSemanticShipGate(baseline, same);
    expect(gate.ok).toBe(false);
    expect(gate.failures.join(' ')).toMatch(/paraphrase/);
  });

  it('ship gate accepts a candidate that wins paraphrase, keeps exact', () => {
    const baseline = runSearchEval(keywordSearch(), cases, 5);
    // Synthetic perfect candidate (fixture oracle) to prove the
    // gate arithmetic, not a model claim.
    const oracle = (query: string) =>
      cases.find((c) => c.query === query)?.relevantIds.slice() ?? [];
    const candidate = runSearchEval(
      (q, limit) => oracle(q).slice(0, limit),
      cases,
      5,
    );
    expect(meetsSemanticShipGate(baseline, candidate)).toEqual({
      ok: true,
      failures: [],
    });
  });

  it('ship gate rejects exact-match regression in any language', () => {
    const baseline = runSearchEval(keywordSearch(), cases, 5);
    const candidate = runSearchEval(() => ['walk'], cases, 5);
    const gate = meetsSemanticShipGate(baseline, candidate);
    expect(gate.ok).toBe(false);
    expect(gate.failures.length).toBeGreaterThan(1);
  });
});
