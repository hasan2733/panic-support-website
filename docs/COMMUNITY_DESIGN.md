# Community Feature — Design & Prototype Specification

Status: **Local-only interactive prototype (`/?community=1`, behind `COMMUNITY_ENABLED` flag)**.
No live Firestore collections, no `firestore.rules` changes, and no public posts are deployed by this PR.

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
  voteScore: number               // server-maintained aggregate
  upvotes: number
  downvotes: number
  commentCount: number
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

## 6. Draft Firestore Security Rules Blueprint (NOT live in `firestore.rules`)

```text
// Blueprint only — requires separate security audit + emulator tests before enabling backend.
match /communityPosts/{postId} {
  allow read: if resource.data.status == 'approved'
    || (request.auth != null && (resource.data.authorUid == request.auth.uid || isModerator()));
  allow create: if isVerifiedUser()
    && request.resource.data.authorUid == request.auth.uid
    && request.resource.data.authorRoleSnapshot == (isVerifiedDoctor() ? 'verified_doctor' : 'member')
    && request.resource.data.status in ['approved', 'pending'] // server trigger re-checks flags
    && request.resource.data.voteScore == 0
    && request.resource.data.commentCount == 0
    && request.resource.data.title.size() >= 4 && request.resource.data.title.size() <= 120
    && request.resource.data.body.size() >= 10 && request.resource.data.body.size() <= 2000;
  allow update: if isModerator() // status/locked only via field allowlist
    || (isOwner(resource.data.authorUid) && onlyEditableContentFields());
  allow delete: if isOwner(resource.data.authorUid) || isAdmin();
}
match /communityVotes/{voteId} {
  allow read: if isSignedIn() && resource.data.uid == request.auth.uid;
  allow create, update: if isVerifiedUser()
    && request.resource.data.uid == request.auth.uid
    && request.resource.data.value in [-1, 1]
    && voteId == request.resource.data.targetType + '_' + request.resource.data.targetId + '_' + request.auth.uid;
  allow delete: if isSignedIn() && resource.data.uid == request.auth.uid;
}
match /doctorBadges/{uid} {
  allow read: if true;
  allow write: if false; // Admin SDK / Cloud Function only
}
match /moderationLogs/{logId} {
  allow read: if isModerator();
  allow create: if isModerator() && request.resource.data.actorUid == request.auth.uid;
  allow update, delete: if false; // append-only
}
```

## 7. Prototype vs Production Gap Table

| Area | This PR (Local Prototype) | Production Rollout (Future PRs) |
|---|---|---|
| Storage | Device-local `localStorage` (`psw_community_prototype_v1`), scoped per guest/account | Firestore collections + emulator rules tests |
| Auth & roles | Preview role switcher (`member`, `verified_doctor`, `moderator`, `admin`) | Firebase Auth + server custom claims |
| Votes & counts | Pure local toggle math (no double votes per demo user) | Cloud Function / transaction aggregate counter |
| Safety checks | Real `classifySafety` + `guardModelReply` + PII checks on-device | Same checks mirrored server-side on write |
| Doctor badge | Fictional sample `BMDC-DEMO-00000` + simulated admin verify/revoke | Offline BMDC review + Admin SDK claim grant + annual expiry |
| Moderation logs | Local append-only array in state/storage | Append-only Firestore `moderationLogs` collection |
| Media | Text only | Remains text only in v1 (cost/safety) |

## 8. Launch Prerequisites (Before Turning On Live Backend)

1. Separate backend PR adding live `firestore.rules` + emulator tests for every role/field/size check.
2. Moderator staffing plan & escalation SLA for `crisis-risk` / `medical-advice` reports.
3. Written Terms of Use, Community Guidelines, and privacy disclosure (EN + native-reviewed BN).
4. Independent verification workflow for BMDC doctor badge requests + renewal calendar.
5. Rollback flag test (`COMMUNITY_ENABLED = false` removes route & entry points cleanly).
