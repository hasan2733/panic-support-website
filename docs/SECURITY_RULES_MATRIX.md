# Security Rules Matrix

| Path | Read | Create/Update | Delete |
|---|---|---|---|
| users/{uid}/{known}/{doc} | owner+verified | owner+verified + validation caps | owner+verified |
| adminUsers/{uid} | owner/admin (not moderator) | owner+verified, schema, immutable uid/createdAt | owner/admin |
| siteContent/{id} | verified if published; drafts admin/moderator only | admin/moderator, schema, immutable createdAt | admin/moderator |
| moderators/{email} | admin or own verified email | admin only, schema | admin only |
| communityPosts/{id} | approved: anyone; author: own pending; moderator/admin: all | verified user, role-snapshot binding, shape/length caps; authors cannot edit | author or admin |
| communityPosts/{id}/comments/{cid} | approved comment on approved post: anyone; author: own pending; moderator/admin: all | verified user; parent post approved + unlocked; crisis hold requires `pending` + matching report | author or admin |
| communityVotes/{targetType}_{id}_{uid} | own vote only | verified user; deterministic id; value ±1; no self-votes; target approved | own vote |
| communityReports/{targetType}_{id}_{reporterUid} | reporter, moderator, admin | verified user; deterministic id (one per reporter/target); `open` only; reporter cooldown | admin |
| communityRateLimits/{uid} | owner | owner+verified; timestamps only, fresh + monotonic | never |
| doctorBadges/{uid} | anyone | admin only, schema + active expiry + caller-bound `verifiedByUid` | never (revoke instead) |
| moderationLogs/{id} | admin; moderator own entries | moderator/admin, actor-bound, action/target enums | never (append-only) |
| everything else | deny | deny | deny |

Known user collections include `copingFeedback` (coping ratings,
exact-shape validator, no free-text field; owner+verified only,
admin/moderator have no read path). Publish firestore.rules
before/with any client release that syncs a new collection.

Community backend notes:

- Counters are client-maintained but rules-validated, so no Cloud Function
  is required. `voteScore`, `upvotes`, and `downvotes` must change by the
  exact delta of the sibling vote document (checked with `getAfter`), and
  `voteScore == upvotes - downvotes`. `commentCount`/`lastCommentId` must
  change with the sibling comment create/delete. Direct counter edits,
  votes without counter updates, and comment writes without the post count
  update are denied. Clients still write zeroed counters on create.
- `communityRateLimits/{uid}` is a per-account cooldown document written in
  the same transaction as each post/comment/user report. The rules require
  the relevant timestamp to be fresh (within 5s of `request.time`) and the
  previous timestamp to be older than the cooldown (60s posts, 15s
  comments, 30s reports). Timestamps are monotonic, so a client cannot
  reset its cooldown. Auto-hold reports for held posts/comments are exempt.
- A post or comment carrying a hold flag (`crisis`, `medical`,
  `medication-dosage`, `diagnosis-claim`, `invented-contact`) must be
  created as `pending` and must include a matching `communityReports`
  document in the same write batch.
- `verified_doctor` posts require both the `verifiedDoctor` custom claim
  and an active `doctorBadges/{uid}`. The badge document can be written by
  the owner admin, but the custom claim must be granted by a trusted
  backend.
- Reads null-guard `resource`, so reading an absent item is a clean
  permission decision instead of a rules evaluation error. Vote lookups use
  queries (`where('uid', '==', uid)`), not `getDoc` of a guessed id.
- The client data layer (`communityFirestore.ts` + `useCommunityFirestore.ts`)
  is the only caller; guests keep the local prototype.

App Check is initialized with reCAPTCHA Enterprise before Auth/Firestore in
`src/lib/firebase.ts`; enforcement is enabled in Firebase Console after a
monitoring window. `src/lib/firebase.test.ts` checks the initialization order
and the hosting CSP endpoints. Tests: tests/firestore-rules.ts and
tests/community-firestore.ts via `npm run test:rules` (emulator, demo
project).
