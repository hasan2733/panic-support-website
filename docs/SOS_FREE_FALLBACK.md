# SOS email / live location — free-tier status

Blueprint features 01 (SOS email + live location), 04 (trusted circle),
05 (SOS test center), 11/13/19 (scheduled check-in, revocable location
links) need a trusted server: Cloud Functions + Secret Manager to hold
the email-provider key, verify recipient consent, and revoke tokens.
Cloud Functions require the Firebase Blaze (billing) plan, which is a
maintainer decision and conflicts with this repo's free/open-source,
no-paid-API rule until the maintainer accepts it.

What exists today, free and honest:

- Emergency quick actions: Call primary trusted contact, Message
  (prefilled SMS the user sends), and 999 — the browser never claims
  a silent call/SMS was sent.
- Reach-out email attempt with provider-confirmed status only.
- Nearby hospitals with real routes; no fake travel times.
- Offline pack: calm tools work without network and never show a
  false "sent" state.

Not built, deliberately: automatic SOS email, live/background location
sharing, acknowledgement links, scheduled escalation. Faking any of
these client-side would require storing secrets in the browser or
claiming delivery that never happened. If the maintainer enables
Blaze, implement per the blueprint: consent-first contacts, incident
state machine, idempotent sends, expiring/revocable location tokens,
truthful Queued/Accepted/Delivered/Acknowledged states.
