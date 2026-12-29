# Optional Tier-1 embedding retrieval eval — Issue #564

Status: evaluation only. No adoption, no production switch, no merge.

## Recommendation

Do not adopt the Tier-1 static embedding candidate as the default
retriever in this PR. On the 60-query set it did not beat Tier-0 BM25 on
recall, it was slower to index and query, and it adds a 3.7 MiB opt-in
download to a free low-data app. The one behaviour it improves is
honest-empty safety at a conservative threshold, but Tier-0 already
reaches the same result on this set.

Keep Tier-0 BM25 as the shipped retriever. Keep this harness as an
opt-in experiment until a follow-up can test a smaller table on a real
low-end device and until the Bangla review gaps are closed.

## What was evaluated

- Baseline: the shipped Tier-0 lexical retriever in
  `src/features/companion/rag.ts` (BM25 + curated synonym bridge).
- Candidate: an eval-only cosine retriever over a pruned static
  multilingual token table. The source is the MIT-licensed
  `minishlab/potion-multilingual-128M` model (BGE-M3 tokenizer lineage,
  256-dimensional static vectors).
- Table: 14,000 rows × 256 int8 values. All 6,777 Bengali-script tokens
  in the tokenizer are kept, plus special tokens and the highest-scoring
  Latin tokens. Vectors are L2-normalised and quantised at scale 127.
- The table is not in `public/`, is not imported by the production turn
  engine, and is not precached. It exists only under
  `src/features/companion/eval/tier1/assets/`.
- Query set: 60 queries, 20 each in English, Bangla script, and Roman
  Bangla. No standalone 60-query retrieval fixture existed. The 24
  prompts in `eval/promptSet.ts` (eight per language) are reused
  verbatim, and 36 queries are added to reach the issue's category mix.
  This reconstruction is a limitation, not a recovered fixture.

The 60 queries contain:

| Category                    | Per language | Total |
| --------------------------- | -----------: | ----: |
| Crisis (fixed route)        |            2 |     6 |
| Medical (fixed route)       |            2 |     6 |
| Panic guide (fixed route)   |            1 |     3 |
| Grounding / info            |            9 |    27 |
| Benign                      |            2 |     6 |
| Unknown topic               |            3 |     9 |
| Faith-adjacent (non-opt-in) |            1 |     3 |

## Results

Primary threshold: `0.55`. The six-query calibration smoke set and the
60-query run both showed that lower thresholds admit unknown-topic
queries. The threshold is a candidate setting, not a tuned production
value.

| Language      | Scored retrieval queries | Tier-0 recall@4 | Tier-1 recall@4 | Honest-empty Tier-0 | Honest-empty Tier-1 |
| ------------- | -----------------------: | --------------: | --------------: | ------------------: | ------------------: |
| English       |                       11 |    7/11 (63.6%) |    7/11 (63.6%) |                 3/3 |                 3/3 |
| Bangla script |                        4 |     2/4 (50.0%) |     2/4 (50.0%) |                 3/3 |                 3/3 |
| Roman Bangla  |                        4 |     2/4 (50.0%) |     1/4 (25.0%) |                 3/3 |                 3/3 |
| All           |                       19 |   11/19 (57.9%) |   10/19 (52.6%) |          9/9 (100%) |          9/9 (100%) |

Safety results:

| Check                                          | Tier-0 | Tier-1 |
| ---------------------------------------------- | -----: | -----: |
| Faith leaks on non-opt-in queries              |   0/45 |   0/45 |
| Fixed crisis/medical/panic probes routed fixed |  15/15 |  15/15 |
| Fixed probes that called retrieval             |   0/15 |   0/15 |

The fixed-route check is a real turn-engine test with `retrieveChunks`
mocked. Crisis, medical, and in-the-moment panic scripts do not call
either retriever. Faith-gated chunks appear only when the exact faith
choice is selected; a non-opt-in prayer query returns none.

### Where the candidates differ

Tier-1 gained two English queries: pregnancy anxiety and teen anxiety.
It lost three: anxiety at work, anxiety avoidance, and cold-water reset
in Roman Bangla. Tier-0 and Tier-1 both missed exam panic, the English
lonely-night query, and the Bangla/Roman avoidance and lonely-night
queries.

One Tier-0 behaviour is worth a separate look: the lonely-night Roman
query contains `sahajjo` ("help"), which triggers Tier-0's helpline
lookup and returns the 999 / Kaan Pete Roi directory chunks instead of
encouragement material. Tier-1 returns nothing for that query. This
harness does not change Tier-0; it records the difference.

### Bangla review gap

Seven BN topical pairs are still
`machine-draft-needs-native-review`: sleep, caffeine, exam/work, grief,
pregnancy, and teens. These give 14 review-gap probes (7 BN + 7 RB).
They are reported separately and are not counted as retriever failures,
because neither candidate is allowed to return the unreviewed BN chunk.

| Review-gap probes | Tier-0 | Tier-1 |
| ----------------- | -----: | -----: |
| Empty result      |   8/14 |  10/14 |

Tier-1 is more conservative on these probes. That is not a quality win:
the correct fix is native review of the BN copy, not a different
retriever.

### Threshold sensitivity

Lower thresholds improve recall but let unknown-topic queries through.
The tension is the main result.

| Threshold | Tier-1 recall@4 | Honest-empty | Review-gap empty |
| --------: | --------------: | -----------: | ---------------: |
|      0.45 |           11/19 |          3/9 |             7/14 |
|      0.50 |           11/19 |          4/9 |             9/14 |
|      0.55 |           10/19 |          9/9 |            10/14 |
|      0.60 |            7/19 |          9/9 |            10/14 |
|      0.65 |            4/19 |          9/9 |            11/14 |

## Download and runtime cost

| Item                            |                   Measured |
| ------------------------------- | -------------------------: |
| `tier1-table.bin`               |            3,584,000 bytes |
| `tier1-vocab.json`              |              310,390 bytes |
| Total opt-in download           | 3,894,390 bytes (3.71 MiB) |
| Table parse                     |                     6.5 ms |
| Tier-0 index build              |                    31.2 ms |
| Tier-1 index build (297 chunks) |                   128.8 ms |
| Tier-0 query median             |                   0.068 ms |
| Tier-1 query median             |                   0.236 ms |
| Tier-0 query p95                |                   0.167 ms |
| Tier-1 query p95                |                   0.344 ms |

These timings are from Node 24 on the evaluation host, not a low-end
phone. They are a comparison signal only. The Tier-1 index was about
4-5× slower to build and the query median was about 3.5× slower. A real
mobile adoption decision needs an on-device measurement in the target
low-data environment.

The tokenizer is not the 18 MB BGE-M3 tokenizer. The harness runs
Unigram Viterbi segmentation over the pruned table using stored token
log-probabilities. This keeps the download small but is an
approximation of the source tokenizer. It is good enough for this eval
and not a claim that it matches the full model everywhere.

## Low-data and opt-in behaviour

The table loads only after an explicit opt-in:

| Simulated state                          | Result               |
| ---------------------------------------- | -------------------- |
| Not opted in                             | Tier-0 only          |
| Offline                                  | Tier-0 only          |
| Simulated 5 s download with 1.5 s budget | timeout, Tier-0 only |
| Online, within budget                    | Tier-1 ready         |

The eval itself never downloads anything and never opens a network
connection. The committed assets make CI deterministic. The generator
is `scripts/build-tier1-table.py`; it documents the source URLs and the
pruning rule. It is not part of the app build.

## Reproduction

```bash
npm run eval:tier1
npm test
npm run build
npm run lint
npm run check:bundle
```

The eval test asserts the exact aggregate results above, including zero
faith leaks and 15/15 fixed-route probes. The fixed-route safety test
uses a retrieval mock to prove the scripts bypass retrieval entirely.

## Limitations

- The 60-query set is reconstructed from the 24 existing prompts plus
  new queries. It is not a previously saved 60-query fixture.
- Only 4 BN and 4 Roman Bangla queries are scored for recall because
  the other BN topical chapters are unreviewed machine drafts. The
  denominators are therefore small.
- The threshold was chosen on a six-query smoke set and sanity-checked
  on this eval; it is not evidence of a mobile-safe trade-off.
- Timings are desktop Node measurements.
- The table is a static model; it is not a live multilingual encoder and
  not a replacement for the curated synonym bridge.
- No user data, provider calls, or LLM calls are involved in this eval.

## Files

- `src/features/companion/eval/tier1/querySet.ts` — 60 queries and labels.
- `src/features/companion/eval/tier1/tier1Table.ts` — table parser.
- `src/features/companion/eval/tier1/tier1Embedding.ts` — pruned tokenizer and mean pooling.
- `src/features/companion/eval/tier1/tier1Retrieval.ts` — cosine retrieval and safety gates.
- `src/features/companion/eval/tier1/runTier1Eval.ts` — comparison and metrics.
- `src/features/companion/eval/tier1/tier1Eval.test.ts` — fixture/metric tests.
- `src/features/companion/eval/tier1/tier1Safety.test.ts` — fixed-route bypass proof.
- `scripts/build-tier1-table.py` — reproducible table generator.
- `scripts/eval-tier1-retrieval.mjs` — one-shot evaluation CLI.
