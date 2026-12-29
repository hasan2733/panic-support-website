# IndexedDB migration design (#447)

Status: **engine landed, no live store migrated yet.** This document is the
design gate record. Moving a user's only copy of their entries is the
highest-risk change this app can make, so the migration machinery
(`src/lib/idbMigration.ts`) and its test matrix land first, and live stores
adopt it one at a time after maintainer approval of each step.

Crisis surfaces are untouched by this work: 999 stays first and visible, and
Kaan Pete Roi 09612-119911 (daily 3pm–3am, not free, not 24/7) keeps its
honest label wherever it appears.

## Current offline storage (inventory)

- Most personal stores are AES-GCM encrypted envelopes in `localStorage`
  (see `src/lib/encryptedObjectStore.ts`), account-scoped via the registry
  in `src/lib/dataStores.ts`, with non-extractable keys held in IndexedDB
  (`psw-secure-storage` / `keys`, `src/lib/encryptionKeys.ts`).
- Some stores already keep their key in IndexedDB the same way
  (check-ins, trusted contacts, emergency contacts, support messages,
  routine, API keys).
- Guest mode and PIN lock are scope/visibility rules on top of these
  stores: guest data is device-only, signed-in data is account-scoped,
  and locked/guest views must never leak signed-in data.
- `localStorage` limits (~5 MB, synchronous, string-only) are the reason
  to migrate; the encrypted-envelope format itself is not the problem.

## Target design

- One IndexedDB database for offline data values, keyed exactly like the
  registry keys today, holding the **same encrypted envelopes verbatim**.
  The migration layer never decrypts personal data; it moves opaque
  strings, so encryption, export/import, wipe and logout semantics do
  not change.
- A stored schema version plus declared, ordered migration steps
  (`planMigration`): a missing step or a downgrade is refused, never
  guessed. Rollback means restoring the pre-migration snapshot, not
  running steps backwards.
- Copy-on-write with journal + snapshot (`runMigration`):
  1. Snapshot the full current key/value set and write a journal record.
  2. Run transforms against a shadow copy.
  3. Verify (record counts / content fingerprint, plus per-store checks).
  4. Only then swap the live set and stamp the new version.
  5. Clear journal + snapshot.
- Interrupted migration (crash, tab kill, quota): a journal found on next
  load triggers `recoverInterruptedMigration`, which restores the exact
  snapshot **only if its fingerprint verifies** — a torn snapshot never
  replaces possibly-good live data.
- Quota-exceeded and private-mode / blocked IndexedDB surface as a typed
  `unavailable` result; the caller keeps serving the previous storage
  format untouched. Nothing is half-migrated.
- Guest/PIN behaviour is identical by construction: keys stay
  scope-prefixed, the registry still drives export/wipe/logout, and no
  store changes who may read it.

## Test matrix (landed with the engine)

`src/lib/idbMigration.test.ts` covers, on synthetic fixtures:

- Fresh install (empty set) and already-current no-op.
- Upgrade from each prior version (v0→v2 chain, v1→v2 remainder).
- Data preservation: every record survives, counts verified, a
  2,000-record set migrates intact.
- Interrupted migration: journal + half-swapped set restores exactly.
- Torn snapshot: live data is kept, snapshot is not trusted.
- Throwing step and verification failure: exact rollback.
- Quota failure during swap: previous data kept, `unavailable` reported.
- Downgrade: refused without touching data.
- IndexedDB adapter round-trip (fake IndexedDB in tests).

## Adoption order (needs maintainer approval per store)

1. Pilot on a low-risk, rebuildable store; dual-read (IndexedDB first,
   `localStorage` fallback) for one release; delete the old copy only
   after a verified read-back.
2. Then encrypted personal stores one at a time, smallest first, each
   with its own step, verification, and registry/export/wipe tests.
3. Keep the `localStorage` fallback path until every store has migrated
   and a release has passed with no rollback reports.

Open decisions for the maintainer: pilot store choice, whether dual-read
fallback is kept permanently for private-mode browsers, and the storage
version numbering for the first live step. Until those are made, #447
stays open: the engine is ready, no user data has moved.
