/**
 * #434 spike (eval-only, not shipped UI): personal-entry ranking
 * comparison on synthetic fixtures — shipped keyword search vs the
 * Tier-1 static token table from #603 vs reciprocal-rank hybrid.
 * Numbers are logged for docs/SEMANTIC_SEARCH_DESIGN.md; the ship
 * gate verdict is recorded there, not asserted here, because a
 * failing candidate is a valid spike result.
 */
// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  embedTier1Text,
} from '../features/companion/eval/tier1/tier1Embedding';
import { parseTier1Table } from '../features/companion/eval/tier1/tier1Table';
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

const cwd = (globalThis as unknown as { process: { cwd(): string } }).process
  .cwd();

function loadTable() {
  const bytes = readFileSync(
    resolve(cwd, 'src/features/companion/eval/tier1/assets/tier1-table.bin'),
  );
  const vocab = readFileSync(
    resolve(cwd, 'src/features/companion/eval/tier1/assets/tier1-vocab.json'),
    'utf8',
  );
  return parseTier1Table(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    vocab,
  );
}

const doc = (id: string, title: string, body: string, n: number): SearchDoc => ({
  id,
  source: 'journal',
  title,
  body,
  createdAt: n,
});

// Synthetic personal entries only — never real journal text.
const docs: SearchDoc[] = [
  doc('bus', 'Crowded bus ride', 'heart racing chest tight in the crowd, wanted to get off', 1),
  doc('night', 'রাতে ঘুম আসছে না', 'খুব ভয় লাগছে বুক ধড়ফড় করছে ঘুম ভেঙে যাচ্ছে', 2),
  doc('office', 'Office meeting', 'khub bhoy lagchilo ghum kom hoyeche buk dhorphor kore', 3),
  doc('exam', 'Exam tomorrow', 'studying all evening, worried I will forget everything in the hall', 4),
  doc('walk', 'Morning walk', 'walking by the lake felt peaceful and calm, birds singing', 5),
  doc('mother', 'মায়ের সাথে কথা', 'মা ফোন করেছিলেন, কথা বলে মনটা হালকা লাগল', 6),
  doc('tea', 'Cha sokale', 'sokale cha kheye janalar pashe boshe chilam, mon shanto', 7),
  doc('market', 'Market noise', 'too many people shouting, head spinning, left early', 8),
  doc('breathing', 'শ্বাসের অনুশীলন', 'ধীরে ধীরে শ্বাস নিলাম, শরীরটা শান্ত হলো', 9),
  doc('doctor', 'Doctor visit', 'waiting room anxiety about test results and blood pressure', 10),
  doc('friend', 'Bondhur sahajjo', 'bondhu pashe chilo bole sahos pelam, eka laglo na', 11),
  doc('deadline', 'Work deadline', 'project submission pressure, manager asking for updates hourly', 12),
  doc('rain', 'বৃষ্টির দিন', 'বৃষ্টি দেখে জানালায় বসে ছিলাম, মন ভালো লাগছিল', 13),
  doc('lift', 'Lift e atke', 'lift bondho hoye gechilo, dom bondho lagchilo khub', 14),
  doc('sleep-good', 'Slept well', 'eight hours sleep, woke fresh and energetic today', 15),
  doc('traffic', 'জ্যামে আটকে', 'রাস্তায় অনেক জ্যাম, দেরি হয়ে যাচ্ছিল, অস্থির লাগছিল', 16),
  doc('prayer-calm', 'Namaz er por', 'namaz pore mon ta onek shanto laglo, dua korlam', 17),
  doc('coffee', 'Too much coffee', 'three cups coffee, hands shaking, cannot sit still', 18),
];

const cases: EvalCase[] = [
  { id: 'en-exact-bus', language: 'en', query: 'heart racing crowd', relevantIds: ['bus'] },
  { id: 'en-exact-exam', language: 'en', query: 'exam forget studying', relevantIds: ['exam'] },
  { id: 'en-exact-doctor', language: 'en', query: 'doctor test results anxiety', relevantIds: ['doctor'] },
  { id: 'en-exact-coffee', language: 'en', query: 'coffee hands shaking', relevantIds: ['coffee'] },
  { id: 'bn-exact-night', language: 'bn', query: 'ঘুম ভয় বুক', relevantIds: ['night'] },
  { id: 'bn-exact-breathing', language: 'bn', query: 'শ্বাস শান্ত', relevantIds: ['breathing'] },
  { id: 'bn-exact-mother', language: 'bn', query: 'মা ফোন মন', relevantIds: ['mother'] },
  { id: 'roman-exact-office', language: 'roman-bn', query: 'bhoy ghum buk', relevantIds: ['office'] },
  { id: 'roman-exact-friend', language: 'roman-bn', query: 'bondhu sahos eka', relevantIds: ['friend'] },
  { id: 'roman-exact-lift', language: 'roman-bn', query: 'lift dom bondho', relevantIds: ['lift'] },
  // Paraphrase-only: meaning queries without the doc's content words.
  { id: 'en-para-bus', language: 'en', query: 'panic in public transport', relevantIds: ['bus'], paraphraseOnly: true },
  { id: 'en-para-exam', language: 'en', query: 'fear of failing the test', relevantIds: ['exam'], paraphraseOnly: true },
  { id: 'en-para-market', language: 'en', query: 'overwhelmed by loud crowded place', relevantIds: ['market'], paraphraseOnly: true },
  { id: 'en-para-deadline', language: 'en', query: 'stress from boss and time pressure', relevantIds: ['deadline'], paraphraseOnly: true },
  { id: 'bn-para-night', language: 'bn', query: 'রাতে আতঙ্কে জেগে ওঠা', relevantIds: ['night'], paraphraseOnly: true },
  { id: 'bn-para-traffic', language: 'bn', query: 'যানজটে দেরি হওয়ার দুশ্চিন্তা', relevantIds: ['traffic'], paraphraseOnly: true },
  { id: 'bn-para-rain', language: 'bn', query: 'বরষা দেখে প্রশান্তি', relevantIds: ['rain'], paraphraseOnly: true },
  { id: 'roman-para-office', language: 'roman-bn', query: 'kaje boshe atonko lagchilo', relevantIds: ['office'], paraphraseOnly: true },
  { id: 'roman-para-lift', language: 'roman-bn', query: 'bondho jaygay atke shash koshto', relevantIds: ['lift'], paraphraseOnly: true },
  { id: 'roman-para-tea', language: 'roman-bn', query: 'vor bela gorom paniyo kheye aram', relevantIds: ['tea'], paraphraseOnly: true },
];

// 182 distractor entries so recall@5 is not trivially easy on an
// 18-doc corpus; topics rotate EN/BN/Roman like real mixed entries.
const distractorTopics: Array<[string, string]> = [
  ['Grocery list', 'rice lentils eggs soap bought from the shop'],
  ['বাজার', 'চাল ডাল তেল কিনলাম দোকান থেকে'],
  ['Ranna', 'ajke dim bhaji ar dal ranna korlam'],
  ['Bus fare', 'ticket price increased again this month'],
  ['বিদ্যুৎ বিল', 'এই মাসে বিল বেশি এসেছে'],
  ['Phone recharge', 'mobile balance sesh hoye gechilo'],
  ['Laundry day', 'washed clothes and cleaned the room'],
  ['পড়াশোনা', 'গণিতের অধ্যায় শেষ করলাম আজ'],
  ['Cricket match', 'bondhuder sathe khela dekhlam rate'],
  ['Weather hot', 'very hot afternoon, fan running all day'],
];
const allDocs: SearchDoc[] = [
  ...docs,
  ...Array.from({ length: 182 }, (_, i) => {
    const [title, body] = distractorTopics[i % distractorTopics.length];
    return doc(`distractor-${i}`, `${title} ${i}`, `${body} note ${i}`, 100 + i);
  }),
];

describe('#434 semantic spike: keyword vs tier1 static vs hybrid', () => {
  it('measures ranking, latency and memory on synthetic entries', () => {
    const table = loadTable();
    const keywordIndex = buildLocalSearchIndex(allDocs);
    const keyword = (q: string, limit: number) =>
      queryLocalSearch(keywordIndex, q, { limit }).map((r) => r.doc.id);

    const docVectors = allDocs.map((d) => ({
      id: d.id,
      vector: embedTier1Text(`${d.title} ${d.body}`, table).vector,
    }));
    const tier1 = (q: string, limit: number) => {
      const qv = embedTier1Text(q, table).vector;
      return docVectors
        .map((d) => ({ id: d.id, score: cosineSimilarity(qv, d.vector) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((d) => d.id);
    };
    const hybrid = (q: string, limit: number) => {
      const scores = new Map<string, number>();
      for (const list of [keyword(q, 10), tier1(q, 10)]) {
        list.forEach((id, i) =>
          scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + i + 1)),
        );
      }
      return [...scores.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
    };

    const reports = {
      keyword: runSearchEval(keyword, cases, 5),
      tier1: runSearchEval(tier1, cases, 5),
      hybrid: runSearchEval(hybrid, cases, 5),
    };

    // Scale probe: 1,000 synthetic entries, index + query latency.
    const many: SearchDoc[] = Array.from({ length: 1000 }, (_, i) => ({
      ...docs[i % docs.length],
      id: `doc-${i}`,
      createdAt: i,
    }));
    const t0 = performance.now();
    const bigKeyword = buildLocalSearchIndex(many);
    const keywordBuildMs = performance.now() - t0;
    const t1 = performance.now();
    const bigVectors = many.map(
      (d) => embedTier1Text(`${d.title} ${d.body}`, table).vector,
    );
    const tier1BuildMs = performance.now() - t1;
    const t2 = performance.now();
    for (let i = 0; i < 50; i += 1)
      queryLocalSearch(bigKeyword, 'heart racing crowd', { limit: 5 });
    const keywordQueryMs = (performance.now() - t2) / 50;
    const t3 = performance.now();
    for (let i = 0; i < 50; i += 1) {
      const qv = embedTier1Text('panic in public transport', table).vector;
      bigVectors
        .map((v) => cosineSimilarity(qv, v))
        .sort((a, b) => b - a)
        .slice(0, 5);
    }
    const tier1QueryMs = (performance.now() - t3) / 50;

    const summary = {
      docs: allDocs.length,
      cases: cases.length,
      keyword: {
        exact: reports.keyword.exact.meanRecallAtK,
        paraphrase: reports.keyword.paraphrase.meanRecallAtK,
        mrr: reports.keyword.meanReciprocalRank,
        byLanguage: reports.keyword.byLanguage,
      },
      tier1: {
        exact: reports.tier1.exact.meanRecallAtK,
        paraphrase: reports.tier1.paraphrase.meanRecallAtK,
        mrr: reports.tier1.meanReciprocalRank,
        byLanguage: reports.tier1.byLanguage,
        gate: meetsSemanticShipGate(reports.keyword, reports.tier1),
      },
      hybrid: {
        exact: reports.hybrid.exact.meanRecallAtK,
        paraphrase: reports.hybrid.paraphrase.meanRecallAtK,
        mrr: reports.hybrid.meanReciprocalRank,
        byLanguage: reports.hybrid.byLanguage,
        gate: meetsSemanticShipGate(reports.keyword, reports.hybrid),
      },
      scale1000: {
        keywordBuildMs,
        tier1BuildMs,
        keywordQueryMs,
        tier1QueryMs,
        vectorBytesFloat32PerDoc: table.dim * 4,
        vectorBytesInt8PerDoc: table.dim,
        dim: table.dim,
      },
      misses: {
        keyword: reports.keyword.cases.filter((c) => c.recallAtK === 0).map((c) => c.caseId),
        tier1: reports.tier1.cases.filter((c) => c.recallAtK === 0).map((c) => c.caseId),
        hybrid: reports.hybrid.cases.filter((c) => c.recallAtK === 0).map((c) => c.caseId),
      },
    };
    console.log(`[434-spike] ${JSON.stringify(summary, null, 1)}`);
    expect(reports.keyword.exact.meanRecallAtK).toBeGreaterThan(0.8);
    expect(bigVectors).toHaveLength(1000);
  });
});
