# Free emergency-email Worker (#122)

Server-sent emergency email for Panic Support with **no paid service and
no card**: [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/)
(100,000 requests/day) + [Brevo Free transactional email](https://www.brevo.com/products/transactional-email/)
(300 emails/day), limits verified 2026-12-28. This removes the FormSubmit
first-send activation problem for signed-in users. FormSubmit / EmailJS /
mailto / WhatsApp / SMS / call remain as fallbacks in the app.

**Status: deploy wiring in progress (2026-12-28).** Brevo account is
validated with a verified "Panic Support" sender, the KV namespace
exists and is bound in `wrangler.toml`, and the Worker deploys via
Cloudflare Workers Builds (Git integration, root directory
`/worker/emergency-email`). Until the endpoint variable is set in
the app build and a real test email to the maintainer's own inbox
succeeds, the app keeps using the existing EmailJS/FormSubmit path
and issue #122 stays open.

## How it works

1. The signed-in app POSTs `{ contactIds, templateId, lang, note?,
   symptoms?, includeLocation?, location?, senderName, idempotencyKey }`
   with the user's Firebase ID token. **No free-form subject/message
   and no recipient addresses are accepted** — subject/body are built
   server-side from a fixed template allowlist (note capped at 500
   chars, symptoms allowlisted, location validated/rounded), with a
   999 / not-an-emergency-service footer. This stops the shared Brevo
   sender becoming a spam relay.
2. The Worker verifies the token (RS256, Google securetoken JWKS,
   iss/aud/exp/sub), then reads `users/{uid}/settings/trustedContacts`
   from Firestore with the caller's own token and resolves IDs to the
   saved emails. Unknown IDs are rejected per-contact.
3. Caps via `RATE_LIMIT_KV`: per-user 3/hour + 10/day, per-recipient
   (hashed) 2/day, global 250/day, max 10 recipients, deduped;
   counters + idempotency are reserved before sending and replaying a
   key returns stored results with zero extra sends. **KV is required
   in production** — unbound returns 503 and the app falls back
   (`ALLOW_UNBOUND_KV_DEV="true"` is local-dev only). KV is eventually
   consistent, so caps are soft; Brevo's 300/day is the backstop.
   Kill switch: `EMERGENCY_EMAIL_DISABLED="true"` → 503 fallback.
4. Each email is sent via Brevo with the verified sender and
   `Reply-To` = the user's verified email. "Sent" means Brevo accepted
   it; inbox delivery is never claimed. Message/recipient/location are
   never logged.

## Setup (maintainer, all free, no card)

Do these in order. **Never paste the Brevo API key into chat, an issue,
a PR, or any file in this repo** — it goes only into the Worker secret.

1. **Brevo account + verified sender**
   - Create a free account at https://www.brevo.com (no card).
   - Verify a sender email you own (Brevo → Senders & IP → Senders →
     add + confirm via the email link). Note: a new Brevo account may
     need sending approval before transactional mail actually leaves;
     that can take some time — do this step first.
   - Create an API key (Brevo → SMTP & API → API Keys). Keep it only
     for step 3.
2. **Cloudflare account + KV** (done 2026-12-28)
   - Free account at https://dash.cloudflare.com (no card).
   - KV namespace `panic-emergency-email-rate-limit` created and
     bound as `RATE_LIMIT_KV` in `wrangler.toml`.
   - `BREVO_SENDER_EMAIL` is set as a dashboard variable (Worker →
     Settings → Variables and Secrets), not committed; `keep_vars`
     in `wrangler.toml` preserves dashboard vars/secrets on deploy.
3. **Secret + deploy**
   - Set `BREVO_API_KEY` as a dashboard secret (Worker → Settings →
     Variables and Secrets → Add → Secret); paste the key there only.
   - Deploy via Workers Builds Git integration (root directory
     `/worker/emergency-email`), or `npx wrangler deploy` locally.
     Worker URL:
     `https://panic-emergency-email.abid-hasan-tng.workers.dev`.
4. **Point the app at it**
   - GitHub repo → Settings → Secrets and variables → Actions →
     Variables: add `VITE_EMERGENCY_EMAIL_ENDPOINT` = the Worker URL.
     (It is a public URL, not a secret.)
   - Pass it into the deploy build: in
     `.github/workflows/firebase-hosting-merge.yml`, under the
     `npm run build` step add
     `env: { VITE_EMERGENCY_EMAIL_ENDPOINT: "${{ vars.VITE_EMERGENCY_EMAIL_ENDPOINT }}" }`
     (this PR could not edit workflow files — GitHub App permission —
     so this one maintainer edit is required, or the variable never
     reaches the build).
   - The **exact** Worker host is in `connect-src` in
     `firebase.json` (never a `*.workers.dev` wildcard). Without
     this the browser CSP blocks the call.
   - Merge/deploy the app so the build picks up the variable.
5. **Test safely**
   - Add **your own** email as a trusted contact, sign in, and send a
     test alert to yourself first. Confirm it arrives (check spam),
     `Reply-To` is your account email, and the UI says sent only after
     Brevo confirms. Never test on real contacts.
   - Then test one real trusted contact with their knowledge.
   - Only after that should issue #122 be closed.

## Free-tier limits to remember

- Brevo Free: 300 emails/day across the account; caps (per-user
  3/hour + 10/day, per-recipient 2/day, global 250/day) keep abuse
  from eating the quota.
- Privacy: recipient address + message pass through Cloudflare and
  Brevo; the app copy names this before enabling. KV stores only
  SHA-256-hashed counter/idempotency keys with TTL ≤ 48h and result
  statuses — no message, email, location, or raw uid. Those hashed
  records cannot be individually deleted by "delete my data"; they
  expire within 48 hours.
- Workers Free: 100,000 requests/day; KV free tier covers the small
  rate-limit/idempotency records.
- If either free tier is exhausted, sends fail honestly in the UI and
  the FormSubmit/mailto/call fallbacks still work.


Timeout semantics: client waits 30s for the Worker path (15s for
EmailJS/FormSubmit). Worker upstream fetches time out at JWKS 5s,
Firestore 5s, Brevo 10s. Idempotency is peeked before loading
contacts, so a replay returns stored results (or 409 in-flight)
even if Firestore is down. For a new key, a Firestore timeout is
definitive (nothing sent, caps not yet reserved — contact
resolution happens before reserve) so the client may fall back.
Any Brevo throw (timeout or network) or Brevo 5xx is per-recipient
`unconfirmed`: the email may have been accepted, so the client
must NOT fall back (no double-send); Brevo 4xx/429 is a definitive
`failed`. Caps stay consumed with no refund, and replaying the
same idempotency key returns the stored result without
re-POSTing Brevo. Recipients send with bounded parallelism (3)
and results stay distinct (sent / unconfirmed / failed). Budget
math: worst case JWKS 5s (+5s refetch) + Firestore 5s + Brevo
ceil(10/3)=4 rounds x 10s = up to ~55s, which can exceed the
client's 30s wait; the client then reports unconfirmed (never
falls back) and the stored result is replayable by key. No
sensitive data is logged; stage names only.
