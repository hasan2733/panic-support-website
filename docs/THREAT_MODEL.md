# Threat Model

Assets: private notes/episodes/medicine/contacts, account identity, provider keys, location, availability of panic tools.
Threats/mitigations: cross-user access (owner-only rules + whitelist + field caps, emulator tests); role escalation (admin hard-coded identity, moderator verified-email doc, client cannot write roles); XSS (React escaping, no dangerouslySetInnerHTML found, CSP in firebase.json); secret leakage (no client secrets; BYOK key risk documented); API abuse/cost (App Check initialized but enforcement OFF, so not yet a blocking control; client cooldowns/rate limits; server limits pending Functions); location exposure (permission requested only when the user opens the emergency map or ticks location in reach-out; held in memory, not persisted, and shared only in a message the user chooses to send); insider misuse (admin has no private-data read path); provider outage (offline guest core, honest failure states).
Residual risk: shared-device session persistence, BYOK key sync, third-party free API availability/privacy, no server-side abuse controls until Functions.

## STRIDE: share packets, local search, coping sync (#439)

Scope: three features that move or expose private data — clinician
share packets (`src/lib/sharePacket.ts`), encrypted local search
(`src/lib/localSearch.ts`, `LocalSearchPanel`), and coping-rating
sync (`src/lib/copingFeedback.ts` + shared pending-sync queue).
Each row: threat → existing mitigation → residual risk / follow-up.
This is a living audit aid, not a certification.

### 1. Clinician share packets (encrypted, expiring, consent-scoped)

| STRIDE | Threat | Mitigation in code | Residual |
|---|---|---|---|
| Spoofing | Attacker forges a packet pretending to be the user's | AES-GCM authenticated ciphertext; key travels in the share link fragment, never to a server; tampering fails GCM auth | Anyone holding the full link can open it until expiry — link = bearer credential, stated in UI |
| Tampering | Expiry or payload edited to extend/replace contents | Expiry (`1h`/`24h`/`7d`) is inside the authenticated ciphertext; edits fail decryption | Clock skew on viewer device can shift effective expiry slightly |
| Repudiation | User denies sharing / clinician denies receiving | Packet carries creation + expiry metadata; consent sections are explicit in UI | No server receipt exists (by design, free/no-backend); no non-repudiation proof either way |
| Information disclosure | Packet leaks sections the user did not consent to; QR/link photographed | `buildConsentedData` strictly picks consented sections/safe fields; QR encodes the same link offline (zero-dependency encoder); guest mode requires explicit consent | Screenshot/photo of an opened packet cannot be recalled; revocation is device-local (below) |
| Denial of service | Oversized packet/QR breaks viewer | QR encoder returns null when oversized instead of truncating; payload fields are capped | Very large journals produce large links that some messengers truncate |
| Elevation of privilege | Viewer uses packet to reach account data | Packet is a standalone encrypted blob; no account, session or Firestore path is exposed | None known |

Revocation honesty: revoking (`psw_share_revoked_v1`) blocks reopening
on this device immediately; it cannot remotely erase a copy already
opened elsewhere, because no server stores packets. The UI says so.

### 2. Encrypted local search (in-memory index over decrypted records)

| STRIDE | Threat | Mitigation in code | Residual |
|---|---|---|---|
| Spoofing | Another scope's records searched as if they were the user's | Index is built per active data scope; scope-change and PIN-lock events clear query/results immediately | Shared unlocked device = full access (device lock is the boundary) |
| Tampering | Index persisted and later altered to surface deleted entries | Index is rebuilt strictly in memory and never written to localStorage/IndexedDB/Firestore; wipe/logout/PIN-lock removal is instantaneous | In-memory index lives for the panel's lifetime; a compromised page (XSS) could read it — CSP + React escaping are the controls |
| Repudiation | Queries logged somewhere attributable | Queries and index are never saved, synced or exported | Browser history/autocomplete outside the app is out of scope |
| Information disclosure | Search snippets leak entries while PIN-locked or in guest rendering of a signed-in account | `isSearchBlockedByPin` returns no results; panel clears on `PIN_LOCK_EVENT`; guest scope never reads account records | Snippets show matched text on screen by design — shoulder-surfing on an unlocked device |
| Denial of service | Huge journal freezes the panel while indexing | Chunked async build with progress + cancel (#441); previous index keeps serving; 5,000-entry performance test | Extremely large single entries can still make one chunk slow |
| Elevation of privilege | Search reaches faith/journal data an AI prompt must never see | Search is local-only; journal/private data never enters RAG/prompts; faith content never sent to an LLM | None known; import-boundary tests guard companion separation |

### 3. Coping sync (guest device-only vs signed-in Firestore sync)

| STRIDE | Threat | Mitigation in code | Residual |
|---|---|---|---|
| Spoofing | Another user writes/reads my ratings | Owner-only Firestore rules for `users/{uid}/copingFeedback`; emulator rules tests cover anon/other/admin denial | Firebase account compromise = data compromise (not E2EE; documented in README) |
| Tampering | Stale device resurrects a deleted rating | Delete tombstones + coalesced pending-sync queue; failed pull queues no diff ops; merge property tests | Long-offline device with an old queue can still re-upload pre-delete state if tombstone aged out |
| Repudiation | Rating attributed to the wrong scope | Scope is derived at the call site (guest `null` vs account uid), never from ambient active-scope state in Panic Mode capture | None known |
| Information disclosure | Guest ratings silently adopted into an account; PIN-locked view reads account ratings | Guests never queue and never reach the cloud; guest entries are never auto-adopted (export/import only); PIN-lock/guest rendering hides capture and never reads the store | On-device cache is encrypted, but an unlocked signed-in session shows ratings by design |
| Denial of service | Sync queue blocks forever on a poisoned op | Permission failures drop the op instead of blocking the queue; offline ops coalesce per document and retry on reconnect | Queue is per-device; clearing site data loses unflushed ops (local encrypted copy remains the source until flush) |
| Elevation of privilege | Admin/moderator reads coping data via role | Rules deny admin/moderator access to private collections; role docs are client-unwritable | Project owner with Firebase console access could technically read synced data — documented, does not |

### Cross-cutting residual risks

- Shared-device session persistence and the device lock remain the
  real boundary for guest data; PIN lock mitigates, not eliminates.
- No server-side abuse controls until Functions exist; App Check
  enforcement is still off (see top of this file).
- Crisis safety is never traded for privacy features: 999 stays
  visible/reachable in every state above, Kaan Pete Roi
  09612-119911 is stated daily 3pm-3am (never free/24-7).
