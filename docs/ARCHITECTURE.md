# Architecture

Browser SPA (React/Vite, PWA) -> Firebase Auth + Firestore (rules-enforced) + Firebase Hosting. App Check (reCAPTCHA Enterprise) initialized in src/lib/firebase.ts, but enforcement is intentionally OFF until metrics look clean, so it does not yet reject unattested requests. External free APIs called from browser: OSM/Nominatim/OSRM (map), free Cloudflare Worker + Brevo for signed-in auto-email when VITE_EMERGENCY_EMAIL_ENDPOINT is configured (worker/emergency-email, not yet deployed), otherwise FormSubmit by default (EmailJS only if its VITE_EMAILJS_* env vars are configured), AI providers (keyless routes + optional BYOK OpenRouter), Quran audio/text.

Trust boundaries: browser is untrusted; Firestore Rules are the authorization boundary for direct data access; admin/moderator cannot read users/{uid} private tree. No server means no server-side secret storage (a BYOK key can still sync to the owner's own Firestore settings doc if the user opts in), no scheduled jobs, no server rate limiting.

Target (Gate 3, needs Blaze + maintainer decision): Cloud Functions 2nd gen for scheduled medicine email, provider proxying, sign-out-all-devices; Secret Manager for SMTP/API keys; App Check + auth + schema validation + per-uid rate limits + idempotency on every callable.
