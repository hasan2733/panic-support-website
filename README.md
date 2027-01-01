<div align="center">

[বাংলা সারাংশ / Bangla summary](README.bn.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme-banner-dark.svg">
  <img alt="Panic Support — My Recovery Space. A calm space for the panic moment: breathing, grounding, community and a gentle companion. Free, guest-first, offline PWA, in English, Bangla and Roman Bangla." src="docs/readme-banner-light.svg" width="100%">
</picture>

**A calm, free, open-source space for panic and anxiety support — breathing, grounding, gentle games, journaling, community, and a voice companion. No account needed to get help.**

[![CI](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hasan2733/panic-support-website/actions/workflows/ci.yml)
[![Visual regression](https://github.com/hasan2733/panic-support-website/actions/workflows/visual-regression.yml/badge.svg?branch=main)](https://github.com/hasan2733/panic-support-website/actions/workflows/visual-regression.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-2f7d4f.svg)](LICENSE)
[![Live app](https://img.shields.io/badge/live-anotherpanicattack.web.app-14532d?logo=firebase&logoColor=white)](https://anotherpanicattack.web.app/)
[![PWA](https://img.shields.io/badge/PWA-installable%20%26%20offline-5a67d8)](https://anotherpanicattack.web.app/)
[![Languages](https://img.shields.io/badge/languages-EN%20%C2%B7%20%E0%A6%AC%E0%A6%BE%E0%A6%82%E0%A6%B2%E0%A6%BE%20%C2%B7%20Roman%20Bangla-2f7d4f)](#languages)
[![GitHub stars](https://img.shields.io/github/stars/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/hasan2733/panic-support-website?style=social)](https://github.com/hasan2733/panic-support-website/network/members)
[![Good first issues](https://img.shields.io/github/issues/hasan2733/panic-support-website/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
[![Last commit](https://img.shields.io/github/last-commit/hasan2733/panic-support-website?color=2f7d4f)](https://github.com/hasan2733/panic-support-website/commits/main)

### [▶ Open the live app — anotherpanicattack.web.app](https://anotherpanicattack.web.app/)

*Guest mode opens instantly — panic tools, games, helplines, hospitals, learning, chat, community reading, check-in and reminders without an account. Journal, episode history and sync need sign-in so they stay private across devices.*

**⭐ If this helps you or someone you love, please [star the repo](https://github.com/hasan2733/panic-support-website) — it helps people in panic find it.**

*What's new: see [Releases](https://github.com/hasan2733/panic-support-website/releases). The Joya/Joy companion is in beta — voice and 3D are still being improved, so a speaking demo GIF will be added only after that fix is verified on a real phone; the screenshots below are real guest-mode screens, not mockups.*

[Features](#features) · [Screenshots](#screenshots) · [Companion](#meet-joya-and-joy-the-companion) · [Community](#community) · [Safety](#safety-first-always) · [Architecture](#architecture) · [Run locally](#run-locally) · [Contribute](#contribute)

</div>

## Contents

- [Why this exists](#why-this-exists)
- [Screenshots](#screenshots)
- [Features](#features)
- [Meet Joya and Joy, the companion](#meet-joya-and-joy-the-companion)
- [Community](#community)
- [Languages](#languages)
- [Safety first, always](#safety-first-always)
- [Privacy](#privacy)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Run locally](#run-locally)
- [Sign-in troubleshooting](#sign-in-troubleshooting)
- [Admin & moderators](#admin-moderators)
- [Deployment](#deployment)
- [Contribute](#contribute)
- [License](#license)

> [!WARNING]
> **Safety note:** This app is a support tool, not medical advice, not a diagnosis, and not a replacement for professional treatment. If you are in crisis, contact local emergency services or a trusted person. In Bangladesh: call **999** first in immediate danger (free, 24 hours). To talk to someone, **Kaan Pete Roi 09612-119911** (daily 3pm–3am, not 24/7; your operator may charge its normal rate).

---

## Why this exists

Panic attacks are terrifying, and in that moment a complicated app is useless. Panic Support is built to be opened with shaking hands:

- **One tap** to a calm space — no sign-up wall, no paywall, no scores, no streaks that punish you.
- **Slow breathing, grounding and gentle tools** that never rush you.
- **English, Bangla (আপনি register) and Roman Bangla**, because comfort should speak your language.
- **Free and open source**, developed in the open so anyone can improve it.

## Screenshots

Real screens from the [live app](https://anotherpanicattack.web.app/) in guest mode, captured 28 December 2026 with no personal data (see [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md)):

<table>
  <tr>
    <td width="50%"><img alt="Panic Support guest dashboard showing the I need calm now button, mood check-in, and Today cards" src="docs/screenshots/dashboard.jpg"></td>
    <td width="50%"><img alt="Panic Mode calm space showing 999 emergency and Kaan Pete Roi helpline entries with calm tool options" src="docs/screenshots/panic-mode.jpg"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Dashboard</b> — guest home with one-tap calm help, mood check-in and today's cards.</sub></td>
    <td align="center"><sub><b>Panic Mode</b> — 999 first, helplines, and calm tools for the panic moment.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img alt="Practice Studio guided meditations with a calm breathing transcript open beside the audio controls" src="docs/screenshots/practice-studio.jpg"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub><b>Practice Studio</b> — guided meditation audio with a synced transcript.</sub></td>
  </tr>
</table>

## Features

### 🆘 In the panic moment

| Feature | What it does |
|---|---|
| **I need calm now** | One-tap guided reset, plus a full Panic Mode with breathing pacer and 5-4-3-2-1 grounding. |
| **For me now (adaptive suggestions)** | Tap how this moment feels; transparent on-device rules rank existing calm tools, each with a plain "Why:" line. No AI, no diagnosis. Chest pain / trouble breathing pauses suggestions and puts **Call 999** first. |
| **Offline-first Calm space** | The installed app has a "Calm space now" shortcut (`/?panic=1`) that opens breathing, grounding, games and helplines immediately — before sign-in resolves and with no connection. |
| **Calm games** | Sound Garden, One-Minute Reset, Worry Balloon, Calm Ripples, Breath Orb, Memory Match, Zen Grid — no scores, no fail states. |
| **Reach someone** | Call, WhatsApp, SMS or auto-email a trusted person (see [Deployment](#deployment) for the free email paths). |
| **Emergency map & contacts** | Nearby hospitals and one-tap outreach; verified helplines with honest hours badges — closed lines stay visible and callable, **999 is always first and never closed**. |

### 🌱 Every day

- **📝 Daily Check-in** — sleep, waking hours, mood, anxiety and panic episodes, with an ambient breathing dashboard.
- **📓 Notes & thought records** (sign-in) — CBT-style journaling and reflection.
- **📈 Episode tracker** (sign-in) — log episodes and see patterns over time, with sample sizes and uncertainty shown, never medical conclusions.
- **📊 Egogram & Reports** — weekly/monthly/yearly patterns, Print / Save as PDF and Download CSV for the selected period. Missing days never count as zero. Exports warn first when they contain private notes.
- **💊 Medicine & routine reminders** — taken/skipped log, quiet hours, discreet notifications; guests keep reminders on-device, signed-in reminders sync privately.
- **🧰 My Toolbox** — pin the coping tools that work for you.
- **📚 Learning library** — curated coping resources with source links, chapter audio in English and Bangla, and **opt-in offline download packs** (real size shown before download, progress + cancel, one-tap removal) so chapters play in airplane mode.
- **🌙 Optional Faith Corner** — motivational reflections with a neutral chooser: Islam, Hinduism, Christianity, or secular/agnostic. Nothing is pre-selected, never inferred from your name, language or location, and faith content is never sent to an AI model.
- **♿ Accessible by design** — large tap targets, reduced-motion support, text-size settings, screen-reader journeys, one-hand mode, low-stimulation appearance, and opt-in offline voice navigation (on-device only; no cloud fallback).

### 💬 Chat

- **Safety-aware AI reflection chat** — every turn is classified on-device (distress / panic / self-harm / immediate danger, plus physical symptoms). Crisis replies always lead with **999 first**, then Kaan Pete Roi with its real hours. Model text is guarded sentence by sentence so invented numbers, diagnosis/medication advice and false reassurance are removed; raw streamed text is never shown unguarded; if the cloud fails, a deterministic on-device reply is given instead of only an error.
- **Offline CBT Guide** — English/Bangla/Roman Bangla, works with no connection, not AI, stores nothing.
- **Your choice of model** — keyless free AI or your own OpenRouter key, which stays on your device unless you explicitly turn on sync.

## Meet Joya and Joy, the companion

<table>
  <tr>
    <td align="center" width="50%"><img alt="Illustrated portrait of Joya, an original AI companion character — not a real person" src="public/companion/joya-neutral.webp" width="220"><br><sub><b>Joya</b> — original illustrated companion</sub></td>
    <td align="center" width="50%"><img alt="Illustrated portrait of Joy, an original AI companion character — not a real person" src="public/companion/joy-neutral.webp" width="220"><br><sub><b>Joy</b> — original illustrated companion</sub></td>
  </tr>
</table>

Joya and Joy are **original Bengali companion characters** (illustrated portraits, not real people and not anyone's likeness) who can sit with you by voice and text:

- **Voice-first conversation** in English and Bangla, with phrase-level subtitles highlighted in sync with speech, mouth movement and expression driven by one shared speech clock.
- **2D stage by default, stylised 3D opt-in** (default off). The 3D models are game-style characters — honestly, not photoreal — and real-phone voice/mic/3D checks are still the acceptance bar.
- **Grounded replies** — retrieval over a curated public corpus only; your journal is never sent to a model.
- **Fixed crisis scripts bypass the AI entirely** — crisis and medical lines are pre-written, lead with 999, are never sent online and never replayed. Exactly one 999 button and one Kaan Pete Roi pill stay visible.
- **Honest limits:** the companion is a supportive presence, not a therapist; it never diagnoses or treats. Joy's dynamic Bangla voice currently shares the free female voice with Joya — a distinct male Bangla voice is a pending decision, not a shipped claim.

## Community

A pseudonymous, moderated space to not feel alone — built for safety first:

- **Posts, comments, upvote/downvote** with flair, search, threading and content warnings.
- **Pre-moderation:** member posts and comments wait for approval; guests can read approved posts.
- **Crisis posts get no votes** and are held for moderator care; authors never see a negative score; no self-voting.
- **Verified-doctor answers can be pinned** — but no diagnosis, no doses, no personal numbers, no paid-patient solicitation.
- **Admin & moderator tools:** severity-first queues, report triage, auto-hide after reports from 3 distinct people, mute/timeout/ban with appeals, audit log, and crisis reply templates in English and Bangla.
- **No DMs at launch.** Pseudonymous handles protect your identity.

```mermaid
flowchart LR
    A[Member writes<br/>post / comment] --> B{Pre-moderation<br/>queue}
    B -->|Approved| C[Visible to everyone<br/>guests can read]
    B -->|Crisis content| D[Crisis hold<br/>no votes, mod care]
    B -->|Rejected| E[Author notified<br/>appeal possible]
    C --> F[Reports from<br/>3 distinct people]
    F --> G[Auto-hide +<br/>mod review]
```

Plain-text summary: A member's post or comment enters pre-moderation before it can be seen by
others. Approved content is visible to guests, while crisis content is held for moderator care and
rejected content notifies its author. Three reports can hide approved content for moderator review.

## Languages

| Language | Coverage |
|---|---|
| **English** | Default, full app. |
| **বাংলা** | Full app in the respectful আপনি register, including Bangla chapter audio and voice replies. |
| **Roman Bangla** | Third UI language for core screens, with curated spellings and transliteration fallback; read-aloud still uses a Bangla voice for Bangla sentences. |

## Safety first, always

```mermaid
flowchart TD
    A[You type or speak] --> B{On-device safety<br/>classification}
    B -->|Crisis / medical red flag| C[Fixed script — bypasses AI<br/><b>999 first</b>, then Kaan Pete Roi<br/>09612-119911, daily 3pm–3am]
    B -->|Distress / panic| D[Calm tools + guarded<br/>supportive reply]
    B -->|Everyday chat| E[AI reply, sentence-level<br/>output guard]
    E --> F{Guard passes?}
    F -->|No| G[Unsafe sentences removed<br/>or deterministic fallback]
    F -->|Yes| H[Shown with subtitles<br/>and voice]
    C --> I[Never sent online<br/>never replayed]
```

Plain-text summary: Text and speech are classified on the device first. Crisis or medical red flags
use a fixed script with **999 first**, followed by Kaan Pete Roi at 09612-119911, daily 3pm–3am,
with normal call charges possibly applying. Distress and everyday messages use guarded support, and
unsafe sentences are removed or replaced before anything is shown.

- **999 is free and 24 hours.** Kaan Pete Roi is daily 3pm–3am; a normal call charge may apply.
- **No diagnosis or treatment claims** anywhere in code, copy, docs or tests.
- **Emergency guidance is never personalised away** — adaptive suggestions, personalisation and chat all yield to red-flag symptoms.
- **Helpline data is verified and dated**, with approved directory overrides shown with provenance; 999 can never be overridden.

## Privacy

```mermaid
flowchart LR
    subgraph Device["📱 On your device"]
        G[Guest data<br/>device-only, separate scope]
        E[AES-GCM encrypted<br/>contacts & ratings cache]
        O[Offline CBT Guide<br/>stores nothing]
    end
    subgraph Account["🔐 Your account (sign-in only)"]
        F[Firestore users/uid/…<br/>locked by security rules]
        S[Journal · episodes · sync<br/>export]
    end
    G -.->|only with your consent| F
    E --> F
```

Plain-text summary: Guest data, encrypted local caches, and the offline guide stay on the device
until you consent to an account sync. Signed-in records live under the user's Firestore path and are
protected by security rules. The app does not claim end-to-end encryption for synced data.

- **Guest mode needs no account**; guest data lives only on this device in a separate scope that signing in does not wipe.
- **Signed-in data is per-user** under `users/{uid}/...`, locked down by `firestore.rules`, with offline persistence and a sign-out cache wipe.
- **Honest encryption note:** synced data is encrypted in transit and at rest by Firebase and readable only by your account through the app, but it is **not end-to-end encrypted** today. An opt-in E2EE pilot (encrypted daily check-ins) and a full design exist — see [docs/E2EE_SYNC_DESIGN.md](docs/E2EE_SYNC_DESIGN.md).
- **Privacy Center & consent ledger** gate AI chat, geolocation, reminders, sync and share packets — each consent is explicit, withdrawable, and never nagged.
- **Exports are yours:** selected period only, chat is counts only, contacts are count only, API keys and passwords are never included. Delete-all removes your data from device and account; already-downloaded files are yours to delete.
- **No ads, no data sold, no paid services required.** Firebase App Check is initialised but enforcement is not yet enabled — stated plainly rather than implied.
- Full detail: [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) · [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) · [SECURITY.md](SECURITY.md)

## Architecture

Free-only by design: no paid APIs, safety-critical paths on-device and offline, Firebase Spark tier (no Cloud Functions).

```mermaid
flowchart TB
    subgraph Client["PWA — React 19 · TypeScript · Vite · Tailwind"]
        UI[Dashboard · Panic Mode · Practice<br/>Learn · Chat · Community]
        COMP[Companion stage<br/>2D / opt-in 3D · voice · subtitles]
        SW[Service worker<br/>precache shell + Panic Mode<br/>offline packs · runtime audio cache]
        LOCAL[(On-device stores<br/>encrypted where sensitive)]
    end
    subgraph Firebase["Firebase — free Spark tier"]
        AUTH[Authentication]
        FS[(Firestore + security rules<br/>per-user data · community · moderation)]
        HOST[Hosting]
    end
    AI[Free keyless AI /<br/>your OpenRouter key]
    MAP[OpenStreetMap / OSRM<br/>only when you open the map]
    UI --> LOCAL
    UI --> AUTH
    UI --> FS
    COMP --> AI
    UI --> AI
    UI --> MAP
    SW --- UI
    HOST --- Client
```

Plain-text summary: The React PWA connects the interface, local stores, service worker, Firebase
authentication, Firestore, hosting, optional AI, and map services. Safety-critical tools and offline
packs run on the device, while Firebase remains within the free Spark-tier design.

| Area | How it works |
|---|---|
| Adaptive suggestions | Deterministic rule engine scores eight existing techniques; breathing excluded when unwanted; red flags suppress all suggestions behind Call 999. |
| Safety-aware chat | Tier classification + per-tier policy + sentence-level output guard, including streamed text; deterministic fallback when the cloud fails. |
| Companion | One speech clock drives audio, subtitle highlight, mouth and expression; curated-corpus retrieval; fixed crisis scripts bypass the model. |
| Community | Firestore rules enforce pre-moderation, crisis hold/no-vote, rate limits, atomic counters and moderator-only actions — client screening never auto-approves. |
| Offline | Precached shell + Panic Mode, bounded runtime audio cache, opt-in Learn packs in dedicated Cache Storage with version invalidation. |
| Privacy gates | A PIN-locked or guest rendering of a signed-in account never reads the owner's private data — only public helplines and defaults. |

**Honest limitations**

- Adaptive ranking is hand-written heuristics, not clinical evidence.
- Safety classification is phrase-based; a novel phrasing can be missed (the system prompt carries the 999/Kaan facts as a backstop).
- Offline audio covers played clips and downloaded packs, not the whole library by default.
- Pattern views describe your own self-reported records — not medical conclusions.
- Companion 3D is stylised, opt-in and default-off; voice quality on real phones is still being proven.

Deeper reading: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/README.md](docs/README.md) (full docs index)

## Tech stack

<div align="center">

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6%2F7-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore%20%2B%20Hosting-ffca28?logo=firebase&logoColor=black)
![Vitest](https://img.shields.io/badge/Vitest-tests-6e9f18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-visual%20%2B%20a11y-2ead33?logo=playwright&logoColor=white)

</div>

## Run locally

Requirements: Node.js 20.19+ or 22.12+, npm.

```bash
git clone https://github.com/hasan2733/panic-support-website.git
cd panic-support-website
npm install
cp .env.example .env   # optional, only to override defaults; skip if .env exists
npm run dev
```

Then open the local URL shown in the terminal (typically http://localhost:5173). Guest mode works immediately — no Firebase project needed to explore.

### GitHub Codespaces and Dev Containers

The repository includes a free dev-container configuration. Open the repository in GitHub
Codespaces or VS Code Dev Containers and it will install dependencies, start Vite on port 5173,
and forward the browser automatically. Guest mode works without Firebase credentials or a paid
service.

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server |
| `npm run lint` | ESLint |
| `npm test` | Vitest suite |
| `npm run build` | Typecheck + production build |
| `npm run test:visual` | Playwright visual regression |
| `npm run test:a11y` | Playwright accessibility checks |
| `npm run test:rules` | Firestore rules tests (emulator, needs Java, demo project only) |
| `npm run check:i18n` | English/Bangla string parity |
| `npm run check:docs` | Documentation link/structure check |
| `npm run check:bundle` | Bundle-size budgets |

## Sign-in troubleshooting

You never need an account to get help — guest mode opens instantly in the [live app](https://anotherpanicattack.web.app/). Sign-in only adds private sync across devices. **Never troubleshoot sign-in during a crisis.**

- **Popup blocked:** GitHub sign-in opens a popup; allow popups for this site only. Google sign-in redirects to Google's account chooser instead.
- **Wrong account:** your data belongs to the account you signed in with — sign out and pick the intended account. Guest data on this device is separate and is not wiped.
- **Stuck or failed:** close any half-open popup, wait a few seconds, retry once. In private/incognito windows, allow cookies/site data for this site.
- **Keep your account safe:** only type your Google/GitHub password or code on Google's or GitHub's own page. Maintainers will never ask for credentials or private data.

## Admin & moderators

The unlisted `/admin` console serves the owner admin and appointed moderators: community queues, doctor badges, mute/timeout/ban, appeals, stats and audit log. Moderators cannot see the user directory, and **neither admin nor moderators can read anyone's private journal, check-in, episode or medicine data**.

## Deployment

Firebase Hosting is the production target:

```bash
npm run build
npx -y firebase-tools@15.39.0 deploy --only firestore:rules
npx -y firebase-tools@15.39.0 deploy --only hosting
```

### Automatic emergency email (optional)

Auto-email never puts an email secret in the browser. Three paths, in order: (1) a free Cloudflare Worker + Brevo path for signed-in users (`worker/emergency-email/`) when the deployer configures it — the Brevo key lives only as a Worker secret; (2) EmailJS when its `VITE_EMAILJS_*` variables are set; (3) FormSubmit fallback, where each recipient activates once via an email link. The UI only reports an email as sent when the provider confirms it.

## ⭐ Why star this repo?

A star costs nothing and genuinely helps: it makes the project discoverable for people searching for panic/anxiety tools, signals to new contributors that the project is alive, and helps the project grow toward covering its hosting costs. If this app helped you or someone you love, a star is the easiest way to say so.

## 🤝 Contribute

New contributors are very welcome — many features here were built by first-time contributors.

1. Pick a [**good first issue**](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and comment to claim it (one per newcomer, please).
2. Fork, branch, and make your change — free/open-source solutions only, no paid APIs.
3. Keep English/Bangla parity, keep 999 visible, and make no diagnosis or treatment claims.
4. Run `npm run lint`, `npm test`, and `npm run build`.
5. Open a pull request — small, focused PRs merge fastest.

Translations, accessibility fixes, calm-game ideas, Bangla native review and documentation help are all valuable. See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) for the code — free to use, fork, and improve. Companion portraits, companion voice audio and the companion corpus are **not** MIT; see [ASSETS-LICENCE.md](ASSETS-LICENCE.md). Bundled meditation audio provenance is tracked in [docs/AUDIO-LICENSING.md](docs/AUDIO-LICENSING.md), including its honest clearance status.

<div align="center">

**🌿 You are not alone in this. One breath at a time.**

[Open the live app](https://anotherpanicattack.web.app/) · [Star the repo](https://github.com/hasan2733/panic-support-website) · [Good first issues](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)

</div>
