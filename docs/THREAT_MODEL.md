# Threat Model

Assets: private notes/episodes/medicine/contacts, account identity, provider keys, location, availability of panic tools.
Threats/mitigations: cross-user access (owner-only rules + whitelist + field caps, emulator tests); role escalation (admin hard-coded identity, moderator verified-email doc, client cannot write roles); XSS (React escaping, no dangerouslySetInnerHTML found, CSP in firebase.json); secret leakage (no client secrets; BYOK key risk documented); API abuse/cost (App Check, client cooldowns; server limits pending Functions); location exposure (permission only on map open, not persisted); insider misuse (admin has no private-data read path); provider outage (offline guest core, honest failure states).
Residual risk: shared-device session persistence, BYOK key sync, third-party free API availability/privacy, no server-side abuse controls until Functions.
