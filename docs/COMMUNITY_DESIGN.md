# Community Feature — Design & Prototype Specification

Status: **The UI is still the local-only interactive prototype (`/?community=1`,
behind `COMMUNITY_ENABLED`). The production Firestore backend (rules +
emulator tests) now lives in `firestore.rules`; the shipped prototype does not
read or write it yet, and no public posts are deployed by this PR.**

## 1. Purpose & Hard Boundaries

A calm, peer-support community where people living with panic and anxiety can share lived coping experiences, ask general non-diagnostic questions, support one another, and read general educational replies from admin-verified clinicians.

**Non-goals / hard rules:**
- **Not medical care:** no personal diagnoses, prescriptions, medication changes, or dosage guidance.
- **Not emergency response:** crisis or urgent physical symptoms always show **999 first (free, 24h)** and **Kaan Pete Roi `09612-119911` (daily 3pm–3am, call charges may apply; never free / never 24/7)**.
- **Zero private-data mixing:** journal entries, check-ins, episode logs, sleep/mood history, and personal contacts are **never** read by or published to the community.
- **Faith stays self-select only:** no religion inference, no faith prompts pushed into community posts.
- **Free-tier first:** text-only v1 (no image/video uploads), paginated queries, capped text lengths, no paid moderation APIs.
- **Guests stay welcome:** guests can browse approved content and try the local prototype; production writes require a verified account + accepted community guidelines.

## 2. Roles & Permissions

| Role | Read approved | Create post/comment & vote | Report content | View pending/hidden & act in moderation queue | Verify / revoke doctor badge |
|---|---|---|---|---|---|
| `guest` | Yes | Local demo only (prod: sign in) | Prod: sign in | No | No |
| `member` | Yes | Yes (pseudonym) | Yes | Own pending posts only | No |
| `verified_doctor` | Yes | Yes (with verified badge) | Yes | Own pending posts only | No |
| `moderator` | Yes | Yes | Yes | Yes (`approve`, `hide`, `remove`, `lock`, `unlock`) | No (can flag for admin review) |
| `admin` | Yes | Yes | Yes | Yes | Yes (with offline BMDC check + audit log) |

## 3. Verified Doctor Badge Policy

A doctor badge must **never** be self-assigned or inferred from a display name.

1. **Application (offline/admin-reviewed):** clinician submits full name, BMDC registration number (Bangladesh Medical & Dental Council), specialty, practice/hospital, and proof of identity. Documents are reviewed offline and **never stored in public Firestore docs**.
2. **Manual verification:** admin confirms the registration number against the official registry, records `verifiedAt`, `expiresAt` (annual renewal), and `verifiedByUid` in an append-only audit log.
3. **Server-side grant only:** a trusted admin backend / Cloud Function sets the `verifiedDoctor: true` custom claim and writes a read-only `doctorBadges/{uid}` document (`status: 'verified' | 'revoked' | 'expired'`, `specialty`, `registryHint`, `verifiedAt`, `expiresAt`).
4. **Clear badge framing:** tapping the badge always shows: *"Identity verified — general education only, not a personal diagnosis, prescription, or treatment plan."*
5. **Revocation & expiry:** expired or revoked badges automatically stop displaying; past comments keep their content with a *"Badge expired/revoked"* note rather than silently disappearing.

## 4. Data Model (Production Blueprint)

```text
communityPosts/{postId}
  authorUid: string
  authorHandle: string            // pseudonym by default, never email
  authorRoleSnapshot: 'member' | 'verified_doctor'
  doctorBadgeId?: string          // read-only pointer to doctorBadges/{uid}
  topic: 'coping' | 'panic-story' | 'question' | 'sleep-routine' | 'support'
  title: string                   // 4..120 chars
  body: string                    // 10..2000 chars
  status: 'approved' | 'pending' | 'hidden' | 'removed'
  locked: boolean
  safetyFlags: string[]           // server-derived tags
  voteScore: number               // rules-validated client counter
  upvotes: number                 // rules-validated client counter
  downvotes: number               // rules-validated client counter
  commentCount: number            // rules-validated client counter
  lastCommentId?: string          // last comment counted, for delete checks
  createdAt: Timestamp
  updatedAt: Timestamp

communityPosts/{postId}/comments/{commentId}
  authorUid: string
  authorHandle: string
  authorRoleSnapshot: 'member' | 'verified_doctor'
  body: string                    // 2..1000 chars
  status: 'approved' | 'pending' | 'hidden' | 'removed'
  safetyFlags: string[]
  voteScore: number
  upvotes: number
  downvotes: number
  createdAt: Timestamp

communityVotes/{targetKey}_{uid}  // targetKey = post_{id} | comment_{id}
  targetType: 'post' | 'comment'
  targetId: string
  postId: string
  uid: string
  value: 1 | -1
  updatedAt: Timestamp

communityReports/{reportId}
  targetType: 'post' | 'comment'
  targetId: string
  postId: string
  reporterUid: string
  reason: 'crisis-risk' | 'medical-advice' | 'harassment' | 'privacy-leak' | 'misinfo' | 'spam' | 'other'
  note: string                    // <= 400 chars
  status: 'open' | 'resolved'
  createdAt: Timestamp

doctorBadges/{uid}                // admin/server write only
  displayName: string
  specialty: string
  registryLabel: string           // masked/short reference, e.g. BMDC A-XXXXX
  status: 'verified' | 'revoked' | 'expired'
  verifiedAt: Timestamp
  expiresAt: Timestamp
  auditNote: string

moderationLogs/{logId}            // append-only, moderator/admin read
  actorUid: string
  actorRole: 'moderator' | 'admin'
  targetType: 'post' | 'comment' | 'doctor-badge'
  targetId: string
  action: 'approve' | 'hide' | 'remove' | 'lock' | 'unlock' | 'verify-doctor' | 'revoke-doctor'
  previousStatus: string
  nextStatus: string
  reason: string
  createdAt: Timestamp
```

## 5. Safety-First Moderation Pipeline

1. **Client pre-submit check (instant feedback):** reuses `classifySafety` and `guardModelReply` from `src/lib/safetyPolicy.ts`, plus PII checks (BD phone numbers outside `{999, 09612-119911}` and email addresses).
   - **Crisis or medical red flag:** shows the **999-first** + **Kaan Pete Roi `09612-119911` (daily 3pm–3am; call charges may apply)** panel immediately. Does **not** shame the user; flags the post for rapid moderator review.
   - **Medication/dosage, diagnosis claim, or invented contact:** holds the submission as `status: 'pending'` (`autoHold: true`) with an honest EN/BN note so unreviewed medical advice never reaches the public feed.
   - **PII warning:** warns before posting phone numbers or emails.
2. **Community reporting:** any user can report a post or comment once per target (deduped by `reporterUid + targetId`). A report with `crisis-risk` or `medical-advice` surfaces at the top of the moderation queue.
3. **Moderator actions:** `approve`, `hide` (soft-hide from public feed, reversible), `remove` (tombstone copy only, reversible only by admin audit), `lock` / `unlock` (prevents new comments while keeping reading available). Every action appends an immutable log entry.
4. **No dark patterns or guilt:** upvote/downvote aggregates are calm and simple (no follower counts, streaks, leaderboards, or karma pressure). Downvotes are clamped cleanly with `aria-pressed` states and never trigger punitive notifications.

## 6. Firestore Security Rules (implemented)

The live rules in `firestore.rules` implement the backend and are covered by
`tests/firestore-rules.ts` plus `tests/community-firestore.ts`
(`npm run test:rules`, Firestore emulator, demo project only). Signed-in
viewers read and write these collections through `communityFirestore.ts` and
`useCommunityFirestore.ts`; guests keep the device-local prototype.

Key invariants:

- **Access:** approved posts and approved comments on approved posts are
  readable by anyone (including guests); an author reads their own pending
  item; moderators/admin read every status. Listing requires a matching
  query (`status == 'approved'`), because Firestore rules are not filters.
- **Verified doctor:** `authorRoleSnapshot == 'verified_doctor'` requires the
  `verifiedDoctor` custom claim *and* an active `doctorBadges/{uid}` document
  (`status == 'verified'`, unexpired). Badges are written only by the owner
  admin, revoked or expired rather than deleted, and the claim itself must be
  granted by a trusted backend.
- **Crisis screening:** `safetyFlags` is a closed enum. Any hold flag
  (`crisis`, `medical`, `medication-dosage`, `diagnosis-claim`,
  `invented-contact`) forces `status == 'pending'` *and* requires a matching
  open `communityReports/{targetType}_{targetId}_{uid}` document in the same
  write batch, so unreviewed unsafe content cannot reach the public feed.
- **Vote integrity:** vote documents use deterministic ids
  (`post_{id}_{uid}` / `comment_{id}_{uid}`), hold only `-1` or `1`, reject
  self-votes and votes on unapproved content, and can only be changed or
  deleted by their owner. Counters use a free, rules-validated client model:
  the vote/comment write and the counter update happen in one transaction,
  and the rules recompute the exact delta from `getAfter` on the sibling
  document. A vote without the matching counter update is rejected, direct
  counter inflation is rejected, and `voteScore == upvotes - downvotes` is
  enforced. No Cloud Function is required.
- **Abuse and rate limits:** every post, comment, and user-initiated report
  also writes `communityRateLimits/{uid}` atomically. The rules require the
  relevant timestamp to be fresh (within 5 seconds of `request.time`) and
  require the previous timestamp to be older than the cooldown: 60s for
  posts, 15s for comments, 30s for reports. Timestamps are monotonic, so a
  client cannot reset its own cooldown. Auto-hold reports created with a
  held post/comment are exempt, because they are part of the safety path.
- **App Check:** `src/lib/firebase.ts` initializes App Check with reCAPTCHA
  Enterprise before Auth and Firestore, so signed-in and community requests
  carry an App Check token once enforcement is enabled in Firebase Console.
  The site key is public by design; `VITE_APPCHECK_DEBUG` is local-only and
  must never be enabled in production or CI.
- **Moderation queue:** status moves only through
  `pending → approved|hidden|removed`, `approved → hidden|removed`,
  `hidden → approved|removed`, and `removed → approved` (admin only).
  Moderators may also toggle `locked`. Content, author identity, safety
  flags, and aggregates are pinned during moderation.
- **Audit log:** `moderationLogs` is append-only (`update`/`delete` denied),
  actor-bound, and moderators read only their own entries; admins read all.

Residual risks are documented in the rules comment block: rules validate
shape and role, not prose, so a malicious client can omit `safetyFlags`;
server-side prose screening remains a Cloud Functions follow-up. Counters
are no longer a function follow-up: they are client-written but the rules
prove each delta against the sibling vote/comment document.

### Client wiring

- `communityFirestore.ts` is the only module that calls Firestore. It maps
  docs to the existing UI types, plans writes (including the crisis hold +
  matching report batch), and exposes the subscriptions.
- `useCommunityFirestore.ts` resolves the viewer role and subscribes only to
  the queries the rules allow; guests skip every subscription.
- `CommunityHost` runs `mode="auto"`: signed-in → live, guest → local demo.
  `mode="local"` keeps the demo for tests; `mode="firestore"` forces live.
- Doctor verification is owner-admin only; the UI states that the
  `verifiedDoctor` claim must still be granted by a trusted backend before a
  badge confers posting rights.

### Hardening rollout

**App Check.** The client already initializes App Check with reCAPTCHA
Enterprise before Auth and Firestore. To turn enforcement on safely:

1. Deploy with the production site key (`VITE_FIREBASE_APPCHECK_SITE_KEY`
   overrides the baked-in public key). For localhost only, set
   `VITE_APPCHECK_DEBUG=true`, register the printed debug token in Firebase
   Console > App Check > Apps > Manage debug tokens, and never enable it in
   production or CI.
2. In Firebase Console > App Check > APIs, enable App Check for Cloud
   Firestore and Authentication. Leave enforcement in monitoring mode until
   the verified-request percentage looks healthy.
3. Confirm the hosting CSP still allows
   `https://recaptchaenterprise.googleapis.com` and
   `https://firebaseappcheck.googleapis.com` (covered by
   `src/lib/firebase.test.ts`).
4. Enforce, then watch the App Check metrics and the moderation queue for
   rejected legitimate clients. App Check complements the rules; it does not
   replace them.

**Rate limits.** Cooldowns are intentionally short and per-account. They stop
rapid accidental double-submits and simple scripted spam; they are not a
substitute for App Check or moderation. If a legitimate user hits a cooldown,
the UI shows a calm wait message with the remaining seconds. The
`communityRateLimits` documents contain only timestamps and the uid, never
private journal data.

**Counters.** No Cloud Function is required. If a future migration or bulk
import changes votes/comments, run a one-off backfill that recomputes
`upvotes`, `downvotes`, `voteScore`, and `commentCount` from the vote/comment
documents; do not hand-edit counters in production.

## 7. UI Status vs Backend Enforcement

| Area | UI status (this PR) | Backend enforcement |
|---|---|---|
| Storage | Signed-in: live Firestore collections; guests: device-local `localStorage` prototype | Firestore rules live |
| Auth & roles | Role resolved from Auth (`isAuthorizedAdmin`, moderator grant, verifiedDoctor claim + active badge); guests use the preview switcher | Rules enforce verified user + claim + active badge; the claim grant still needs a trusted backend |
| Votes & counts | Live vote writes through deterministic docs; counters update atomically and stream back to the UI | Deterministic vote docs, `±1`, no self-votes; vote/comment + counter writes are paired, delta-checked, and cannot be inflated or skipped |
| Safety checks | On-device pre-submit check + hold banner; crisis/medical items are held and reported | Rules force held items to `pending` + a matching report; server-side prose screening is still a function follow-up |
| Doctor badge | Admin form verifies/revokes live badges; real badges show on posts/comments; guests see the fictional sample | Admin-written `doctorBadges` with schema, expiry, and claim/badge binding enforced |
| Moderation | Live review queue (posts, pending comments, reports) with approve/hide/remove/lock + resolve | Status matrix, pinned fields, actor-bound logs |
| Audit log | Live moderator/admin log view | `moderationLogs` append-only + actor-bound, emulator-tested |
| Media | Text only | Remains text only in v1 (cost/safety) |

## 8. Launch Prerequisites (Before Turning On Live Backend)

1. ~~Separate backend PR adding live `firestore.rules` + emulator tests for every role/field/size check.~~ Done: `tests/firestore-rules.ts` covers the community backend under `npm run test:rules`.
2. Moderator staffing plan & escalation SLA for `crisis-risk` / `medical-advice` reports.
3. Written Terms of Use, Community Guidelines, and privacy disclosure (EN + native-reviewed BN).
4. Independent verification workflow for BMDC doctor badge requests + renewal calendar.
5. Rollback flag test (`COMMUNITY_ENABLED = false` removes route & entry points cleanly).
6. App Check enforcement enabled for Firestore + Auth after a clean monitoring window.
7. Moderation queue monitoring for rate-limit or App Check false positives; adjust the client wait copy if real users hit cooldowns.
