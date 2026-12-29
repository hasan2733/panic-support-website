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
