# CRDT multi-device journal editing — design + prototype (#454)

Status: **design + isolated prototype only. Nothing is wired into
journal storage, sync, or UI in this change.** The issue requires
maintainer agreement on the merge model before large code changes;
this document is that design note, with a tested prototype of the
merge core (`src/lib/journalCrdt.ts`, unreferenced by app code, so it
adds nothing to the entry bundle).

## 1. Problem today

Journal text lives in synced collections (`thoughtRecords`,
`reflections`, and friends — see
[E2EE_SYNC_DESIGN.md](E2EE_SYNC_DESIGN.md) §2) as whole documents.
Two devices editing the same entry offline race whole-document
writes: the later sync silently overwrites the earlier edit. For a
deeply personal entry that is the worst failure mode. Firestore
offline persistence (#330) makes offline writes durable, which makes
this conflict *more* likely to reach sync, not less — the merge model
has to be convergent before multi-device editing is trustworthy.

## 2. Models evaluated

### A. Character-level sequence CRDT (Yjs / Automerge style)

- Pros: true character-level merge; same-paragraph concurrent typing
  interleaves instead of conflicting; battle-tested libraries.
- Cons: a new dependency and bundle cost on a free-tier,
  bundle-budgeted PWA; binary update format complicates the E2EE
  envelope story (still possible — opaque bytes — but export,
  backup-restore, and old-app interop all need a second format);
  per-character metadata is the largest of the three; journal
  entries are edited in sittings, not co-typed live, so character
  granularity buys little here.
- Verdict: **rejected for v1.** Revisit only if live co-editing ever
  becomes a goal.

### B. Field-level last-writer-wins + vector clocks

- Pros: tiny metadata; trivially convergent; easy migration.
- Cons: the body is one field, so concurrent offline edits to
  *different paragraphs* still lose one side wholesale. That fails
  the issue's core requirement ("no lost paragraphs").
- Verdict: **rejected as the body model**; kept for short scalar
  fields (title), where LWW is proportionate.

### C. Chosen: paragraph-block RGA + per-block registers (hybrid)

- Body = sequence of paragraph blocks. Each block records the block
  it was inserted after (`after`); siblings order deterministically
  by insert stamp (RGA rule, newest first). Concurrent inserts on
  two devices both survive, in the same order on every device.
- Each block's text is an LWW register carrying a version-vector
  snapshot, which distinguishes *causal* edits (later edit saw the
  earlier one — wins cleanly) from *concurrent* edits to the same
  paragraph. Concurrent same-paragraph edits keep **both** texts:
  the deterministic winner stays in place and the loser is preserved
  as a marked conflict-copy sibling block. The user deletes the one
  they do not need; nothing is silently lost.
- Title and other short fields: LWW registers.
- Deletes are tombstones, block- and entry-level, and **delete wins
  over concurrent edits** (see §4).
- Ordering uses Lamport stamps + actor id, never wall-clock time,
  so a device clock skewed by days cannot change the merged result.
- State-based merge (CvRDT): union of blocks, element-wise max of
  version vectors, deterministic register resolution, deterministic
  conflict-copy ids. Commutative, associative, idempotent — sync
  order and duplicate delivery do not matter. No operation log to
  store or replay; the document *is* the state, which fits the
  existing one-Firestore-document-per-entry sync shape.

## 3. Prototype evidence

`src/lib/journalCrdt.ts` (pure TypeScript, no imports) +
`src/lib/journalCrdt.test.ts`:

- Concurrent inserts, concurrent same-paragraph edits (both kept),
  causal edit (clean win), delete-vs-edit, entry-delete-vs-edit,
  clock-skew, legacy migration determinism.
- Simulation: 3 offline devices, seeded random insert/edit/delete/
  retitle sequences (60 trials), merged in all 6 sync orders —
  rendered text, title, and full block state identical every time.
- Metadata overhead measured by `journalDocSizes()` on a synthetic
  10-paragraph entry (2026-12-30): **1,458 B of text, 2,299 B of
  metadata (~230 B per block), 3,757 B total** as JSON. Overhead is
  a fixed per-block cost (ids, stamps, version vector), so it is
  proportionally largest on short entries and shrinks as paragraphs
  grow; even a 100-paragraph entry is ~23 kB of metadata, far under
  the 1 MiB Firestore document limit. Version vectors grow with the
  number of *devices* (not edits), and a person has a handful.
  Compaction options if this ever matters: short actor ids, tuple
  encoding of stamps, dropping register version vectors for blocks
  whose edits are causally settled.

## 4. Delete rule (documented, non-negotiable)

- **Delete wins over concurrent edits**, at block and entry level.
  Content the user deleted on one device is never rendered again
  because another device edited it offline, and a stale third device
  cannot resurrect it.
- There is no un-delete in the merge model. Restore, if ever offered,
  creates a **new** entry/block with a new id — an explicit user act,
  not a merge outcome.
- Tombstones are retained until garbage collection is safe: only
  after every known device has synced past the delete (version
  vector covers the tombstone stamp) or a long retention window
  (proposal: 90 days) has passed. Wipe/delete-all semantics from
  #380 (tombstone-first) compose unchanged: a wipe tombstone beats
  any CRDT state that predates it.

## 5. Migration and old app versions

- **Existing entries:** `journalDocFromLegacy()` splits the legacy
  body into paragraphs with deterministic ids
  (`legacy:<entryId>:<index>`), so two devices migrating the same
  entry produce the identical doc and merging is a no-op, not a
  duplication (tested).
- **Storage shape (phase 2, not in this change):** add a `crdt`
  field beside the existing legacy fields on the same document.
  Unknown fields are already allowed by the client schema checks
  (`src/lib/dataStores.ts`); Firestore rules must be checked and, if
  needed, updated by the maintainer before publish — this design
  does not change rules.
- **Dual-write window:** new app versions write both `crdt` and the
  rendered legacy text fields, so an older app version still shows
  current content. If an old version *edits* an entry (legacy fields
  change, `crdt` untouched), the next new-version sync detects the
  legacy/CRDT divergence by hash and imports the legacy text as a
  causal edit on top of the CRDT state instead of discarding either
  side. Exact hash/import rules are a phase-2 decision (§8).
- **Rollback:** because legacy fields stay current during the
  dual-write window, disabling CRDT sync falls back to today's
  whole-document behaviour without data loss.

## 6. Encryption and free-tier constraints

- Merge happens **client-side after decryption**. Under the E2EE
  design the whole CRDT doc (text + metadata) sits inside the
  per-document AES-GCM envelope; the server sees ciphertext and
  size only. Actor ids are random per-device ids, never account
  identifiers, and must never be sent to any AI provider.
- No new service, dependency, or paid tier: pure TypeScript in the
  existing bundle budget (lazy chunk with the journal route when
  wired), existing Firestore documents, existing sync cadence.
- Guest mode stays local-first; the same merge core can reconcile
  guest→sign-in import later, but that is out of scope here.

## 7. User-facing copy (EN/BN)

Conflicts are designed to be invisible; the only visible artefacts
are a preserved conflict-copy paragraph and calm status lines.
Copy lives in `JOURNAL_SYNC_COPY` in the prototype module (আপনি
register; native review flagged before shipping):

| Key | EN | BN |
| --- | --- | --- |
| merged | Your edits from both devices were combined. | আপনার দুটি ডিভাইসের লেখা একসঙ্গে মিলিয়ে দেওয়া হয়েছে। |
| conflictCopy | This paragraph was edited on two devices, so both versions were kept. Delete the one you do not need. | এই অনুচ্ছেদটি দুটি ডিভাইসে বদলানো হয়েছিল, তাই দুটি সংস্করণই রাখা হয়েছে। যেটি দরকার নেই, সেটি মুছে ফেলুন। |
| deletedElsewhere | This entry was deleted on another device. | এই লেখাটি অন্য একটি ডিভাইস থেকে মুছে ফেলা হয়েছে। |
| offlineQueued | Saved on this device. It will combine with your other devices when you are back online. | এই ডিভাইসে সংরক্ষিত হয়েছে। অনলাইনে ফিরলে আপনার অন্য ডিভাইসের লেখার সঙ্গে মিলিয়ে দেওয়া হবে। |

No diagnosis or treatment claims anywhere in this copy; emergency
number 999 visibility is untouched (no UI change in this design).

## 8. Decisions needed from the maintainer before phase 2

1. **Model:** accept paragraph-block RGA hybrid (C), or prefer
   character-level CRDT despite bundle/format cost?
2. **Same-paragraph conflict UX:** preserved conflict-copy block
   (prototype behaviour) vs. a dedicated review sheet?
3. **Delete rule:** confirm delete-wins over concurrent edits, and
   the 90-day tombstone retention proposal.
4. **Scope order:** `thoughtRecords` first, then `reflections`, or
   both together? (E2EE phase order in
   [E2EE_SYNC_DESIGN.md](E2EE_SYNC_DESIGN.md) should stay aligned —
   encrypt-then-merge vs merge-then-encrypt per collection.)
5. **Old-app divergence import:** hash-detect + import-as-causal-edit
   (proposed) vs. legacy-wins vs. CRDT-wins during dual-write.
6. **Actor id lifecycle:** random per install, rotated on sign-out /
   delete-all (proposed), so shared-device use does not link actors.

## 9. Phase plan (after agreement)

1. This design + prototype (current change).
2. Wire `crdt` field + dual-write for one collection behind the
   existing sync path; rules check; migration on first sync.
3. Conflict-copy UI + status copy; 360px/390px EN/BN screenshots.
4. Tombstone GC; second collection; remove dual-write only after
   old versions age out.
