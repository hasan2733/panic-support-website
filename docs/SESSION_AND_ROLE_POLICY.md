# Session and Role Policy

Current: Firebase Auth default persistence (local), short-lived ID tokens auto-refreshed; guest core needs no account and must never be blocked by session expiry. No idle lock, remember-device choice, auth-age cap, MFA claim, or sign-out-all-devices yet.
Target phased: session persistence default + explicit remember-device; idle warning/lock (admin stricter); recent-auth for sensitive actions; role review every 6-12 months with optional expiresAt; MFA only when configured and verified. Roles: owner-admin (hard-coded identity in rules), moderator (verified email + moderators doc), user, guest. No super-admin private-data access.
