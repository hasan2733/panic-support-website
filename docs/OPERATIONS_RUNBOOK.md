# Operations Runbook

Deploy: merging to main triggers the Firebase Hosting deploy workflow (build + deploy); Firestore rules are not deployed by that workflow and must be published separately after review. Rollback: redeploy previous hosting release; revert rules commit and redeploy rules.
Incidents: provider outage -> honest in-app failure, guest core stays up; leaked BYOK key -> user rotates at provider, clear Settings; abuse spike -> App Check metrics, tighten rules/quotas; bad deploy -> rollback hosting; suspected data exposure -> disable affected rules path, audit adminUsers/moderators, notify owner.
Backups: Firestore managed export not verified in repo — owner must configure and test restore before claiming backups. Budget alerts: configure in Google Cloud console; alerts notify, quotas hard-stop where available.
Manual setup remaining: Blaze + Functions + Secret Manager for scheduled email; staging Firebase project; backup schedule; MFA configuration.
