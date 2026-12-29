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
| communityReports/{targetType}_{id}_{reporterUid} | reporter, moderator, admin | verified user; deterministic id (one per reporter/target); `open` only | admin |
| doctorBadges/{uid} | anyone | admin only, schema + active expiry + caller-bound `verifiedByUid` | never (revoke instead) |
| moderationLogs/{id} | admin; moderator own entries | moderator/admin, actor-bound, action/target enums | never (append-only) |
| everything else | deny | deny | deny |

Known user collections include `copingFeedback` (coping ratings,
exact-shape validator, no free-text field; owner+verified only,
admin/moderator have no read path). Publish firestore.rules
before/with any client release that syncs a new collection.

Community backend notes:

- `communityPosts.voteScore`, `upvotes`, `downvotes`, and `commentCount`
  are server-owned aggregates. Clients must write `0` on create and can
  never change them; a Cloud Function must maintain the counters.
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

Tests: tests/firestore-rules.ts and tests/community-firestore.ts via
`npm run test:rules` (emulator, demo project).
