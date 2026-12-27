<div align="center">

# 🌿 Panic Support

**A calm, free, open-source space for panic and anxiety support — breathing, grounding, gentle games, journaling, and an AI reflection chat. No account needed to get help.**

[![CI](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/network/members)
[![Good first issues](https://img.shields.io/github/issues/hasan2733/panic-support-website/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)

### [▶ Try the live app — anotherpanicattack.web.app](https://anotherpanicattack.web.app/)

*Guest mode opens instantly: tap “I need help now” for calming tools without an account.*

[![Panic Support home screen](public/social-preview.png)](https://anotherpanicattack.web.app/)

**⭐ If this helps you or someone you love, please [star the repo](https://github.com/hasan2733/panic-support-website) — it helps people in panic find it.**

</div>

> **Safety note:** This app is a support tool, not medical advice, not a diagnosis, and not a replacement for professional treatment. If you are in crisis, please contact local emergency services or a trusted person.

## Why this exists

Panic attacks are terrifying, and in that moment a complicated app is useless. Panic Support is built to be opened with shaking hands: one tap to a calm space, slow breathing guidance, grounding steps, and gentle tools that never punish, score, or rush you. It is free, works in English and Bangla, and is developed in the open so anyone can improve it.

## Features

- **🆘 I need calm now** — one-tap guided reset, plus a full Panic Mode with breathing pacer and 5-4-3-2-1 grounding
- **🎮 Calm games** — Sound Garden, One-Minute Reset, Worry Balloon, Calm Ripples, Breath Orb, Memory Match, Zen Grid (no scores, no fail states)
- **💬 AI reflection chat** — supportive chat with voice replies sentence by sentence; keyless free AI or your own OpenRouter key; slow-reply notice with retry
- **🧰 My Toolbox** — pin the coping tools that work for you
- **📓 Notes & thought records** — CBT-style journaling and reflection
- **📈 Episode tracker** — log episodes and see patterns over time
- **📚 Learning library** — curated coping resources and research articles with source links
- **🗺️ Emergency map & contacts** — nearby hospitals and one-tap outreach to trusted people
- **🌙 Optional Faith Corner** — sourced passages and recitations, fully opt-in
- **♿ Accessible by design** — guest mode without an account, large tap targets, reduced-motion support, text-size settings, Bangla + English

### Daily Check-in, Egogram & Reports

- **📝 Daily Check-in** — log sleep, how you spent your waking hours, mood, anxiety and any panic episodes
- **📊 Egogram** — reflect on five “inner voices” with a short question for each. The chart shows daily answers as dots and weekly averages as bars once you’ve answered on at least 5 of the last 7 days
- **📅 Reports** — review weekly, monthly or yearly patterns in your check-ins, notes and logs. Missing days don’t count as zero, and patterns alone can’t tell you what caused a change

Use **Print / Save as PDF** for the selected period. **Download CSV** includes all available dates and may contain personal notes.

## ⭐ Why star this repo?

A star costs nothing and genuinely helps: it makes the project discoverable for people searching for panic/anxiety tools, signals to new contributors that the project is alive, and helps it qualify for sponsorship programs that keep hosting free. If this app helped you or someone you love, a star is the easiest way to say so.

## 🤝 Contribute

New contributors are very welcome — many features here were built by first-time contributors.

1. Pick a [**good first issue**](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and comment to claim it
2. Fork, branch, and make your change (free/open-source solutions only — no paid APIs)
3. Run `npm run lint`, `npm test`, and `npm run build`
4. Open a pull request — small, focused PRs merge fastest

Translations, accessibility fixes, calm-game ideas, and documentation help are all valuable.

## Tech stack

React 19 · TypeScript · Vite · Tailwind CSS · Firebase Authentication + Firestore · Vitest

## Local setup

Requirements: Node.js 20.19+ or 22.12+, npm.

```bash
npm install
cp .env.example .env   # optional; many defaults are already provided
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

- Guest calm tools save nothing and need no account
- Signed-in data is per-user under `users/{uid}/...`, locked down by `firestore.rules`
- Emergency contacts are stored only on your device
- The Firebase web config in the client is public by design; real protection comes from Firestore rules
- No ads, no tracking for sale, no paid services required

## Admin & moderators

The unlisted `/admin` console is for the owner admin (owner GitHub account or
verified owner email) and moderators the admin appoints by email from the
console's Moderators tab. A moderator signs in with that exact verified email
and opens `/admin`; moderators can view the overview and user directory and
manage site notes, but only the admin can appoint/remove moderators or remove
a user directory entry. Moderator access needs the current `firestore.rules`
published (Firebase Console or `firebase deploy --only firestore:rules`) —
until then the console shows a reminder banner and admin access keeps working.

## Deployment

Firebase Hosting is the production target:

```bash
npm run build
npx firebase-tools deploy --only firestore:rules
npx firebase-tools deploy --only hosting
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

[MIT](LICENSE) — free to use, fork, and improve. If you build something that helps people feel calmer, we'd love to hear about it.
