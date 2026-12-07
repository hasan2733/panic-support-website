# Security Policy

## Reporting a vulnerability

If you find a security issue in this project, please report it responsibly:

- If GitHub private vulnerability reporting is enabled on this repository, use
  the **Security → Report a vulnerability** flow — it keeps the report private
  while we prepare a fix.
- If that option is not available, open an issue titled "Security issue" with
  no exploit details and a short description of the affected area. We will
  follow up with a private channel to receive the full report.

Do not post working exploits or live credentials in a public issue.

## What not to post publicly

This is a personal-support app. Please never include in an issue or pull
request:

- Real OpenRouter API keys or any other credentials
- Data exports (`panic-support-export-*.json`) or other user data
- Email addresses, names, or phone numbers of real people (including your own
  emergency contacts)
- Personal journal entries, episode logs, chat transcripts, or Faith Corner
  notes

Use placeholders (e.g. `sk-or-v1-…`, `user@example.com`) in reproduction
steps instead.

## Scope notes

- The bundled Firebase web config is intentionally public; per-user data
  protection comes from `firestore.rules`, not from the API key.
- Account-synced AI chat settings live under each user's own Firestore tree
  and are only readable by that user when the rules are deployed.

This app is a personal support tool — it is not medical advice, not a
diagnosis, and not a replacement for professional treatment or emergency
care.
