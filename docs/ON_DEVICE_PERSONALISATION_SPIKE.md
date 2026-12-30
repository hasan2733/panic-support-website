# On-device personalisation spike (#453)

Status: **research report only — no production personalisation code.**
Audited against main `526f504` on 2026-12-30.

Crisis boundary, stated first because everything else is subordinate to
it: **999 (free, 24 hours) stays first and visible**, and Kaan Pete Roi
09612-119911 (daily 3pm–3am, not free, not 24/7) keeps its honest label.
Personalisation must never suppress, delay, reorder, or hide emergency
guidance, and must never rank tools during a red-flag flow. Nothing in
this report is a diagnosis, treatment, or prediction claim.

## Headline finding: most of this already exists

The spike's premise — "how could the app personalise on-device?" — is
largely answered by shipped code. Building a new personalisation layer
would duplicate three existing systems:

| Existing system | What it already does | Where |
| --- | --- | --- |
| Adaptive Panic Support Engine | Transparent rule-based ranking of 8 calm techniques from feeling / symptoms / intensity / environment / style / non-breathing preference. Every suggestion carries reason codes. "Helped / didn't help" feedback nudges ranking within a hard cap (`FEEDBACK_SCORE_CAP = 6`). Red-flag symptoms (chest pain, hard to breathe) return **zero recommendations** and an urgent 999-first state — ranking is suppressed, not merely down-ranked. | `src/lib/adaptivePanic.ts`, `src/components/AdaptivePanic.tsx` |
| Coping effectiveness | Canonical "did this help?" store: before/after distress ratings, helpful answers, 30d/90d/all windows, per-technique summaries, and a ranking gate (`MIN_RATED_FOR_RANKING = 3`) so sparse data is labelled insufficient instead of ranked. AES-GCM encrypted at rest; signed-in entries sync, guest entries stay device-only. | `src/lib/copingEffectiveness.ts`, `src/lib/copingFeedback.ts` |
| Personal Panic Pattern Intelligence | Descriptive episode patterns: frequency, intensity/duration distributions, time-of-day / weekday / context / symptom / what-helped recurrence — always with denominators and an uncertainty tier (`insufficient` < 5, `early` < 12, `clearer` ≥ 12 answered episodes). A bucket is "recurring" only at count ≥ 3 **and** share ≥ 1/3. Free text is never interpreted; context recurrence uses the user's exact normalised wording. | `src/report/episodePatterns.ts`, `src/report/EpisodePatternPanel.tsx` |

Supporting pieces also exist: pinned toolbox (explicit user choice,
encrypted, max 6, Calm space and Reach out are not pinnable so they can
never be hidden), calm setup (non-breathing preference, personal plan),
tool feedback + on-device open counts (encrypted, device-local, never
synced), and routine reminders with quiet hours. In other words:
tool surfacing, breathing preference, reminder timing, and pattern
summaries are all already personalised — by explicit choice and
transparent rules, on-device, with journal/episode content never sent
anywhere for inference.

**Overlap verdict:** a new personalisation subsystem is not needed. The
only genuinely open question is whether a learned model could rank
*better* than the rules above. The rest of this report answers that.

## Candidate approaches compared

Estimates are for this app's actual constraints: entry budget 240 kB
gzip, precache budget 400 kB gzip, AdaptivePanic chunk budget 9 kB gzip
(measured 6.9 kB), crisis route under 50 kB transferred. Low-end
reference: 2 GB RAM Android Go-class phone, slow 3G/2G data, small
battery. Figures marked "estimate" are order-of-magnitude, not measured
on a device — no model was downloaded for this spike.

| Approach | Download / bundle | Memory | Battery / CPU | Low-end behaviour | Explainability |
| --- | --- | --- | --- | --- | --- |
| A. Heuristics / rule ranking (shipped) | 0 — already in the 6.9 kB AdaptivePanic chunk | negligible (counts for 8 techniques) | negligible; microseconds per rank | instant, offline, precached | full: reason codes per suggestion |
| B. Richer heuristics: recency-weighted feedback, time-of-day / environment context buckets, bandit-style exploration | ~1–3 kB gzip estimate, same chunk if kept dependency-free | negligible (small count tables) | negligible | instant, offline | full if reason codes are kept |
| C. Tiny hand-rolled classifier in plain JS/WASM (logistic regression / naive Bayes over structured features, weights as JSON) | ~5–30 kB estimate for weights + inference code | < 1 MB | negligible per inference; training is the cost (see below) | fine | partial: feature weights can be shown, but per-suggestion reasons get murkier |
| D. Static embedding table (Tier-1, already evaluated for #434) | 3.71 MiB opt-in download | 256 B–1 KiB per embedded entry | embed-all ~110–165 ms per 1,000 entries on desktop Node (measured, #434); several× slower on low-end | download is the barrier on 2G; inference itself is cheap | poor for ranking: similarity is not a reason |
| E. Small transformer via ONNX Runtime Web / Transformers.js | runtime alone ~12.8 MB raw / ~3.3 MB gzip (WASM-only build); a small quantized embedding model ~23 MB q8, a classifier ~68 MB q8 (checked 2026-12-30, verify before any adoption) | tens of MB working set; tab-crash risk reported on phones | seconds of CPU per cold load + compile; inference per call is small but session creation is not | poor: multi-MB download, RAM pressure, single-threaded WASM unless cross-origin isolation headers are added | poor |

Notes on E: multi-threaded WASM needs `SharedArrayBuffer`, which needs
COOP/COEP cross-origin isolation — a site-wide header change with its
own breakage surface (embeds, third-party assets). WebGPU would help
speed but not download size or RAM, and support is uneven on low-end
Android. A dedicated hand-written WASM kernel can be tiny (tens of kB),
but that means owning a bespoke ML runtime — maintenance cost wildly
out of proportion to ranking 8 techniques.

The deeper problem with C–E is not size, it is **training data**. A
learned ranker needs labelled outcomes: which tool helped, in which
context. The app has exactly one such signal — coping feedback — and
it is sparse by design (a person in distress should not be asked to
rate everything). Per user, the ranking gate already treats < 3 ratings
per technique as insufficient. A model trained per-user on that little
data will mostly learn noise; a model trained across users would need
journal/episode data to leave the device, which this issue forbids.
Embeddings (D/E) additionally invite reading journal free text for
features — the highest-sensitivity data in the app — for a ranking
problem that structured fields already cover.

## Data each approach reads, storage, encryption, wipe

| Approach | Reads | Stored where | Encryption / wipe |
| --- | --- | --- | --- |
| A/B heuristics | Structured fields only: feeling/symptom/environment picks, coping-feedback counts, calm-setup preferences, toolbox pins, reminder schedule. **No journal or episode free text.** | Existing stores only: `copingFeedback`, `calmSetup`, `toolbox`, `toolFeedback`, routine stores — all registered in `src/lib/dataStores.ts` | AES-GCM encrypted at rest via `createEncryptedObjectStore`; export/import/delete-all/logout behaviour already defined per store in the registry |
| C tiny classifier | Same structured features; weights derived from coping feedback | Would need a new registered store for weights + training state | Must be encrypted, account/guest scoped, `clearOnWipe: true`; sign-out posture decided explicitly (see below) |
| D/E embeddings | Journal/episode/check-in free text (that is the point of embeddings) | Vectors are private data (similarity/inversion leakage — see `docs/SEMANTIC_SEARCH_DESIGN.md`) | Memory-only is the only acceptable posture, recomputed after unlock, dropped on lock/wipe/logout; never persisted, synced, or exported |

Two existing postures matter for any future slice:

- `copingFeedback` is retained on logout (`clearOnLogout: false`) so
  ratings and queued writes survive sign-in, and cleared on wipe.
  Guest entries live in the guest scope and are never adopted into an
  account automatically. Any personalisation state derived from it
  inherits this posture — or must argue explicitly for a different one.
- Derived state must never outlive its source. If a future slice caches
  aggregates (counts, weights, buckets), deleting the underlying
  entries, resetting personalisation, signing out (where the store
  requires it), and delete-all must all remove or recompute the cache
  in the same operation. A stale aggregate that resurrects deleted
  history is the classic failure here; the wipe-atomicity work in #380
  and the memory-only index decision in #434 are the patterns to copy.

## Cold start, guest mode, inspect / reset / disable

Current behaviour is already the correct cold-start story, and any
slice must preserve it:

- **Cold start / sparse data:** deterministic rule order, no feedback
  nudge until feedback exists, coping ranking hidden behind the n ≥ 3
  gate, pattern claims gated by uncertainty tiers. Personalisation
  degrades to today's behaviour by construction.
- **Guest mode:** full personalisation from guest-scope stores,
  device-only, encrypted; nothing about a guest is synced or adopted
  into an account on sign-in.
- **Inspect:** reason codes on every adaptive suggestion, coping
  summaries with denominators, pattern panel with uncertainty tiers.
  A future slice must keep a plain-language "why this order?" surface —
  if a technique cannot explain itself in one short sentence, it does
  not ship.
- **Reset / disable:** today this is implicit (delete data, unpin
  tools, change calm setup). The one real gap this spike found: there
  is no single "personalisation" control. Copy sketches for that
  control, EN/BN parity, আপনি register (native review flagged):

  - EN title: "Suggestions on this device"
  - BN title: "এই ডিভাইসে পরামর্শ"
  - EN body: "The app can order calm tools using what helped you
    before. This stays on this device — your journal is never sent
    anywhere for this."
  - BN body: "আগে যা আপনাকে সাহায্য করেছে, তার ভিত্তিতে অ্যাপটি শান্ত
    হওয়ার উপায়গুলো সাজাতে পারে। এটি এই ডিভাইসেই থাকে — এর জন্য আপনার
    জার্নাল কোথাও পাঠানো হয় না।"
  - EN toggle: "Use what helped before" / BN: "আগে যা সাহায্য করেছে তা ব্যবহার করুন"
  - EN reset: "Reset suggestions" / BN: "পরামর্শ রিসেট করুন"
  - EN reset confirm: "This forgets which tools helped before. Your
    journal, episodes and check-ins are not deleted."
  - BN reset confirm: "এতে কোন উপায়গুলো আগে সাহায্য করেছে তা ভুলে যাওয়া
    হবে। আপনার জার্নাল, এপিসোড ও চেক-ইন মুছে যাবে না।"
  - EN off state: "Suggestions use the standard order."
  - BN off state: "পরামর্শগুলো সাধারণ ক্রমে দেখানো হচ্ছে।"

## Failure modes and hard boundaries

1. **Emergency suppression — forbidden.** 999 and emergency guidance
   are outside the ranking system entirely: not a technique, not
   rankable, not pinnable-away (toolbox already enforces this),
   visible wherever they are visible today.
2. **Red-flag flow — no ranking.** Chest pain / hard-to-breathe already
   returns zero recommendations with an urgent state. Any future slice
   keeps this as a pre-ranking gate, tested, not a score adjustment.
   The same applies to crisis detection elsewhere: personalisation
   never sits between a red flag and the 999-first surface.
3. **Sparse-data overconfidence.** Gates (n ≥ 3, uncertainty tiers,
   feedback score cap) are load-bearing. A model that always outputs
   a confident order from two data points is a regression, however
   good its average accuracy looks.
4. **Feedback loops.** Ranking a tool first makes it more likely to be
   used and rated, which ranks it first forever. The score cap bounds
   this today; richer heuristics (approach B) must keep a cap and
   consider recency decay so old preferences fade.
5. **Context leakage.** Time-of-day or place buckets are health data.
   They stay in encrypted, scoped stores; they never enter analytics,
   exports beyond the existing registry rules, companion prompts, or
   RAG. Faith content remains self-select only and is never a
   personalisation feature.
6. **Shared-device leakage.** Guest and account scopes never mix;
   sign-out and wipe follow the registry posture per store; derived
   caches are cleared with their sources (above).
7. **Silent behaviour change.** Order changes must be explainable
   (reason codes) and reversible (reset/disable). No A/B-style silent
   experimentation on people in distress.

## Recommendation

**Not worth building a model. Worth one small heuristics slice.**

- Approaches D/E (embeddings, transformers) are rejected for this app:
  multi-MB downloads against a 400 kB precache budget and 2G users,
  tens of MB of RAM on 2 GB phones, COOP/COEP complications, poor
  explainability, and — decisively — they want journal free text as
  input to solve a problem structured fields already solve. The #434
  spike reached the same conclusion for search; it holds a fortiori
  for ranking 8 techniques.
- Approach C (tiny learned classifier) is feasible size-wise but not
  data-wise: per-user labelled outcomes are too sparse to beat capped
  feedback counts, and cross-user training violates the no-upload
  constraint. Revisit only if coping-feedback volume per user grows
  by an order of magnitude — measure that first, do not assume it.
- Approach B is the smallest worthwhile slice, in priority order:
  1. **Personalisation control** (inspect/reset/disable, copy above):
     one Settings surface tying together adaptive feedback, coping
     summaries, and pattern tiers, with reset clearing derived counts
     without touching journal/episodes/check-ins. This is a trust
     feature, not a ranking feature, and it is the actual gap.
  2. **Recency decay** on feedback counts so preferences can change
     over months, keeping the existing score cap and reason codes.
  3. **Context buckets only if measured useful:** time-of-day band as
     a capped tie-breaker, gated by the same n ≥ 3 rule, with its own
     reason code ("helped at this time of day before" /
     "দিনের এই সময়ে আগে সাহায্য করেছে"). No place, no free text.
- Ship gates for any slice: bundle budgets unchanged (AdaptivePanic
  stays dependency-free and precached), red-flag zero-recommendation
  test intact, sparse-data gates intact, EN/BN parity with native
  review, reset/wipe/logout tests for every derived store, and a
  low-end check that ranking stays instant offline.

## Decisions for the maintainer

1. Accept "no model, heuristics only" and close the model question, or
   set a download/RAM budget that would reopen D/E?
2. Build the personalisation control (slice B1) as its own issue?
3. Recency decay (B2): half-life preference, or leave counts permanent?
4. Time-of-day tie-breaker (B3): wanted at all, given pattern panel
   already shows time-of-day recurrence descriptively?
5. Sign-out posture for any future derived state: inherit
   `copingFeedback` retained-on-logout, or clear-on-logout like
   `toolbox`/`calmSetup`?
