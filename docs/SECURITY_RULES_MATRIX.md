# Security Rules Matrix

| Path | Read | Create/Update | Delete |
|---|---|---|---|
| users/{uid}/{known}/{doc} | owner+verified | owner+verified + validation caps | owner+verified |
| adminUsers/{uid} | owner/admin (not moderator) | owner+verified, schema, immutable uid/createdAt | owner/admin |
| siteContent/{id} | verified if published; drafts admin/moderator only | admin/moderator, schema, immutable createdAt | admin/moderator |
| moderators/{email} | admin or own verified email | admin only, schema | admin only |
| everything else | deny | deny | deny |

Known user collections include `copingFeedback` (coping ratings,
exact-shape validator, no free-text field; owner+verified only,
admin/moderator have no read path). Publish firestore.rules
before/with any client release that syncs a new collection.

Tests: tests/firestore-rules.ts via `npm run test:rules` (emulator, demo project).
