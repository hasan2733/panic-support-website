# On-device semantic search design (#434)

Status: **decision needed — no model shipped.** The evaluation harness
(`src/lib/semanticSearchEval.ts`) and a measured keyword baseline land
first, so any future model choice is judged on evidence. Until the
maintainer picks a model and it passes the gates below, the shipped
behaviour stays the existing encrypted local keyword search
(`src/lib/localSearch.ts`: EN / Bangla script / Roman-Bangla phonetic +
synonyms, in-memory index, progress + cancel).

Crisis surfaces are untouched by this work: 999 stays first and visible, and
Kaan Pete Roi 09612-119911 (daily 3pm–3am, not free, not 24/7) keeps its
honest label wherever it appears. Search must never block crisis help.

## What exists today

- The search index is rebuilt **strictly in memory** from already-decrypted
  records and is never written to `localStorage`, IndexedDB, Firestore,
  analytics or exports. That decision (leakage of token statistics,
  stale-index resurrection after edits/wipes, instant wipe/PIN removal)
  is documented in `src/lib/localSearch.ts` and applies a fortiori to
  embeddings, which encode meaning similarity of private entries.
- Baseline on synthetic fixtures (`src/lib/semanticSearchEval.test.ts`):
  exact/remembered-word recall@5 is 1.0 across EN, Bangla script and
  Roman Bangla; paraphrase-only queries (no shared content words) are
  the known gap a semantic model would have to close.

## Decisions the maintainer must make

1. **Model + size + licence.** Which local embedding model, what download
   size is acceptable on low-end phones and 2G connections, and is its
   licence compatible with this free/open-source app? Small multilingual
   models are typically tens of megabytes even quantized — orders of
   magnitude above the current bundle budgets — so this is a product
   decision, not an implementation detail. Licence and exact size must
   be verified from the model's own card before any code lands.
2. **Embedding privacy.** Recommended: memory-only, exactly like the
   current index — computed after unlock from decrypted records, dropped
   on lock/wipe/logout, never persisted, never synced, never exported.
   Persisted-encrypted embeddings would need a fresh threat-model review
   (similarity leakage, stale vectors after edits, guest-scope rules).
3. **Bangla / Roman-Bangla quality.** Most small embedding models are
   weakest exactly where this app is strongest. A candidate must beat
   the keyword baseline on the synthetic EN/BN/Roman fixtures — no
   regression in any language — before it can be offered.
4. **Delivery.** Lazy, explicit opt-in download only; never in the
   precache, never in the entry/companion chunks, with a clear size
   warning and a delete-model control. Keyword search remains the
   fallback whenever the model is absent, declined, or fails to load.

## Ship gates (all must pass)

- `meetsSemanticShipGate` in `src/lib/semanticSearchEval.ts`: exact-match
  recall does not regress, paraphrase recall improves by at least 0.30,
  and no language (EN / BN / Roman-Bangla) regresses, all measured on
  the same synthetic fixtures as the baseline. Fixtures must grow with
  real failure examples (synthetic text only — never real entries).
- Bundle/precache budgets unchanged; model bytes are opt-in only.
- Privacy invariants: embeddings memory-only (or a reviewed design if
  persisted), deleted with entries, gone on wipe/lock/logout, absent
  from exports and analytics, guest scope never sees account entries.
- Low-end performance: indexing and query latency measured on a
  low-end-device-sized dataset, with progress + cancel like the current
  index build; no jank in Panic Mode paths.
- EN/BN parity for every new string; no diagnosis or treatment claims.

## Recommendation

Keep keyword search as the shipped behaviour. If semantic search is
wanted, pick a model against decision 1, run it through the harness
offline first, and only then build the opt-in download + memory-only
embedding path behind the gates above. #434 stays open until that
decision is made; this document plus the harness are the preparatory
work, not a claim that semantic search exists.

## Spike evidence (2026-12-30, #434 design + spike)

The preparatory harness above now has a measured candidate run on
personal-entry-style fixtures, reusing the Tier-1 static table already
in the repo from the #603 companion-RAG evaluation
(`docs/TIER1_RETRIEVAL_EVAL.md`: 14,000 × 256 int8, 3.71 MiB opt-in
download, MIT `minishlab/potion-multilingual-128M` lineage). Spike
code is eval-only (`src/lib/semanticSpike434.test.ts`, synthetic text
only, no shipped UI, no model bytes added).

Fixture: 200 synthetic entries (18 topical EN/Bangla/Roman-Bangla
entries + 182 distractors), 20 queries (10 exact/remembered-word,
10 paraphrase-only), recall@5.

| Ranker | Exact recall@5 | Paraphrase recall@5 | MRR | EN | BN | Roman-BN |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shipped keyword (phonetic + synonyms) | 1.00 | 0.70 | 0.79 | 0.63 | 1.00 | 1.00 |
| Tier-1 static embeddings alone | 1.00 | 0.80 | 0.83 | 0.88 | 1.00 | 0.83 |
| Hybrid (reciprocal-rank fusion) | 1.00 | 0.80 | 0.84 | 0.75 | 1.00 | 1.00 |

Ship-gate verdict: **fail**. Hybrid paraphrase improves +0.10, not the
required +0.30; Tier-1 alone regresses Roman Bangla (1.00 → 0.83).
The shipped keyword search is already perfect on Bangla-script and
Roman-Bangla fixtures because of its curated cross-script synonym
groups — the remaining gap is English paraphrase (keyword misses
"fear of failing the test", "overwhelmed by loud crowded place",
"stress from boss and time pressure"; hybrid still misses two).

Scale probe (1,000 synthetic entries, desktop Node, comparison signal
only — not a low-end phone): keyword index build ~12 ms, query
~0.3 ms; Tier-1 embed-all ~110–165 ms, query ~2.7–4.0 ms. Vector
memory is 1 KiB/entry as float32 (256 dims) or 256 B/entry int8 —
1,000 entries ≈ 1 MiB / 256 KiB, acceptable; the table download
(3.71 MiB) and ranking quality are the costs, not vector storage.

### Candidate approaches compared

| Approach | Download | Licence | Expected quality | Verdict |
| --- | ---: | --- | --- | --- |
| A. Reuse Tier-1 static table (pruned potion-multilingual) | 3.71 MiB opt-in | MIT | Measured above: +0.10 paraphrase hybrid, Roman regression alone | Does not pass gate today |
| B. Small multilingual transformer (e.g. multilingual-e5-small / paraphrase-multilingual-MiniLM-L12-v2, 118M params, 384 dims, Bangla listed) | ~118 MB int8 ONNX + ~9–17 MB tokenizer | MIT / Apache-2.0 | Likely best paraphrase quality, unmeasured here; vocabulary-pruned EN+BN builds could shrink this but are unbuilt/unverified | Size is ~30× option A; hard to justify for a free low-data app without a maintainer size decision |
| C. Keyword upgrade: expand synonym groups from failure fixtures, add stemming-lite + title/tag boosting | 0 | — | Directly targets the measured English-paraphrase misses; BN/Roman already 1.00 | Recommended next step; re-run spike fixtures after each expansion |
| D. Hashing / character n-gram vectors | 0 | — | Captures spelling variants, not meaning; phonetic key already covers Roman variants | Not a semantic answer |

Sources for B (checked 2026-12-30, verify again before any adoption):
model cards/listings for `intfloat/multilingual-e5-small` (MIT, 118M
params, 384 dims, Bangla in language list, ~118 MB quantized ONNX)
and `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`
(Apache-2.0, 118M params, 384 dims, ~118 MB int8 ONNX). No model was
downloaded for this spike.

### Embedding privacy and index lifecycle (design)

Embeddings leak content: nearest-neighbour structure and inversion
attacks can recover topics and sometimes near-verbatim text from
vectors, so a stored vector index is private data, not metadata.

- **Recommended: memory-only**, identical to the shipped keyword
  index. Vectors are computed after unlock from already-decrypted
  entries, held in memory, dropped on lock / wipe / logout / flag-off,
  never written to localStorage/IndexedDB/Firestore, never synced,
  never exported, never in analytics. Entry edit/delete simply
  rebuilds or patches the in-memory set; nothing stale can resurrect.
- Persisted-encrypted vectors (only if rebuild cost ever forces it)
  would need: AES-256-GCM per vector with a per-collection HKDF
  subkey under the E2EE vault key (`src/lib/e2ee.ts` patterns),
  AAD binding uid + collection + doc id + model version, deletion in
  the same transaction as entry deletion, wipe on vault reset, and a
  fresh threat-model review. Guest scope must never see account
  entries or their vectors. This is explicitly not recommended now:
  measured rebuild is ~110–165 ms per 1,000 entries on desktop, and
  even 10× slower on a low-end phone it is a progress-bar cost, not
  a reason to persist leakage-prone data.
- Model bytes, if ever adopted, are public data: opt-in download,
  integrity-pinned, deletable, never precached, size warning EN/BN.

### Phased plan

1. **Now:** expand keyword synonyms from the spike failure fixtures
   (option C), grow fixtures with synthetic failure examples, keep
   the gate. No download, no privacy change.
2. **If paraphrase gap remains:** maintainer picks a size budget;
   evaluate a vocabulary-pruned EN+BN transformer or a smaller static
   table offline through this harness before any UI work.
3. **Only after gate passes:** opt-in download + memory-only vectors
   + hybrid ranking behind a setting, keyword fallback always,
   EN/BN parity strings, 360/390 px screenshots, low-end latency
   measured on a real device.

### Decisions for the maintainer

1. Accept option C first (synonym expansion, zero download), or set a
   model download budget (3.71 MiB static vs ~118 MB transformer)?
2. Confirm memory-only vectors (recommended) vs persisted-encrypted.
3. Is English paraphrase the priority gap, given BN/Roman fixtures
   already score 1.00 with keyword search?
4. Fixture growth: approve adding synthetic failure examples as they
   are found (never real entries).
