# Architecture

Browser SPA (React/Vite, PWA) -> Firebase Auth + Firestore (rules-enforced) + Firebase Hosting. App Check (reCAPTCHA Enterprise) initialized in src/lib/firebase.ts. External free APIs called from browser: OSM/Nominatim/OSRM (map), EmailJS/FormSubmit (auto-email), AI providers (keyless routes + optional BYOK OpenRouter), Quran audio/text.

Trust boundaries: browser is untrusted; Firestore Rules are the authorization boundary for direct data access; admin/moderator cannot read users/{uid} private tree. No server means no secret storage, no scheduled jobs, no server rate limiting.

Target (Gate 3, needs Blaze + maintainer decision): Cloud Functions 2nd gen for scheduled medicine email, provider proxying, sign-out-all-devices; Secret Manager for SMTP/API keys; App Check + auth + schema validation + per-uid rate limits + idempotency on every callable.
