# Design note (#122): reliable emergency email alerts

Status: **free server-sent path implemented, not yet deployed** —
client-side FormSubmit/EmailJS auto-email shipped 2026-12-26, and the
Cloudflare Worker + Brevo path in `worker/emergency-email/` was added
2026-12-28 (see §7 decision). It stays inactive until the maintainer
completes the account/deploy steps in
`worker/emergency-email/README.md`; #122 closes only after a real
own-inbox test send succeeds.

## 1. Problem and current state

When this note was written the emergency flow only prepared a `mailto:` link;
it now also offers FormSubmit/EmailJS auto-email (see README). Call,
WhatsApp, SMS, share, and copy already work and **remain the fallback forever**.
This note covers only adding optional server-sent email for signed-in users who
saved trusted contacts and explicitly confirm each send.

## 2. Non-negotiables (from #122)

- No email API key / SMTP credential in frontend, repo, issues, or PRs.
- Recipients only from the user's own saved trusted contacts — never arbitrary
  addresses supplied in the request (that would turn the app into a spam relay).
- Explicit per-alert confirmation; honest success/failure; `mailto:` fallback kept.
- Abuse/rate-limit protection; no journal/health/precise-location data unless the
  user explicitly includes it for that alert.
- Copy still directs users to local emergency services for immediate danger;
  this is not an emergency service and delivery is never guaranteed.

## 3. Options to compare (verify current pricing/limits on decision day)

Do not copy prices from this draft — record the verified figures, date, and source
URL in §7 when choosing.

| Option | Shape | Main costs/risks to verify |
|---|---|---|
| A. Firebase Cloud Functions (callable) + transactional email provider | Reuses existing Firebase Auth/Firestore; secret in Secret Manager | Blaze plan requirement for outbound calls; function + provider free-tier limits; sender-domain verification (SPF/DKIM/DMARC); budget alerts |
| B. Other serverless host + same provider | Separate auth verification (Firebase ID token) and deploy pipeline | Extra account/secret surface; CORS/App Check equivalent; free-tier sleep/limits |
| C. Keep `mailto:` only (do nothing) | Zero cost, zero secrets | Fails #122's goal; panic-time friction remains |

Recommendation: **A, if and only if the maintainer accepts a billing-enabled
Firebase project with a hard budget alert.** Otherwise C until funding (#124) or a
verified free tier makes A safe. No implementation should start on an assumed
free tier.

## 4. Proposed flow (Option A)

1. User opens trusted-circle outreach, picks contacts, reviews the exact message.
   Location toggle defaults **OFF** (fixing today's default-on + auto-geolocation);
   turning it on is the explicit per-alert choice.
2. Confirm dialog restates recipients, message, location inclusion, and
   "not an emergency service — call local emergency services if in danger."
3. Client calls `sendEmergencyEmail({ contactIds, templateId, note, symptoms,
   location? , idempotencyKey })` — **contact IDs only, no email addresses**.
4. Function: verifies auth (+ App Check), loads
   `users/{uid}/settings/trustedContacts` server-side, resolves IDs to saved
   emails, rejects unknown IDs, enforces limits (§5), sends via provider with
   `Reply-To` = user's verified email, returns per-contact result.
5. UI shows honest state: sent / failed per contact, with one-tap `mailto:`,
   call, WhatsApp, SMS fallback. Never claim "delivered" — only "handed to the
   email provider" unless delivery webhooks are later added.

## 5. Abuse, privacy, and safety controls

- Rate limits (maintainer to set numbers, §7): per-user sends/hour and /day,
  per-recipient cap, global daily cap tied to provider quota, cooldown after send.
- Idempotency key per confirmation so double-taps/retries cannot double-send.
- Server-side validation: message length cap, template allowlist, strip/escape
  user text, no attachments, no HTML injection into the email body.
- Logs: store only timestamp, uid hash, recipient count, provider message id,
  result code. **Never log message body, symptoms, note, or location.**
  Define retention + deletion in §7; include send-log in "delete my data" scope.
- Disclosure: saved contacts are plaintext in Firestore (local cache encryption
  does not change server visibility) and the email provider will process recipient
  addresses + message. Say so in Settings/privacy copy before enabling.
- Sender identity: verified domain the maintainer owns; no spoofing the user's
  address as `From`. Bounce/complaint handling and provider acceptable-use review
  are maintainer tasks.
- Kill switch: remote config / env flag to disable sending instantly, falling back
  to `mailto:`.

## 6. Testing / acceptance mapping

- Unit: recipient resolution (unknown ID rejected), limit + idempotency logic,
  message building with/without location.
- Emulator/integration: unauthenticated call rejected; another user's contacts
  unreachable; provider failure surfaces honestly; fallback still works.
- `npm run build` + existing test suite pass; no secret in client bundle
  (grep build output) or repo history.
- Manual: send to maintainer's own test inbox only — never test on real contacts.

## 7. Decision (2026-12-28): free Worker + Brevo, no billing

Chosen because the maintainer asked for a free arrangement with no
card/billing: **Cloudflare Workers Free** (100,000 requests/day,
https://developers.cloudflare.com/workers/platform/limits/) +
**Brevo Free transactional email** (300 emails/day, verified sender
email, API key held as a Worker secret,
https://www.brevo.com/products/transactional-email/); limits verified
2026-12-28. This avoids FormSubmit per-recipient activation and
Firebase Blaze billing. Firebase Functions (Option A) is deferred
unless the free tiers prove insufficient.

Implemented in `worker/emergency-email/` + client path in
`src/lib/reachOut.ts`: template-ID allowlist only (no free-form
subject/message, no client-supplied addresses; note ≤500 chars,
symptoms allowlisted, location validated/rounded, server-built body
with 999 footer), verified-user token check mirroring
`firestore.rules`, server-side resolution from
`users/{uid}/settings/trustedContacts`, KV required in production
(unbound → 503) with caps per-user 3/hour + 10/day, per-recipient
(hashed) 2/day, global 250/day, reserve-before-send idempotency,
kill-switch env flag, exact-origin CORS (production origin only by
default), honest per-contact results, EmailJS/FormSubmit/mailto
fallbacks kept, location default off. KV hashed records TTL ≤48h;
they are outside individual delete-my-data scope and expire.

Remaining maintainer steps (unchecked = not done yet):

- [ ] Brevo free account; verify sender email; note new-account
      sending approval may take time
- [ ] Cloudflare free account; create RATE_LIMIT_KV namespace and
      uncomment its binding in `wrangler.toml` (required for
      production abuse protection)
- [ ] Set `BREVO_SENDER_EMAIL` in `wrangler.toml`;
      `wrangler secret put BREVO_API_KEY` (key never in chat/repo)
- [ ] `wrangler deploy`; set GitHub Actions variable
      `VITE_EMERGENCY_EMAIL_ENDPOINT` to the Worker URL
- [ ] Add the exact Worker host (no `*.workers.dev` wildcard) to
      `firebase.json` CSP `connect-src`, then deploy the app
- [ ] Test send to maintainer's own inbox first, then one real
      trusted contact with their knowledge; close #122 only after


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
