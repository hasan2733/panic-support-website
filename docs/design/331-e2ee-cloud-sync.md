# Design note (#331/#376): opt-in end-to-end encrypted cloud sync

Status: **DESIGN ONLY — maintainer review required before implementation.**
This document proposes the key-management and migration design for #331 and
the synced-plaintext concern tracked in #376. It changes no runtime behaviour.
No implementation PR should start until the maintainer decisions in §15 are
answered, especially the KDF choice, metadata leakage, recovery requirement,
and the scope of the words “end-to-end encrypted” in user-facing copy.

## 1. Summary of the proposed design

- E2EE is **opt-in per account**. Accounts without E2EE metadata keep the
  current plaintext Firestore format and current UX.
- Enabling E2EE creates a random 256-bit **account data key (ADK)** in the
  browser. The ADK itself is never stored or sent in plaintext.
- The ADK is wrapped twice, in two independent slots:
  1. by a key derived from the user's E2EE passphrase; and
  2. by a key derived from a randomly generated recovery code.
- Firestore stores the wrapped ADK, KDF parameters/salts, and ciphertext.
  It never receives the passphrase, recovery code, unwrapped ADK, or plaintext
  for collections that have completed migration.
- Each migrated document is encrypted as one canonical-JSON payload with
  AES-256-GCM, a fresh random 96-bit IV, a 128-bit tag, and associated data
  binding the envelope to account, collection, document ID, key ID, and format
  version.
- A per-collection subkey is derived from the ADK with HKDF-SHA-256. This is
  account-level envelope encryption with collection separation. A random
  per-document data key is deliberately not proposed for v1; see §6.4.
- Reads support mixed plaintext/ciphertext during migration and rollback.
  Once E2EE is enabled for an account, new writes to in-scope collections are
  ciphertext even if older plaintext documents have not migrated yet.
- Guest mode, Panic Mode, breathing/grounding, helplines, and **999 are never
  gated by E2EE unlock**. Only synced personal data is locked.

## 2. Current state this design must fit

### 2.1 Synced collections

`FIRESTORE_COLLECTIONS` in `src/lib/dataStores.ts` is the registry used by
export/import/wipe, and `firestore.rules` mirrors it in
`isKnownCollection()`. At design time the collections under
`users/{uid}/` are:

`thoughtRecords`, `episodes`, `reflections`, `practiceSessions`, `favorites`,
`faithNotes`, `chatMessages`, `plans`, `copingCards`, `moodLogs`, `sleepLogs`,
`dailyCheckins`, `exposureSteps`, `routineItems`, `routineLog`,
`copingFeedback`, and `settings`.

Important existing shapes and behaviours:

- `src/lib/db.ts` stamps numeric `createdAt` on `addItem()` writes.
- `src/hooks/useCollection.ts` can use Firestore `orderBy('createdAt')` and
  `limit()`/`limitToLast()`, notably for bounded chat history.
- Fixed-ID documents exist, including `plans/safety-plan`,
  `copingCards/default`, settings documents, and date-keyed daily check-ins.
- `settings/trustedContacts` syncs trusted-contact details.
- `settings/openrouter` is an explicitly opt-in synced copy of the user's
  OpenRouter key and model. The device copy is AES-GCM encrypted at rest, but
  the synced Firestore copy is currently plaintext under owner-only rules.
- `settings/dataTombstones` stores deletion hashes and `wipedAt` so importing
  an old backup does not resurrect wiped data.
- Export/import is versioned (`exportUserDataV2` / `importUserDataV2`), redacts
  a synced API key, never imports `settings/openrouter`, and is tombstone-aware.
- Delete-all (`wipeUserData`) enumerates the registered collections and keeps
  a tombstone record unless explicitly told not to.
- Reports, PDF/CSV generation, and clinician sharing are client-side flows;
  there is no trusted application server that needs plaintext.

### 2.2 Existing local encryption

Check-ins, trusted contacts, support messages, journal drafts, routine data,
and the OpenRouter key already use local AES-GCM envelopes with
non-extractable device keys held in IndexedDB. That protects the local cache
at rest, but it does **not** make the Firestore copy end-to-end encrypted:
the synced documents remain readable to anyone who obtains database/console or
service-account access, despite owner-only Firestore rules.

The E2EE design reuses the established WebCrypto/AES-GCM style, but introduces
a separate passphrase/recovery key hierarchy. Device keys must not be reused
as cloud E2EE keys: they are device-bound, non-extractable, and cannot support
multi-device unlock or recovery.

### 2.3 Admin and moderator boundary today

Neither admin nor moderator can read `users/{uid}/**` under the current rules.
The admin directory (`adminUsers/{uid}`) is identity-only: display name,
email, provider, and join time; it contains no journal, check-in, chat, or
activity content. Moderators manage curated site content and have no member
directory or private-data access.

E2EE therefore does not need an admin decryption path and must not create one.
Admin/moderator tooling remains unable to recover a user's passphrase, recovery
code, ADK, or synced personal content.

## 3. Threat model and non-goals

### 3.1 Protected against

With E2EE enabled and a collection fully migrated, this design protects synced
content against:

- reading Firestore documents through Firebase console, a leaked database
  export, or a compromised service account;
- a project owner/operator inspecting synced personal content;
- accidental exposure of plaintext through a future rules mistake, for the
  migrated collections; and
- offline guessing being made deliberately expensive by the KDF, subject to
  passphrase strength and the KDF decision in §5.

### 3.2 Not protected against

E2EE does not protect against:

- a compromised/unlocked device, malicious browser extension, XSS, or a
  malicious/compromised app build asking for the passphrase;
- shoulder-surfing, coercion, or the user sharing passphrase/recovery code;
- plaintext the user exports, prints, shares with a clinician, sends to an AI
  provider, or includes in an emergency email/message;
- Firebase Auth account compromise combined with obtaining the passphrase or
  recovery code;
- metadata listed in §7.3; or
- copies made before migration, including old exports, browser caches,
  Firestore backups/point-in-time recovery, logs, and screenshots. Migration
  replaces live documents; it cannot retroactively erase every historical copy.

### 3.3 Non-goals for v1

- No server-side search, analytics, moderation, report generation, or AI
  processing of E2EE content.
- No sharing encrypted records with another account, clinician portal, family
  member, admin, or moderator.
- No passphrase reset by email. Email proves account control, not possession
  of the encryption secret; an email reset that restored content would break
  the E2EE promise.
- No paid KMS/HSM/service and no new trusted backend.
- No change for guests or for signed-in users who do not opt in.

## 4. Opt-in and zero-change contract

1. The feature ships behind a release gate until the design, rules, migration,
   and recovery flows are tested.
2. An account with no `settings/e2ee` metadata document is a legacy account:
   existing reads, writes, export/import, reports, settings sync, and copy stay
   as they are. The user is not prompted during Panic Mode or sign-in.
3. To avoid an old/new-device race, a signed-in client may perform one
   lightweight metadata read before its first synced personal-data read/write
   in a session. If the document is absent, it caches “legacy” for that
   account/session and proceeds exactly as today. This is an invisible
   compatibility check, not a UX change.
4. Enabling is an explicit Settings → Privacy action, separate from sign-in
   password/PIN. It requires:
   - a new E2EE passphrase (not silently reused from Firebase password/PIN);
   - recovery-code generation and confirmation, if the maintainer makes it
     mandatory (recommended; decision D4);
   - a plain-language warning and an offer to export a backup first; and
   - confirmation that other devices will need the passphrase/recovery code.
5. Disabling/rollback is also explicit and requires unlock. It is not a
   one-tap toggle that silently decrypts the account back to plaintext.
6. If E2EE metadata exists but the vault is locked, personal synced screens
   show a calm locked state. They must not fall back to writing plaintext,
   showing ciphertext as content, or treating locked records as deleted.
7. A client too old to understand the envelope must not overwrite ciphertext
   with plaintext-shaped data. The rollout needs a minimum-client/version
   strategy and, if feasible, rules-side downgrade protection (§12).

## 5. Key derivation: PBKDF2 vs Argon2id-WASM

### 5.1 Recommendation for v1

Use **WebCrypto PBKDF2-HMAC-SHA-256** for v1, with versioned parameters stored
in metadata so a future KDF migration can rewrap the ADK without re-encrypting
every document.

Proposed v1 parameters:

| Parameter | Proposed value |
|---|---|
| KDF | PBKDF2-HMAC-SHA-256 via `crypto.subtle.deriveKey` |
| Iterations | **600,000 minimum**; benchmark before launch, never silently lower |
| Salt | 32 random bytes per passphrase slot, generated with `crypto.getRandomValues` |
| Output | 256-bit AES-GCM key-encryption key, usages `wrapKey`/`unwrapKey` only |
| Passphrase encoding | UTF-8 after Unicode NFC normalisation; no trimming or case folding |
| Parameter storage | Algorithm, hash, iteration count, salt, and format version in `settings/e2ee` |

600,000 iterations is the current OWASP floor for PBKDF2-HMAC-SHA-256.
Parameters must be treated as a floor, not a target to optimise downward for
low-end devices. Unlock should show progress and remain cancellable where the
platform allows; a slow unlock must not block 999 or guest panic tools.

Passphrase policy needs maintainer approval (D9). Recommended starting point:
allow long passphrases, encourage a generated multi-word phrase, require at
least 12 characters for a user-chosen passphrase, reject only obviously unsafe
choices such as the account email/name, and never impose composition rules
that push users toward short predictable passwords. The UI must say that a
short/simple passphrase can be guessed offline if ciphertext is copied.

### 5.2 Why not Argon2id in v1?

Argon2id is the stronger password KDF because it is memory-hard. OWASP's
minimum configuration is 19 MiB memory, 2 iterations, parallelism 1
(`m=19456, t=2, p=1`), with equivalent trade-offs. However, WebCrypto does not
provide Argon2id, so this app would need a WASM implementation. That adds:

- a new cryptographic dependency and supply-chain/audit burden;
- bundle/precache cost, even if lazy-loaded only for E2EE users;
- likely CSP work: the current `script-src` has no `wasm-unsafe-eval`;
- worker, iOS Safari, low-memory Android, and PWA compatibility testing; and
- a second failure mode during unlock/recovery, where a bug can lock users out.

Those costs may still be worth paying for mental-health data. This is therefore
**decision D1**, not a detail to bury in code:

- **Option A (recommended to ship v1):** PBKDF2-HMAC-SHA-256, 600,000+
  iterations, no new dependency/CSP change, versioned for later Argon2id
  rewrap.
- **Option B:** Require Argon2id before public E2EE launch; prototype an
  audited, pinned, lazy-loaded WASM build, measure bundle/memory/time on
  low-end devices, and review CSP/supply-chain impact first.

Whichever KDF is chosen, metadata stores the exact parameters. Unlock code
must reject absurd stored parameters (for example, zero/negative iterations or
multi-gigabyte Argon2 memory) before deriving, so a tampered metadata document
cannot turn unlock into a denial-of-service.

### 5.3 What the KDF output is used for

The passphrase-derived key is only a **key-encryption key (KEK)**. It wraps the
random ADK; it does not directly encrypt documents. Changing the passphrase
therefore rewraps the same ADK with a new salt/KEK and does not require
re-encrypting the account. The same separation allows KDF upgrades and
recovery-code rotation.

## 6. Envelope and document format

### 6.1 Key hierarchy

```text
E2EE passphrase ──KDF──> passphrase KEK ──wraps──┐
                                                  ├──> account data key (ADK)
recovery code ────HKDF──> recovery KEK ───wraps──┘
                                                        │
                                                        ├─ HKDF(info=collection) -> collection key
                                                        └─ AES-256-GCM per document
```

- ADK: 256 random bits, generated in the browser.
- `keyId`: random UUID/opaque ID for the ADK generation. It is metadata, not a
  secret.
- Collection subkey: HKDF-SHA-256 with the ADK as input key material, salt
  bound to `keyId`, and `info` bound to a versioned collection label such as
  `panic-support/e2ee/v1/collection/dailyCheckins`.
- Document encryption: AES-256-GCM, fresh 96-bit random IV per encryption,
  full 128-bit authentication tag. Re-encrypting the same document always uses
  a new IV.
- Plaintext: UTF-8 canonical JSON containing the original document fields and
  an internal schema version. Canonicalisation must be deterministic enough
  for tests and migration verification; decryption parses JSON and validates
  the resulting shape before UI use.

### 6.2 Wrapping the ADK

Each slot wraps the raw ADK with AES-256-GCM through WebCrypto `wrapKey` /
`unwrapKey`, using a fresh 96-bit IV. AES-GCM wrapping is preferred over
AES-KW here because associated data can bind the wrapped key to its context.

Associated data for a wrap slot includes, in a canonical versioned encoding:

```text
panic-support/e2ee/v1/wrap | uid | keyId | slot(passphrase|recovery) | kdf-id
```

This prevents copying a wrapped key into another account/slot and having the
app treat it as valid context. It does not make a weak passphrase strong; the
authentication tag is also the wrong-passphrase check. There is no separate
password verifier hash to store.

During normal unlock, unwrap the ADK as non-extractable with only the usages
needed for HKDF/collection derivation. Passphrase change, recovery rotation,
and key rotation are sensitive Settings operations that may need an extractable
ADK briefly in memory to create a new wrap; that state must be scoped to the
operation, never persisted, and cleared on lock/account switch.

### 6.3 Firestore document envelope

Proposed migrated document shape:

```json
{
  "createdAt": 1767225600000,
  "updatedAt": 1767225600000,
  "e2ee": {
    "v": 1,
    "alg": "A256GCM",
    "kid": "<keyId>",
    "iv": "<base64url 12 bytes>",
    "ct": "<base64url ciphertext + 16-byte tag>"
  }
}
```

Rules and client validation require exactly this outer shape for migrated
documents in in-scope collections, apart from explicitly approved metadata
fields. The original content fields live only inside `ct`.

Document AAD is a canonical versioned encoding of:

```text
panic-support/e2ee/v1/doc | uid | collection | documentId | keyId | envelopeVersion
```

Consequences:

- Ciphertext cannot be transplanted to another user, collection, or document
  ID and still decrypt.
- E2EE-created documents need client-generated IDs known before encryption.
  Do not use Firestore auto-ID `addDoc()` for encrypted writes unless the ID
  is generated client-side first.
- Migration preserves existing document IDs.
- Import into a different UID cannot copy ciphertext verbatim; it must decrypt
  under the source vault and re-encrypt for the destination UID/key.
- Renaming/moving a document requires decrypt/re-encrypt, not a raw copy.

Base64url encoding adds roughly one-third size overhead plus IV/tag/envelope.
Implementation must check the Firestore 1 MiB document limit before writing.
Oversized records need a designed chunking format or a calm refusal with the
local entry preserved; silent truncation is forbidden. Existing long-text
fields make this a real edge case, especially safety-plan/body fields.

### 6.4 Why not a random DEK per document in v1?

A per-document data-encryption key wrapped by the collection/ADK would add
crypto-shredding and future sharing options, but also another wrapped key and
IV per document, more failure modes, larger documents, and more migration
complexity. Expected document counts are far below AES-GCM random-IV limits
for a collection subkey, provided IVs are truly random and key rotation is
available.

V1 therefore uses per-collection HKDF subkeys. The envelope version leaves
room for per-document DEKs in v2 if sharing, selective revocation, or
crypto-shredding becomes a requirement. This trade-off should be explicit in
maintainer review.

### 6.5 Key rotation and compromise

- **Passphrase change:** rewrap ADK only; documents unchanged.
- **Recovery-code rotation:** replace recovery slot only; old code stops
  working for the new metadata, but cannot erase copies of old metadata.
- **ADK rotation:** generate a new ADK/`keyId`, rewrap it in both slots, and
  re-encrypt documents collection by collection. Mixed `kid` reads are
  required until rotation completes.
- **Suspected ADK/passphrase compromise:** passphrase change alone is not
  enough if the ADK or old wrapped metadata may have been copied. The honest
  remedy is ADK rotation + document re-encryption, and even then old copied
  ciphertext remains decryptable with the old secret. UI copy must not promise
  otherwise.
- **Account deletion/wipe:** delete metadata and ciphertext; no key escrow.


## 7. Metadata, ordering, and leakage

### 7.1 E2EE metadata document

Proposed `users/{uid}/settings/e2ee` document:

```json
{
  "v": 1,
  "state": "enabled",
  "kid": "<keyId>",
  "createdAt": 1767225600000,
  "updatedAt": 1767225600000,
  "passphrase": {
    "kdf": "PBKDF2-HMAC-SHA-256",
    "iterations": 600000,
    "salt": "<base64url 32 bytes>",
    "wrapAlg": "A256GCM",
    "iv": "<base64url 12 bytes>",
    "wrappedKey": "<base64url>"
  },
  "recovery": {
    "kdf": "HKDF-SHA-256",
    "salt": "<base64url 32 bytes>",
    "wrapAlg": "A256GCM",
    "iv": "<base64url 12 bytes>",
    "wrappedKey": "<base64url>"
  },
  "collections": {
    "dailyCheckins": { "state": "migrated", "migrated": 120, "remaining": 0 }
  }
}
```

The exact field names can change in implementation, but the properties cannot:

- no passphrase, recovery code, ADK, document plaintext, or verifier hash;
- exact-schema rules validation with bounded strings/counts;
- replace, do not merge, when rotating slots/state, so stale fields cannot
  survive;
- state transitions are explicit: `preparing`, `migrating`, `enabled`,
  `rolling-back`, `disabled` (or an equivalent reviewed state machine); and
- migration counts are operational metadata. If counts themselves are deemed
  too revealing, keep detailed cursors local and store only coarse state in
  Firestore (decision D2).

### 7.2 Ordering

Recommended v1: keep numeric `createdAt` (and `updatedAt` where already used)
outside the envelope. This preserves `orderBy('createdAt')`, `limitToLast()`
chat loading, date-range report selection before decrypting the selected
window, and existing sync/conflict logic.

The cost is metadata leakage: someone with database access can see when records
were created/updated, how many exist, their collection, approximate size, and
document IDs. Content, titles, symptoms, notes, contacts, and settings values
inside migrated payloads remain ciphertext.

Alternatives are worse for v1:

- **No timestamps:** fetch/decrypt/sort everything client-side; expensive for
  chat/history and breaks bounded loading.
- **Bucketed timestamps:** store day/month buckets for coarse queries, then
  decrypt/sort exact times client-side; less leakage but more query/index and
  report complexity.
- **Order-preserving encryption:** not proposed; it leaks order by design and
  adds specialised crypto risk.

Decision D2 asks the maintainer to accept exact `createdAt` metadata for v1 or
require bucketing before launch.

### 7.3 Other metadata that remains visible

Even after full migration, Firestore/operators can see:

- account UID and collection names;
- document IDs, including meaningful IDs such as a check-in date or
  `safety-plan`, unless a later phase changes ID strategy;
- document count, ciphertext size, created/updated timestamps;
- E2EE enabled state, KDF type/parameters, salts, wrapped keys, and migration
  state;
- admin directory identity fields, which are outside the user-data tree; and
- network/IP/timing metadata held by Firebase/Google.

User copy must say “content is encrypted” rather than “nobody can see anything
about your account.”

Daily check-ins deserve special attention: if the document ID is the date,
the date leaks even if the payload is encrypted. Changing to opaque IDs affects
deterministic sync, import IDs, tombstones, and duplicate prevention. The
pilot can accept date-ID leakage explicitly, or the design can require opaque
IDs before calling daily check-ins fully private (D2).

## 8. Unlock, recovery, and multi-device behaviour

### 8.1 Enabling on the first device

1. User opens Settings → Privacy → End-to-end encrypted sync.
2. App explains scope, metadata, recovery, and what remains outside E2EE.
3. User creates/confirms passphrase.
4. App generates ADK, salts, wrapped slots, and recovery code locally.
5. User saves recovery code and confirms it (recommended mandatory, D4).
6. App writes metadata in `preparing`/`migrating` state, verifies it can
   unwrap with both slots in memory, then starts migration (§9).
7. Only after the selected phase completes does copy claim those collections
   are E2EE. During migration it says exactly what is still plaintext.

If metadata creation succeeds but migration is interrupted, the account is in
mixed mode. The app must resume or roll back from the recorded state; it must
not pretend E2EE is complete.

### 8.2 Unlocking another device

1. User signs in normally. Firebase sign-in does not unlock E2EE.
2. Client reads `settings/e2ee`; if absent, legacy mode.
3. If present, personal synced data is locked until passphrase or recovery
   code unwraps the ADK.
4. Wrong secret fails AES-GCM authentication and shows calm copy. It does not
   delete, overwrite, or “repair” ciphertext.
5. After unlock, collection subkeys are derived as needed. Plaintext is kept
   only in memory and existing encrypted local caches; it is not written back
   to Firestore as plaintext.

Recommended default: ADK in memory only for the session. Optional “remember
this device” may store the unwrapped ADK as a non-extractable CryptoKey in
IndexedDB, scoped by UID/`keyId`, with an idle lock. That is convenient but
means anyone who can use the unlocked browser profile may access personal
data. Decision D3 covers remember-device and idle-lock duration. Logout,
account switch, wipe, and key rotation must clear cached key material and
in-memory plaintext caches.

Panic tools remain available while locked. Trusted contacts are the hard case:
an existing device may have its encrypted local contact cache, but a new/locked
device cannot read cloud contacts until unlock. 999 and helplines must remain
one tap away regardless.

### 8.3 Recovery code

- Generate at least 128 bits of randomness.
- Encode in grouped Crockford Base32 (or an equivalent unambiguous alphabet),
  with a checksum/grouping that catches transcription errors before KDF work.
- Derive the recovery KEK with HKDF-SHA-256, a separate random salt, and a
  versioned `info` label. A slow password KDF is unnecessary for a uniformly
  random 128-bit code, but the slot format remains versioned.
- Show the code once, offer copy/download/print, and require confirmation.
  Never send it by email, store it in Firestore, put it in analytics/logs, or
  include it in a normal export.
- Recovery unlock should immediately prompt the user to set a new passphrase
  and optionally rotate the recovery code. If the code may have been exposed,
  recommend ADK rotation.
- Regenerating a recovery code replaces the recovery slot. The old code no
  longer unlocks current metadata.

### 8.4 Honest copy (EN + BN)

English:

> Your synced personal content will be encrypted on this device before it is
> saved. We cannot read it or reset your E2EE passphrase for you. If you lose
> both your passphrase and recovery code, this synced content cannot be
> recovered. Emergency help and 999 will still work without unlocking.

Bangla draft for native review:

> আপনার সিঙ্ক করা ব্যক্তিগত তথ্য সংরক্ষণের আগে এই ডিভাইসেই এনক্রিপ্ট করা হবে।
> আমরা তা পড়তে পারব না, আর আপনার E2EE পাসফ্রেজও রিসেট করে দিতে পারব না।
> পাসফ্রেজ ও রিকভারি কোড—দুটোই হারালে এই সিঙ্ক করা তথ্য আর ফিরে পাওয়া যাবে না।
> আনলক না করলেও জরুরি সাহায্য ও 999 ব্যবহার করা যাবে।

Wrong-secret copy:

> That passphrase/recovery code did not unlock this data. Nothing was changed.
> Check the code and try again, or use your recovery code.

Locked/reset copy must distinguish **resetting access** from **recovering
content**. A locked user may delete ciphertext and start a new vault, but the
app must label that as destructive and require explicit confirmation.

## 9. Migration, mixed mode, interruption, and rollback

### 9.1 Read/write rules in mixed mode

- A document with a valid `e2ee` envelope is decrypted only after unlock and
  only if `kid` is known/accepted for the account.
- A plaintext document in an in-scope collection is readable during migration
  only in the migration/legacy context and is queued for encryption. The UI
  must not claim the collection is fully E2EE while plaintext remains.
- New/updated documents are always written as ciphertext once E2EE is enabled,
  even if migration of old documents is incomplete.
- Unknown envelope version, unknown `kid`, malformed base64, or authentication
  failure produces a per-record locked/corrupt state. It is never treated as
  an empty record, silently skipped in counts, or overwritten by sync.
- Offline queued plaintext operations created before enabling must be
  transformed before flush if E2EE is now enabled. If the vault is locked,
  they stay in the existing encrypted local queue and do not sync as plaintext.
- Tombstones/deletes continue to work while locked where possible: deleting
  ciphertext does not require decrypting it.

### 9.2 Migration algorithm

For each collection in the approved phase:

1. Inventory document IDs/counts and record the starting state.
2. Process in bounded batches that respect Firestore batch/rate limits and
   mobile memory. Do not load an entire large chat history into memory at once.
3. For each plaintext document, read the current version, encrypt the full
   original payload, and replace the same document ID with the envelope plus
   approved metadata.
4. Guard against concurrent edits: compare a source fingerprint/`updatedAt`
   or use a transaction/precondition where practical. If the document changed
   during migration, re-read and retry rather than overwriting the newer edit.
5. Verify by decrypting the produced envelope in memory and comparing a
   canonical hash/count before marking the batch complete.
6. Checkpoint progress idempotently. Re-running migration skips valid
   ciphertext, retries plaintext, and reports malformed/unknown records.
7. At collection completion, re-scan for plaintext fields. Only then mark the
   collection `migrated` in metadata and update user-facing scope copy.

Migration must be resumable after tab close, network loss, app update, or
device switch. A second device seeing `migrating` state should either resume
after unlock or show that migration is in progress; it must not start a
competing migration with a different ADK.

### 9.3 Rollback / disabling E2EE

Rollback is a decrypting migration, not deletion of the metadata document:

1. Require unlock and explicit warning that synced content will become
   plaintext in Firestore again.
2. Set state to `rolling-back`; mixed reads continue.
3. Decrypt each envelope and replace the same document ID with the original
   payload, batch by batch, with the same concurrency/interruption handling.
4. Re-scan for envelopes. Only after in-scope collections are plaintext again
   may metadata be removed and the account return to legacy mode.
5. Clear cached ADK/collection keys after rollback completes.

If rollback is interrupted, the account remains mixed-mode and resumable.
Deleting metadata first would strand ciphertext and is forbidden.

Rollback does not erase historical ciphertext copies, just as migration does
not erase historical plaintext copies. Decision D7 asks whether disabling is
allowed at all after enablement, or whether v1 should be one-way except for
delete-all/reset.

### 9.4 Old clients and downgrade risk

The largest migration risk is another signed-in device running an old build
that does not understand envelopes. It may display records as empty, fail
validation, or write plaintext/settings merges over ciphertext.

Mitigations to design/test before launch:

- ship mixed-read support before enabling the Settings opt-in;
- show an update-required state for personal synced data when metadata exists
  but the client cannot handle its version;
- avoid merge writes for encrypted documents/settings; use replace semantics;
- consider Firestore rules that, when `settings/e2ee` says enabled/migrating,
  reject plaintext writes to migrated collections. Rules would need a `get()`
  of metadata and careful exceptions for migration/rollback/delete; cost and
  complexity need prototyping; and
- never let a locked/old client “sync” an empty local state over cloud data.

## 10. Collection rollout phases

| Phase | Collections | Rationale / cautions |
|---|---|---|
| 0 | `settings/e2ee` metadata only | Rules, unlock/recovery, mixed-read plumbing, tests; no user content migrated. |
| 1 pilot | `dailyCheckins` | Issue-suggested pilot; structured records and existing encrypted local cache. Decide date-ID leakage first. |
| 2 high-sensitivity text | `thoughtRecords`, `reflections`, `faithNotes`, `episodes`, `chatMessages` | Largest privacy win. Chat needs bounded ordering, streaming, virtualisation, and locked-history UX tests. |
| 3 plans/routine/health-adjacent | `plans`, `copingCards`, `exposureSteps`, `routineItems`, `routineLog`, `moodLogs`, `sleepLogs`, `practiceSessions`, `copingFeedback`, `favorites` | Fixed-ID docs, reminders, report inputs, and favourite IDs need shape-specific tests. |
| 4 sensitive settings | `settings/trustedContacts`, support-message settings, `settings/openrouter` | Emergency-contact availability and API-key claim scope; see §11.4. |
| Never/operational | `settings/dataTombstones`, E2EE metadata, non-sensitive prefs, `adminUsers`, `siteContent`, `moderators` | Needed for import/wipe/admin/content operation; contains no synced personal content by design. |

A phase is complete only when migration, mixed reads, export/import, report,
delete, rules, and locked UX are tested for that collection. User copy must
name the protected scope during partial rollout instead of claiming all sync
is E2EE from day one.

## 11. Impact on existing features

### 11.1 Admin/moderator

No change to the privacy boundary and no admin recovery. `adminUsers` remains
identity-only and outside E2EE. Admins/moderators still cannot read
`users/{uid}/**`; after migration they also cannot make sense of ciphertext if
they obtain database access. Support procedures must not ask users to send
passphrase/recovery code or plaintext exports to the maintainer.

### 11.2 Export and import

Export needs two explicit modes (decision D5):

- **Plaintext backup (unlocked only):** decrypt in the browser and produce the
  usable backup format, with a strong warning that the file is readable by
  anyone who obtains it. Continue redacting the OpenRouter key unless a
  separate reviewed decision changes that.
- **Ciphertext backup:** export envelopes plus E2EE metadata/wrapped slots so
  the backup is not readable without passphrase/recovery code. It must not
  include the passphrase/recovery code itself.

Import rules:

- Plaintext legacy backup into an E2EE account: encrypt on write; respect
  tombstones and deterministic IDs.
- Ciphertext backup into the same account/vault: validate envelope/AAD and
  restore without exposing plaintext to Firestore.
- Ciphertext backup into a different UID or new vault: require unlock of the
  source vault, decrypt locally, then re-encrypt under destination AAD/key.
  Raw copy will fail authentication by design.
- Ciphertext backup into a legacy account: require source unlock and explicit
  choice to decrypt-to-plaintext or enable E2EE first; never import unreadable
  envelopes as if they were normal records.
- Locked export must not silently omit locked collections and call itself a
  complete backup. It either exports ciphertext with metadata or clearly
  labels itself partial.
- Delete-all still removes ciphertext, metadata, local caches, and key
  material, while preserving the tombstone behaviour. A locked user must be
  able to delete cloud ciphertext without first recovering content, subject
  to normal account authentication and destructive-action confirmation.

### 11.3 Reports, PDF/CSV, and clinician share

Reports remain client-side. When unlocked, the app decrypts the selected
window in memory and generates the same report/PDF/CSV/share packet as today.
When locked, report generation for E2EE collections is unavailable or clearly
partial; it must not upload ciphertext to a server for decryption.

Date-range selection can use plaintext `createdAt` metadata, but report
content, notes, symptoms, and narrative fields come only from decrypted
payloads. Clinician-share packets remain a separate explicit disclosure: once
shared, that packet is outside E2EE and copy must say so.

### 11.4 Synced settings, trusted contacts, and OpenRouter key

Settings cannot be treated as one blob:

- **Trusted contacts/support messages:** encrypt the synced payload in phase 4.
  Preserve emergency behaviour from local cache; on a new locked device,
  contacts are unavailable until unlock, while 999/helplines remain available.
- **OpenRouter key/model:** if `settings/openrouter` stays plaintext while the
  UI claims “synced data is E2EE,” the claim is false for a credential. Either
  encrypt this document under the ADK in phase 4, force device-only key storage
  when E2EE is on, or explicitly exclude it from the E2EE claim with prominent
  copy. Recommendation: encrypt it and require unlock before synced-key use;
  device-only remains the default.
- **Non-sensitive preferences:** language/theme/motivational prefs may remain
  plaintext for pre-unlock UX, but the design/copy must list them as outside
  E2EE. Anything that reveals faith choice, health routine, contacts, or API
  credentials is sensitive and belongs inside the envelope.
- **Tombstones:** remain operational plaintext hashes/`wipedAt`; they reveal
  deletion timing/count approximations but are needed for safe import/wipe.

Settings writes must move from merge to replace for encrypted fixed docs so a
stale plaintext field cannot survive beside an envelope.

### 11.5 Chat, search, analytics, and AI

- Chat history ordering can keep `createdAt` metadata and bounded
  `limitToLast()` loading; message text/role payload is encrypted.
- Streaming replies are plaintext in memory and sent to the chosen AI provider
  under existing AI consent/copy. E2EE protects stored sync, not provider
  processing.
- Search, trends, streaks, summaries, and report math run client-side after
  decrypting the needed window. No server-side content queries are added.
- Locked chat history shows a locked state, not empty history. New crisis help
  and offline guidance remain available without unlock.

## 12. Firestore rules impact

Rules changes are required before any implementation phase writes envelopes:

1. Add an envelope validator for in-scope user collections:
   - exact outer keys (`createdAt`, optional `updatedAt`, `e2ee`);
   - `e2ee.v == 1`, `alg == 'A256GCM'`;
   - bounded `kid`, IV, and ciphertext string lengths;
   - base64url character set where rules regex support makes this practical;
   - numeric positive timestamps; and
   - no plaintext content fields beside the envelope.
2. Keep legacy plaintext validation during mixed mode, but distinguish it from
   envelope validation so a document cannot be half-plaintext/half-ciphertext.
3. Add exact-schema validation for `settings/e2ee`, including bounded KDF
   parameters/salts/wrapped keys and allowed state values. Rules cannot verify
   that wrapped bytes really contain the ADK; client authentication does that.
4. Add encrypted variants for `settings/trustedContacts` and
   `settings/openrouter` in phase 4; current exact plaintext schemas would
   reject envelopes.
5. Preserve owner + verified-user access for `users/{uid}/**`. Admin and
   moderator gain no read/write path to user data or E2EE metadata.
6. Allow owner delete of ciphertext/metadata while locked. Delete must not
   require proving possession of the passphrase.
7. Prototype downgrade protection: if metadata state is enabled/migrating,
   reject plaintext creates/updates in migrated collections except for an
   explicit rollback state. Measure the extra metadata `get()` cost and ensure
   migration, import, wipe, and emergency-contact flows still work.
8. Update rules tests for every collection/phase. A collection is not
   “supported” until rules accept its envelope and reject malformed or
   plaintext-downgrade writes as designed.

Rules are a shape/access boundary, not proof of encryption. A malicious client
can store random bytes in `ct`; only authenticated decryption by the user's
other devices proves the envelope is valid.

## 13. Testing plan

Implementation PRs must include, as applicable to their phase:

### Crypto/unit tests

- PBKDF2/Argon2 parameter encoding, floors, tampered-parameter rejection,
  Unicode NFC passphrase handling, and wrong-passphrase failure.
- Wrap/unwrap round-trip for passphrase and recovery slots; slot/account/key
  AAD transplant failures.
- Document encrypt/decrypt round-trip; tampered IV/ciphertext/tag/AAD failure;
  collection/doc/UID transplant failure.
- IV generation is random per encryption (mock/assert calls; never reuse a
  fixed IV in production code paths).
- Recovery-code entropy/format/checksum, regeneration invalidating old slot,
  and passphrase change without document re-encryption.
- ADK rotation with mixed `kid` reads and interrupted rotation resume.

### Migration/mixed-mode tests

- Plaintext + ciphertext mixed reads for each migrated collection.
- Migration interruption at every batch boundary, resume without duplicates or
  data loss, concurrent edit during migration, offline queue transformation.
- Rollback interruption/resume and metadata-last deletion.
- Unknown version/`kid`, malformed envelope, oversized document, and locked
  record handling without silent overwrite.
- Old-client/downgrade behaviour and rules rejection where implemented.

### Feature tests

- Opt-in zero change: legacy account reads/writes/export/report/settings behave
  as before and see no unlock prompt.
- Locked personal data vs always-available guest/Panic/999 flows.
- Multi-device unlock, account switch, logout, remember-device/idle lock if
  approved, and cache clearing.
- Export/import: plaintext, ciphertext, locked, cross-UID, legacy-to-E2EE,
  E2EE-to-legacy, tombstone interaction, API-key redaction.
- Report/PDF/CSV/clinician share unlocked vs locked/partial labelling.
- Trusted contacts and OpenRouter synced settings in locked/unlocked states.
- Delete-all while locked and while unlocked; tombstone preservation.
- Admin/moderator still cannot read user tree or E2EE metadata.
- EN/BN copy, keyboard/screen-reader unlock flow, mobile/desktop, day/night.
- Performance: unlock time on low-end Android, 500-message chat decrypt/render,
  migration batch memory, bundle/precache impact if Argon2id-WASM is chosen.

### Rules/CI tests

- Firestore emulator rules tests for envelope, metadata, settings variants,
  malformed shapes, plaintext downgrade, owner/admin/moderator boundaries, and
  locked delete.
- `npm test`, rules tests, lint/typecheck, bundle check, and `npm run build`
  pass for each implementation PR.

## 14. Rollout gates

Do not enable the Settings opt-in until all of these are true:

1. Maintainer decisions D1–D10 are recorded.
2. Mixed-read support has shipped before any account can create envelopes.
3. Rules for metadata + pilot collection are deployed and emulator-tested.
4. Recovery, wrong-secret, locked, migration-interruption, rollback, export,
   and delete-all flows have end-to-end tests.
5. User copy names the exact protected collections and metadata leakage.
6. A raw Firestore inspection test proves migrated documents contain only
   ciphertext plus approved metadata.
7. Support copy is ready: maintainer cannot recover passphrase/content and
   must never ask for secrets or plaintext exports.

## 15. Maintainer decisions needed

| ID | Decision | Recommendation |
|---|---|---|
| D1 | KDF: PBKDF2 v1 or require Argon2id-WASM before launch? | PBKDF2-HMAC-SHA-256 600,000+ for v1, versioned rewrap to Argon2id later; choose Argon2id first only if prototype passes bundle/CSP/device gates. |
| D2 | Accept exact `createdAt`/`updatedAt`, counts, sizes, collection names, and meaningful doc IDs as visible metadata? | Accept for v1 with honest copy; separately decide whether daily-checkin date IDs must become opaque. |
| D3 | Remember-device ADK cache and idle lock? | Memory-only by default; optional remember-device with clear warning and idle lock duration chosen by maintainer. |
| D4 | Recovery code mandatory before migration? | Yes. No migration until the user confirms saving it. |
| D5 | Default export when E2EE is on: plaintext or ciphertext backup? | Offer both, default to ciphertext backup; plaintext export requires unlock + explicit warning. |
| D6 | Are trusted contacts and synced OpenRouter key inside the E2EE claim? | Yes before claiming all synced personal data is E2EE; encrypt both in phase 4 or force device-only/explicit exclusion. |
| D7 | Allow disabling/rollback to plaintext? | Allow only through explicit decrypting rollback; alternatively make E2EE one-way except delete/reset. |
| D8 | Pilot collection? | `dailyCheckins` as suggested in #331, after D2 date-ID decision. |
| D9 | Passphrase policy and unlock UX? | Long passphrase encouraged, minimum 12 characters, no composition rules, separate from account password/PIN. |
| D10 | Locked-account reset/delete policy? | Allow authenticated destructive reset/delete of ciphertext without passphrase; never present it as content recovery. |

## 16. Acceptance-criteria mapping for #331

- **Design doc reviewed by maintainer before implementation:** this document;
  implementation waits for §15 decisions.
- **Opt-in only / zero behaviour change:** §4.
- **Firestore contains only ciphertext + minimal metadata:** §§6–7, verified
  by raw-document inspection in rollout gates.
- **Wrong passphrase / lost recovery fails safely:** §§8–9; no overwrite, no
  silent corruption, calm EN/BN copy.
- **Export usable; delete-all removes everything:** §11.2.
- **Tests for crypto, migration, mixed reads; test/rules/build pass:** §13.

#376 is covered by the same key-management design: passphrase-derived wrapping,
recovery, multi-device unlock, and the honest interim position that synced
kinds remain plaintext until their phase migrates. Device-only defaults and
spend-limited BYOK guidance remain sensible interim mitigations, but they are
not a substitute for E2EE once the UI claims it.

## 17. References

- OWASP Password Storage Cheat Sheet — Argon2id and PBKDF2 parameter floors:
  https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- MDN, `SubtleCrypto.unwrapKey()` — WebCrypto key wrapping/unwrapping:
  https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/unwrapKey
- RFC 9106, Argon2 memory-hard function.
- RFC 3394, AES Key Wrap.
- NIST SP 800-38D, AES-GCM authenticated encryption and IV uniqueness.
