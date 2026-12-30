# Full-scan follow-ups (#380) — audit 2026-12-30

Base: main `a87831c`. Per-item status with evidence; code fixes
land in the PR that adds this file. Nothing here enables App
Check enforcement, publishes rules, or touches Firebase Console.

## 1. EN meditation audio binary — shipped; listen-check remains

- All EN paragraph segments exist as `.mp3.b64` under
  `public/audio/en/meditations/` (calm-breathing 18, grounding 13,
  muscle-relaxation 14), including the regenerated neutral-copy
  segments (calm-breathing para 8, grounding paras 9–10). Their
  hashes match the 2026-12-28 audio-cleanup workspace copy, i.e.
  the b64 route already shipped them; no binary push is pending.
- Transcripts/scripts carry the neutral copy (no "you are safe /
  will pass"); 999 caveat present.
- Remaining (human): listen to the three spliced paragraphs for
  the voice change (replacement voice differs from the original
  narrator). If unacceptable, re-record those paragraphs in the
  original voice. Owner: Abid.

## 2. Wipe atomicity — fixed in this PR

Old `wipeUserData` deleted collection-by-collection and wrote the
tombstone last: a mid-wipe failure lost the deleted-hash record
(pre-wipe backup could resurrect the deleted half) and local data
could re-upload. Now: collect all docs first (read failure
deletes nothing) → tombstone written first → local stores cleared
→ cloud deletes (tombstone excluded). Any later failure leaves a
state a retry finishes idempotently. Regression test injects a
batch-commit failure and verifies tombstone + local-cleared +
no-resurrect + retry completion.

## 3. Cross-tab encryption key race + AAD — fixed in this PR

- Race: seven store modules read the key in one IndexedDB
  transaction, generated a key, and put it in a second
  transaction. Two tabs on first run could generate different
  keys; the second put overwrote the first, orphaning ciphertext
  the losing tab had written. All seven now share
  `getOrCreateEncryptionKey` (encryptionKeys.ts): candidate key
  generated first, then get-or-put inside ONE readwrite
  transaction, which IndexedDB serializes across tabs.
- AAD: envelopes are now v2 with AES-GCM additionalData binding
  the store key id (`psw-enc-v2:<keyId>`), so ciphertext copied
  into another store's slot fails authentication. v1 envelopes
  (no AAD) still decrypt; the next write upgrades them. Scope is
  deliberately not bound because the export readability check
  decrypts raw envelopes without a scope.
- Tests: concurrent first-run callers get one stored key; AAD
  mismatch rejects; legacy v1 envelope still decrypts.

## 4. App Check enforcement — decision steps (not enabled here)

Code state: App Check initializes before Auth with reCAPTCHA
Enterprise and token auto-refresh (`src/lib/firebase.ts`); debug
token is opt-in localhost-only. Enforcement is a Firebase
Console switch owned by the hasan.tng33 account. Steps:

1. Firebase Console → App Check → APIs: check verified-request
   % for Firestore and Authentication over at least a few days
   of real traffic. Investigate any unverified share that looks
   like real users (old browsers, blocked reCAPTCHA domains)
   before enforcing — enforcement rejects those requests.
2. Revoke any registered debug tokens that are no longer needed
   (App Check → Apps → debug tokens).
3. Enable enforcement for Firestore first, watch error rates /
   user reports for a day, then Authentication. Rollback is the
   same switch (unenforce) and takes effect without a deploy.
4. Guest/local-only use must keep working either way: it does
   not depend on Firestore/Auth requests succeeding.

## 5. firestore.rules publish — done; no diff since

Published 2026-12-30 11:01 Dhaka from main `4a06687` (1,951
lines) by the hasan.tng33 side; moderator re-appointment was not
needed (0 moderators / legacy grants). On current main the file
is still 1,951 lines and its last change is `4a06687` itself
(only #677 Roman Bangla landed after, no rules change), so the
published rules match the repo. Report-only; nothing to publish.

## 6. Real-phone Bangla audio first-play — Abid's device

Headless tests cannot prove first-tap playback on a real phone
(autoplay policy + primer). Checklist: hard-reload the live
site, Bangla UI, tap a meditation/technique/Learning audio as
the very first interaction — audio starts without a second tap,
"Now speaking" label is honest, pause/resume works, rotate and
background-return do not stall. Record device/OS/browser and
pass/fail. Owner: Abid.
