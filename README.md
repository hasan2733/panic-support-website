<div align="center">

# 🌿 Panic Support

**A calm, free, open-source space for panic and anxiety support — breathing, grounding, gentle games, journaling, and an AI reflection chat. No account needed to get help.**

[![CI](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/network/members)
[![Good first issues](https://img.shields.io/github/issues/hasan2733/panic-support-website/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)

### [▶ Try the live app — anotherpanicattack.web.app](https://anotherpanicattack.web.app/)

*Guest mode opens instantly — panic tools, games, helplines, hospitals, learning, chat, check-in and reminders without an account. Journal and episode history need sign-in so they stay private across devices.*

[![Panic Support logo](public/social-preview.png)](https://anotherpanicattack.web.app/)

**⭐ If this helps you or someone you love, please [star the repo](https://github.com/hasan2733/panic-support-website) — it helps people in panic find it.**

</div>

> **Safety note:** This app is a support tool, not medical advice, not a diagnosis, and not a replacement for professional treatment. If you are in crisis, please contact local emergency services or a trusted person. In Bangladesh: call **999** first in immediate danger (free, 24/7). To talk to someone, **Kaan Pete Roi 09612-119911** (daily 3pm–3am, not 24/7; your operator may charge its normal rate).

## Why this exists

Panic attacks are terrifying, and in that moment a complicated app is useless. Panic Support is built to be opened with shaking hands: one tap to a calm space, slow breathing guidance, grounding steps, and gentle tools that never punish, score, or rush you. It is free, works in English and Bangla, and is developed in the open so anyone can improve it.

## Features

- **🆘 I need calm now** — one-tap guided reset, plus a full Panic Mode with breathing pacer and 5-4-3-2-1 grounding
- **🧭 For me now (adaptive suggestions)** — in Calm space, tap how this moment feels (and optionally body feelings, strength, place, style) and transparent on-device rules rank the existing calm tools for you, each with a plain "Why:" line. No AI, no diagnosis or treatment; chest pain / trouble breathing pauses suggestions and puts **Call 999** first. "Helped / didn't help" taps are kept only as counts on this device to order future suggestions
- **🛡️ Safety-aware chat** — every chat turn is classified on-device (distress / panic / self-harm / immediate danger, plus physical symptoms). Crisis replies always lead with **999 first**, then Kaan Pete Roi with its real hours (daily 3pm–3am, not 24/7, normal call charge may apply); model text is guarded so invented numbers, diagnosis/medication advice and false reassurance are removed, raw streamed text is never shown unguarded, and if the cloud fails a deterministic on-device reply is given instead of only an error. Chat is not professional care — that line is always visible in the chat
- **📴 Offline-first Calm space** — the installed app has a "Calm space now" shortcut (`/?panic=1`) that opens breathing, grounding, games and helplines immediately, before sign-in resolves and with no connection; an offline notice inside Calm space says what still works, played audio is cached on-device for offline replay, and a slow connection falls back to the cached shell instead of a blank page
- **🎮 Calm games** — Sound Garden, One-Minute Reset, Worry Balloon, Calm Ripples, Breath Orb, Memory Match, Zen Grid (no scores, no fail states)
- **💬 AI reflection chat** — supportive chat with voice replies sentence by sentence; keyless free AI or your own OpenRouter key; slow-reply notice with retry; plus an on-device Offline CBT Guide (English/Bangla/Roman Bangla, works with no connection, not AI, stores nothing)
- **💊 Medicine & routine reminders** — medicine/exercise/breathing reminders with taken/skipped log; signed-in reminders sync privately to your account, guests keep them on this device only
- **✉️ Reach someone** — call, WhatsApp, SMS or auto-email a trusted person; with FormSubmit the first email to each person is an activation link they must tap once, so your message is only delivered after that (use call/WhatsApp if urgent)
- **🧰 My Toolbox** — pin the coping tools that work for you
- **📓 Notes & thought records** (sign-in) — CBT-style journaling and reflection
- **📈 Episode tracker** (sign-in) — log episodes and see patterns over time
- **📚 Learning library** — curated coping resources and research articles with source links
- **🗺️ Emergency map & contacts** — nearby hospitals and one-tap outreach to trusted people
- **🌙 Optional Faith Corner** — motivational reflections for anyone; Islamic passages/recitations are hidden by default and shown only if you turn them on
- **♿ Accessible by design** — guest mode without an account, large tap targets, reduced-motion support, text-size settings, Bangla + English

### Daily Check-in, Egogram & Reports

- **📝 Daily Check-in** — log sleep, how you spent your waking hours, mood, anxiety and any panic episodes
- **📊 Egogram** — reflect on five “inner voices” with a short question for each. The chart shows daily answers as dots and weekly averages as bars once you’ve answered on at least 5 of the last 7 days
- **📅 Reports** — review weekly, monthly or yearly patterns in your check-ins, notes and logs. Missing days don’t count as zero, and patterns alone can’t tell you what caused a change

Use **Print / Save as PDF** for the selected period. **Download CSV** includes all available dates and may contain personal notes.

## ⭐ Why star this repo?

A star costs nothing and genuinely helps: it makes the project discoverable for people searching for panic/anxiety tools, signals to new contributors that the project is alive, and helps the project grow toward covering its hosting costs. If this app helped you or someone you love, a star is the easiest way to say so.

## 🤝 Contribute

New contributors are very welcome — many features here were built by first-time contributors.

1. Pick a [**good first issue**](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and comment to claim it
2. Fork, branch, and make your change (free/open-source solutions only — no paid APIs)
3. Run `npm run lint`, `npm test`, and `npm run build`
4. Open a pull request — small, focused PRs merge fastest

Translations, accessibility fixes, calm-game ideas, and documentation help are all valuable.

## Architecture

Free-only by design: no paid APIs, no new runtime dependencies for the features below, and everything safety-critical works on-device and offline.

**What already existed** — Panic Mode (breathing, 5-4-3-2-1 grounding, calm games, coping/communication cards, My calm plan, one-tap 999 + Kaan Pete Roi), guest mode, the Offline CBT Guide, crisis-phrase detection with canonical 999-first blocks, PWA precache of the shell + Panic Mode, account-scoped local storage with export/wipe, and EN/BN throughout.

**What is new**

| Area | How it works | Key files |
|---|---|---|
| Adaptive suggestions | Pure deterministic rule engine: feeling/symptoms/intensity/place/style + non-breathing preference score eight existing techniques; breathing is excluded outright when unwanted or breath is short; red-flag symptoms suppress all suggestions behind a Call-999 alert; feedback counts nudge ranking within a fixed cap | `src/lib/adaptivePanic.ts`, `src/components/AdaptivePanic.tsx` |
| Safety-aware chat | One configurable policy: tier classification (reusing the existing detectors), per-tier actions (prepend canonical block, suppress raw stream, deterministic fallback, disclaimer), and a sentence-level output guard over model text — including live-streamed text, where only guard-passed complete sentences are shown | `src/lib/safetyPolicy.ts`, `src/lib/chatRequest.ts`, `src/lib/localCbtCoach.ts` |
| Offline-first | Service worker precaches shell + Panic Mode (played audio runtime-cached, bounded); cached CORS assets are re-wrapped so the offline shell actually renders; `/?panic=1` deep link + install shortcut; navigation timeout to cached shell; offline indicator in Calm space | `src/pwa/precache.ts`, `src/App.tsx`, `public/manifest.webmanifest` |
| Privacy gates | A guest rendering while an account exists (PIN-locked, verify-email, auth loading, deep link) never reads the owner's calm plan, card message, saved contacts or adaptive feedback — only public helplines and built-in defaults. A true guest keeps their own guest-scope data | `src/components/PanicMode.tsx`, `src/hooks/useCalmSetup.ts`, `src/components/EmergencyContacts.tsx` |

**Honest limitations**

- Adaptive ranking is hand-written heuristics, not clinical evidence; three techniques have inline steps only (no dedicated full tool yet).
- Safety classification is phrase-based: a novel phrasing can be missed (the system prompt still carries the 999/Kaan Pete Roi facts as a backstop), and the output guard works sentence by sentence.
- Offline audio covers clips already played on that device (bounded cache), not the whole library; the Firestore chunk is still precached with Panic Mode.
- **Pending, not in this release:** personal panic-pattern intelligence (episode visualisations with sample-size/uncertainty labelling) and coping-effectiveness tracking are tracked as issues and will land separately — current episode/report pattern cards are unchanged.

## Tech stack

React 19 · TypeScript · Vite · Tailwind CSS · Firebase Authentication + Firestore · Vitest

## Local setup

Requirements: Node.js 20.19+ or 22.12+, npm.

```bash
npm install
cp .env.example .env   # optional, only to override defaults; skip if .env exists
npm run dev
```

Then open the local URL shown in the terminal (typically http://localhost:5173).

```bash
npm run lint    # ESLint
npm test        # Vitest suite
npm run build   # production build
```

Firestore security rules have emulator-based tests (`npm run test:rules`, needs a Java runtime, demo project only).

## Privacy

- Guest mode needs no account; guest data (check-ins, reminders, contacts, settings) is saved only on this device, in a separate guest scope that signing in does not wipe
- Signed-in data is per-user under `users/{uid}/...`, locked down by `firestore.rules`
- When you sign in, your display name, email, sign-in provider and join date are saved to a member directory (`adminUsers/{uid}`) that only the owner admin can read — moderators cannot see it, and it holds no journal/check-in/activity data
- Synced data is encrypted in transit and at rest by Firebase and readable only by your account through the app, but it is **not end-to-end encrypted**: the project owner with Firebase console (or service-account) access could technically access it, and does not
- Emergency contacts are AES-GCM-encrypted on your device; if you sign in, your trusted contacts also sync to your private Firestore account data (the on-device cache stays encrypted) so phone and desktop match
- Your OpenRouter key stays on this device by default; only if you turn on "Sync key across devices" does it also sync to your private Firestore account data (`users/{uid}/settings/openrouter`)
- AI chat sends your messages to the provider you pick (free keyless AI or your own OpenRouter key); the Offline CBT Guide never leaves your device
- "Reach someone" auto-email passes through FormSubmit (or EmailJS if configured); hospital routing sends your location to OpenStreetMap/OSRM only when you open the map
- Firebase App Check (reCAPTCHA) is initialised in the client, but enforcement is not yet enabled in the Firebase console, so it does not currently block requests; no ads and no data is sold
- The Firebase web config in the client is public by design; real protection comes from Firestore rules
- No paid services required

## Admin & moderators

The unlisted `/admin` console is for the owner admin (owner GitHub account or
verified owner email) and moderators the admin appoints by email from the
console's Moderators tab. A moderator signs in with that exact verified email
and opens `/admin`; moderators can view the overview and manage site notes,
but they cannot see the user directory — only the admin can view it,
appoint/remove moderators, or remove a user directory entry. Moderators can create, edit and delete site notes;
neither admin nor moderators can read anyone's private journal, check-in,
episode or medicine data. If moderator access ever shows a rules reminder,
republish `firestore.rules` (Firebase Console or
`firebase deploy --only firestore:rules`).

## Deployment

Firebase Hosting is the production target:

```bash
npm run build
npx -y firebase-tools@15.39.0 deploy --only firestore:rules
npx -y firebase-tools@15.39.0 deploy --only hosting
```

### Automatic emergency email (optional)

There is no custom backend server (Firebase Auth/Firestore/Hosting only), so
an email app password or SMTP secret must never be stored in the app, an
admin form, or Firestore — anything shipped to the browser is public. To
enable automatic email to trusted contacts, the deployer sets the EmailJS
build environment variables from `.env.example`
(`VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID`,
`VITE_EMAILJS_PUBLIC_KEY`; the public key is publishable, not a secret) and
sets the EmailJS template's "To Email" field to `{{to_email}}`. Without
them, the FormSubmit fallback is used and each recipient activates once via
an email link. The UI only reports an email as sent when the provider
confirms it. Server-side email with a real secret would need Firebase
Functions + Secret Manager and a maintainer decision on the billing plan.

## License

[MIT](LICENSE) — free to use, fork, and improve. Bundled meditation audio provenance is tracked in [docs/AUDIO-LICENSING.md](docs/AUDIO-LICENSING.md). If you build something that helps people feel calmer, we'd love to hear about it.
