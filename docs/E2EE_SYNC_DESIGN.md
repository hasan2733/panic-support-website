# E2EE cloud sync — status and generalisation design (#331)

Status: **design only for phases 2+; no implementation in this change.**
Maintainer review is required before any phase-2 implementation PR.

This document updates, and does not replace, the original design note
[design/331-e2ee-cloud-sync.md](design/331-e2ee-cloud-sync.md). That note
was written before implementation; a Phase 1 pilot has since shipped.
This document records what actually exists on `main` (audited
2026-12-30 at `4a06687`), what remains plaintext, and the design for
generalising beyond the pilot.

## 1. What exists today (audited)

- **Design note:** `docs/design/331-e2ee-cloud-sync.md` (870 lines) —
  threat model, KDF analysis, envelope format, migration, phases,
  decisions D1–D10.
- **Phase 1 pilot, `dailyCheckins` only:**
  - `src/lib/e2ee.ts` — random 256-bit account data key (ADK) wrapped
    by a PBKDF2-HMAC-SHA-256 passphrase KEK (≥600,000 iterations,
    versioned) and by an HKDF-SHA-256 recovery-code KEK;
    per-collection HKDF subkeys; per-document AES-256-GCM envelope
    (fresh 96-bit IV), AAD binding uid, collection, document id, key
    id and version. Passphrase minimum 12 characters.
  - `src/lib/e2eeVault.ts` — memory-only unlocked session and
    Firestore wiring; the ADK is never persisted.
  - `src/lib/e2eeCopy.ts` — EN/BN (আপনি) locked / wrong-secret /
    enable-warning copy, including the honest metadata disclosure.
  - `src/components/E2eeSettings.tsx` — opt-in settings UI.
  - Transform hooks are pilot-scoped: `src/lib/db.ts` and
    `src/hooks/useCollection.ts` transform `dailyCheckins` only.
  - `firestore.rules` validates the `settings/e2ee` metadata document
    (state machine `preparing → migrating → enabled`, wrap slots,
    per-collection progress) and, via `validPilotWrite`, requires an
    envelope for `dailyCheckins` writes once E2EE metadata exists.
- **Local encryption already present:** per-store AES-GCM device keys
  (`src/lib/encryptionKeys.ts`, `src/lib/encryptedObjectStore.ts`) and
  the passphrase-sealed backup file (`src/lib/secureExport.ts`,
  PBKDF2-HMAC-SHA-256, 600,000 iterations, 16-byte salt, header as
  AAD). These protect data at rest on the device and in export files;
  they do not protect synced Firestore documents.

## 2. What is still plaintext in Firestore

`USER_COLLECTIONS` (`src/lib/db.ts`, from `FIRESTORE_COLLECTIONS` in
`src/lib/dataStores.ts`) syncs 17 collections under
`users/{uid}/<collection>`. Only `dailyCheckins` is enveloped when the
user opts in. The rest remain plaintext readable by anyone with
database access, including the most sensitive text:
`thoughtRecords`, `reflections`, `faithNotes`, `episodes`,
`chatMessages`, `plans` (safety plan), `moodLogs`, `sleepLogs`,
`exposureSteps`, `routineItems`, `routineLog`, `practiceSessions`,
`copingCards`, `copingFeedback`, `favorites`, and `settings`
(trusted contacts, support messages, synced OpenRouter key — the key
is redacted on export and never imported, per `src/lib/db.ts`, but it
is plaintext at rest in Firestore when sync is on).

**Claim discipline:** until a collection's phase completes, user copy
must name the protected scope ("daily check-ins") and must not claim
"your synced data is end-to-end encrypted".

## 3. Threat model (summary)

Full analysis: design note §3. In short:

- **Protected against:** a Firestore database leak, a curious or
  compromised project admin reading synced content, and network
  observers beyond TLS. The server stores ciphertext plus metadata.
- **Not protected against:** a compromised or unlocked device,
  malware/keyloggers, a weak passphrase guessed offline against the
  wrapped ADK, the user being compelled to unlock, or metadata
  analysis (collection names, document counts, sizes, exact
  `createdAt`/`updatedAt`, meaningful document ids such as dates).
- **Admin/moderator boundary:** E2EE does not change community or
  site-content powers. Admins/moderators never gain a decryption
  path; `adminUsers` summaries stay operational metadata only.

## 4. Key derivation decision

The pilot settled D1 for v1: **PBKDF2-HMAC-SHA-256, ≥600,000
iterations** (OWASP 2023 floor; same work factor as
`src/lib/secureExport.ts` and the PIN lock), WebCrypto only, no new
dependency, no bundle cost, ~0.3 s unlock on a phone.

Argon2id-WASM remains the stronger KDF (memory-hard, RFC 9106) but
costs a WASM dependency, CSP review, and low-end-device latency risk.
Because the ADK is wrapped, not derived, the KDF can be upgraded later
by re-wrapping the same ADK under a new slot version — no document
re-encryption. Recommendation: keep PBKDF2 for phases 2–3; revisit
Argon2id only with a prototype passing bundle/CSP/device gates
(design note §5).

## 5. Envelope and key hierarchy (unchanged from pilot)

- ADK: random 256-bit, wrapped by passphrase KEK and recovery KEK
  (two slots in `settings/e2ee`).
- Per-collection subkey: HKDF(ADK, collection name) — a future
  per-collection rotation or sharing feature does not require
  re-encrypting other collections.
- Per-document AES-256-GCM, fresh 96-bit IV, AAD =
  uid + collection + document id + key id + version, so envelopes
  cannot be transplanted between documents or users.
- No per-document random DEK in v1 (design note §6.4): document
  count is small, and subkey rotation covers compromise response.
- Rotation/compromise: re-wrap for passphrase change; full ADK
  rotation (new kid, re-encrypt migrated collections) if the ADK
  itself is suspected exposed.

## 6. Multi-device, recovery, honest copy

- New device: sign in, read `settings/e2ee`, unlock with passphrase
  or recovery code; ADK lives in memory only (D3 default). Optional
  remember-device caching stays off unless the maintainer accepts
  the device-compromise trade-off with an idle lock.
- Recovery code is mandatory before migration starts (D4); migration
  does not begin until the user confirms saving it.
- Forgot passphrase + lost recovery code = synced ciphertext is
  unrecoverable, by anyone, including the maintainer. Authenticated
  destructive reset/delete of ciphertext is allowed (D10) and must
  never be presented as recovery.
- Copy already shipped in `src/lib/e2eeCopy.ts` (EN + BN আপনি) is the
  template: calm, explicit about metadata visibility, and explicit
  that emergency help and 999 work without unlocking. Phase-2 copy
  must extend the scope sentence per collection, in both languages,
  with native review flagged.

## 7. Migration, mixed mode, rollback

Per collection, reusing the pilot state machine
(`preparing → migrating → enabled`, `rolling-back`, `disabled`):

1. Reads accept both plaintext and envelope documents during
   transition (mixed mode); writes are always envelopes once
   migration starts for that collection.
2. Migration rewrites documents in bounded batches, records
   `migrated`/`remaining` in `settings/e2ee.collections`, and is
   resumable after interruption; a document is never deleted before
   its envelope write is confirmed.
3. Rollback is an explicit decrypting migration back to plaintext
   (D7), never a silent flag flip that strands ciphertext.
4. Old clients: a client that does not understand envelopes must
   show locked/unavailable state for migrated collections, never
   overwrite ciphertext with plaintext. Rules enforce this for
   migrated collections the way `validPilotWrite` does for
   `dailyCheckins` today.
5. Ordering: `createdAt` stays plaintext metadata for server-side
   ordering in v1 (D2), disclosed in copy. Content fields move
   inside the envelope; rules long-text caps are replaced by
   envelope size caps for migrated collections.

## 8. Breakage analysis for generalisation

- **Admin console (`src/lib/adminSync.ts`):** operates on
  operational summaries, not user content; no decryption path is
  added. Verify no admin view reads migrated collections.
- **Export/import (`exportUserDataV2` / `importUserDataV2` in
  `src/lib/db.ts`):** export must decrypt when unlocked (usable
  backup) and offer the sealed-file route
  (`src/lib/secureExport.ts`); default when E2EE is on is a
  maintainer decision (D5: recommend ciphertext backup default,
  plaintext export only after unlock + explicit warning). Import
  into an E2EE account re-encrypts; tombstones
  (`settings/dataTombstones`) stay plaintext operational data.
- **Reports/PDF/clinician share:** generated client-side from
  decrypted data only while unlocked; locked state produces an
  honest unavailable message, never a partial silent report.
- **Synced settings incl. OpenRouter key (D6):** trusted contacts
  are needed in emergencies, possibly while locked — encrypting
  them can delay help. Options: phase-4 encryption with a
  device-local emergency copy, or explicit exclusion from the E2EE
  claim. The synced OpenRouter key should either be enveloped in
  phase 4 or forced device-only; it must not remain plaintext under
  an "all synced data encrypted" claim.
- **Chat/search/AI:** `chatMessages` migration needs locked-history
  UX and bounded ordering tests; journal/private data still never
  enters RAG/prompts, and faith content is never sent to an LLM —
  E2EE does not change those rules.
- **Delete-all / wipe:** must remove ciphertext, `settings/e2ee`
  metadata and wrap slots, and local keys per
  `src/lib/encryptionKeys.ts` lifecycle rules.

## 9. Firestore rules impact

- Generalise `validPilotWrite` to a per-collection migrated set
  driven by `settings/e2ee.collections` state, so plaintext writes
  to a migrated collection are denied once migration completes.
- Envelope validation (`validE2eeEnvelope`) already exists; extend
  size caps per collection and keep `isKnownCollection` in sync
  with `FIRESTORE_COLLECTIONS` (`src/lib/dataStores.ts`).
- Rules tests (`tests/firestore-rules.ts`) must cover: plaintext
  write denied post-migration, envelope transplant denied by AAD
  shape checks where rules can see it, metadata state transitions,
  owner-only access unchanged, moderator/admin still cannot read
  user collections.
- Rules publish order: client first, rules after, per existing
  migration practice; the Firebase account owner publishes.

## 10. Phased plan (from design note §10, pilot done)

| Phase | Collections | Gate |
|---|---|---|
| 1 pilot | `dailyCheckins` | **Shipped**; needs real-device unlock/migration evidence |
| 2 high-sensitivity text | `thoughtRecords`, `reflections`, `faithNotes`, `episodes`, `chatMessages` | Migration + mixed reads + export + locked UX tests per collection |
| 3 plans/routine/health-adjacent | `plans`, `copingCards`, `exposureSteps`, `routineItems`, `routineLog`, `moodLogs`, `sleepLogs`, `practiceSessions`, `copingFeedback`, `favorites` | Fixed-id docs, reminders, report inputs shape-tested |
| 4 sensitive settings | `settings/trustedContacts`, support messages, `settings/openrouter` | D6 decision first |
| Never/operational | `settings/dataTombstones`, E2EE metadata, non-sensitive prefs, `adminUsers`, `siteContent`, `moderators` | No synced personal content by design |

Free-only throughout: WebCrypto, no paid API/vector DB/Blaze, no
embedded keys. Bundle: crypto stays lazy-loaded per collection
transform (as `src/lib/db.ts` does for the pilot); companion assets
are never precached. Perf budget: unlock ≤ ~0.5 s on a low-end
phone, per-document encrypt/decrypt negligible vs network.

## 11. Test plan

- Crypto unit: round-trip, wrong passphrase/recovery, AAD transplant
  rejection, IV uniqueness, slot versioning, re-wrap on passphrase
  change.
- Migration/mixed-mode: interruption/resume, mixed reads, rollback,
  old-client overwrite denial, delete-all completeness.
- Feature: export/import both defaults, report locked/unlocked,
  emergency/999 path without unlock, EN/BN copy parity.
- Rules/CI: rules tests above; full suite, lint, i18n, build,
  bundle; raw-document inspection proving ciphertext-only storage
  for migrated collections.
- Device: real-phone unlock latency and migration on a low-end
  Android; iOS Safari WebCrypto/IndexedDB behaviour.

## 12. Decisions needed from the maintainer

Pilot already settled: PBKDF2 v1 (D1), memory-only session (D3
default), mandatory recovery code (D4), pilot collection (D8),
passphrase ≥12 (D9).

Still open before phase 2:

1. **Metadata exposure (D2):** accept exact timestamps, counts,
   sizes, collection names and date document ids as visible, with
   honest copy — or pay for opaque ids / coarsened timestamps?
2. **Phase-2 order:** all five text collections in one phase, or
   `thoughtRecords`/`reflections` first and `chatMessages` last
   (locked-history UX is the hard part)?
3. **Export default (D5):** ciphertext backup by default with
   warned plaintext option (recommended), or plaintext default?
4. **Trusted contacts + OpenRouter key (D6):** phase-4 encrypt,
   device-only, or explicit exclusion from the E2EE claim?
5. **Rollback (D7):** allow decrypting rollback to plaintext, or
   one-way E2EE except delete/reset?
6. **Locked reset (D10):** confirm authenticated destructive reset
   without passphrase is acceptable UX.

## 13. Acceptance-criteria mapping (#331)

- Design reviewed before implementation: this document + design
  note; phase 2 waits for §12 decisions.
- Opt-in only, zero behaviour change until enabled: pilot contract,
  kept per phase.
- Ciphertext + minimal metadata in Firestore: §§5–7, verified by
  raw-document inspection per phase.
- Wrong passphrase / lost recovery fails safely: §6, shipped copy.
- Export usable, delete-all complete: §8.
- Crypto/migration/mixed-mode tests, rules tests, build pass: §11.
