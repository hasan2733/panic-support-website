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

## Screenshots

Real screens from the [live app](https://anotherpanicattack.web.app/) in guest mode, captured 28 December 2026 with no personal data:

![Panic Support guest dashboard showing the I need calm now button, mood check-in, and Today cards](docs/screenshots/dashboard.jpg)

*Dashboard — guest home with one-tap calm help, mood check-in, and today's cards.*

![Panic Mode calm space showing 999 emergency and Kaan Pete Roi helpline entries with calm tool options](docs/screenshots/panic-mode.jpg)

*Panic Mode — 999 first, helplines, and calm tools for the panic moment.*

![Practice Studio guided meditations with a calm breathing transcript open beside the audio controls](docs/screenshots/practice-studio.jpg)

*Practice Studio — guided meditation audio with a synced transcript.*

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
- **✉️ Reach someone** — call, WhatsApp, SMS or auto-email a trusted person; signed-in auto-email can use a free Brevo-backed Worker when the deployer configures it, otherwise FormSubmit is used and the first email to each person is an activation link they must tap once (use call/WhatsApp if urgent)
- **🧰 My Toolbox** — pin the coping tools that work for you
- **📓 Notes & thought records** (sign-in) — CBT-style journaling and reflection
- **📈 Episode tracker** (sign-in) — log episodes and see patterns over time
- **📚 Learning library** — curated coping resources and research articles with source links
- **🗺️ Emergency map & contacts** — nearby hospitals and one-tap outreach to trusted people
- **🌙 Optional Faith Corner** — motivational reflections for anyone, with a neutral chooser: Islam, Hinduism, Christianity, or secular/agnostic. Nothing is pre-selected, you can change or clear your choice in Settings, and it is never inferred from your name, language, or location
- **♿ Accessible by design** — guest mode without an account, large tap targets, reduced-motion support, text-size settings, Bangla + English

### Daily Check-in, Egogram & Reports

- **📝 Daily Check-in** — log sleep, how you spent your waking hours, mood, anxiety and any panic episodes
- **📊 Egogram** — reflect on five “inner voices” with a short question for each. The chart shows daily answers as dots and weekly averages as bars once you’ve answered on at least 5 of the last 7 days
- **📅 Reports** — review weekly, monthly or yearly patterns in your check-ins, notes and logs. Missing days don’t count as zero, and patterns alone can’t tell you what caused a change

Use **Print / Save as PDF** or **Download CSV** for the selected period — both exports cover the same weekly, monthly or yearly window shown on screen, and both may contain personal notes, so treat the downloaded file as private.

#### What the report includes (privacy)

- **Selected period only:** every section of the PDF and the CSV is restricted to the period you selected (the CSV starts with a `# period,start,end` line). Data outside that window is excluded. One honest exception: an exposure-ladder step created before the period still appears if you practised it inside the period (only the in-period attempts are listed), and the PDF may show its all-time attempt count next to the in-period count.
- **Sources:** your daily check-ins (sleep, mood, anxiety, time use, egogram answers, follow-up answers, check-in note and any panic details you logged there), CBT thought records and quick notes, faith/gratitude and reflection notes, episode-tracker entries, sleep and mood logs, Drama Triangle practice, practice sessions, and exposure-ladder steps/attempts. Note text you wrote is included word for word — the PDF lists the latest 200 notes in the period (counts and repeated-word themes still use all of them), while the CSV contains every note in the period.
- **Chat is counts only:** the report reads only each message's role and date, so it can show how many user/assistant messages there were per day. Chat content is never read into the report, PDF or CSV.
- **Contacts are count only:** only how many emergency contacts you have is read into the report data. Contact names, phone numbers and email addresses never enter the report, PDF or CSV.
- **Exclusions and honest counting:** missing answers stay missing (never counted as zero), unfilled defaults (an untouched 7-hour sleep value or an all-zero time split) are not counted as real data, episodes you marked "unsure" or "not panic" are not counted as panic, and duplicate records of the same episode are counted once. API keys, passwords and app settings are never included.
- **Local vs cloud:** the report is generated on your device in the browser — printing to PDF and downloading the CSV do not upload the report anywhere. As a guest, the source data lives only on this device. Signed in, the source records sync to your private Firestore account data (`users/{uid}/...`) and check-ins also keep an encrypted on-device copy; the report reads that same account-scoped data.
- **Deleting:** deleting a record, or using **Delete all my data** in Settings (guest: **Delete guest data on this device**), removes it from the app's data — on this device and, when signed in, from your account cloud data — so future reports no longer include it. Already-downloaded PDF/CSV files, printouts and copies you shared are separate copies the app cannot recall or delete; delete those yourself wherever you saved or sent them.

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
- Pattern intelligence and coping-effectiveness views use only the user's own self-reported records, show sample sizes/uncertainty, and describe patterns — they are not medical conclusions or clinical effectiveness evidence.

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
- Coping-effectiveness ratings (before/after distress + helpful answers): as a **guest** they are encrypted on this device only and never leave it or get adopted into an account automatically (move them yourself with export/import in Settings). **Signed in**, they also sync to your private Firestore account data (`users/{uid}/copingFeedback`) so they follow you across devices; deletes tombstone so a delete on one device is not resurrected by another. The on-device cache stays encrypted either way, and PIN-locked/guest renderings of a signed-in account never read the account's ratings
- Emergency contacts are AES-GCM-encrypted on your device; if you sign in, your trusted contacts also sync to your private Firestore account data (the on-device cache stays encrypted) so phone and desktop match
- Your OpenRouter key stays on this device by default; only if you turn on "Sync key across devices" does it also sync to your private Firestore account data (`users/{uid}/settings/openrouter`)
- AI chat sends your messages to the provider you pick (free keyless AI or your own OpenRouter key); the Offline CBT Guide never leaves your device
- "Reach someone" auto-email passes through Cloudflare + Brevo (which process recipient address and message) when the free Worker is configured for signed-in users, otherwise FormSubmit (or EmailJS if configured); hospital routing sends your location to OpenStreetMap/OSRM only when you open the map
- Firebase App Check (reCAPTCHA) is initialised in the client, but enforcement is not yet enabled in the Firebase console, so it does not currently block requests; no ads and no data is sold
- The Firebase web config in the client is public by design; real protection comes from Firestore rules
- No paid services required

## Sign-in troubleshooting

You never need an account to get help — guest mode opens instantly in the
[live app](https://anotherpanicattack.web.app/). Sign-in only adds private
sync across devices (journal, episode history and similar personal data).
If sign-in is not working, use guest mode first and sort sign-in out later;
never troubleshoot sign-in during a crisis.

**The popup was blocked.** GitHub sign-in opens a popup window, and some
browsers block it. Allow popups **for this site only** in your browser's
site settings (you do not need to turn your popup blocker off everywhere),
then try again. If the sign-in screen offers a redirect option instead,
that works too. Google sign-in does not use a popup: it sends you to
Google's own account-chooser page and back.

**You signed in with the wrong account.** Your synced data belongs to the
account you signed in with, so under a different account your journal and
history can look "missing" — they are still under the first account. Sign
out in the app, sign in again, and pick the intended account on the
Google/GitHub chooser page. Guest data on this device is kept in a
separate guest scope and is not wiped by signing in or out.

**Sign-in seems stuck or failed.** Close or cancel any half-open sign-in
popup, wait a few seconds, check your connection, then retry once from the
[live app](https://anotherpanicattack.web.app/) — tapping sign-in
repeatedly can cancel the attempt already in progress. If your browser
restricts cookies or site storage (for example in a private/incognito
window), allow cookies/site data for this site, or try a normal window.
Trying a different browser is a last step, not the first.

**Keep your account safe.** Only ever type your Google/GitHub password or
verification code on Google's or GitHub's own sign-in page — never in this
app, and never share a password, one-time code or recovery code with
anyone. Maintainers will never ask for credentials or private data, in an
issue or anywhere else; if you report a sign-in problem, describe the
error message only and leave out your email address and any screenshots
that show account details.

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

Auto-email never puts an email secret in the browser. Three paths, in
order: (1) a free Cloudflare Worker + Brevo path for signed-in users
(`worker/emergency-email/`, no per-recipient activation) when the
deployer sets the public `VITE_EMERGENCY_EMAIL_ENDPOINT` build variable
and adds the exact Worker host to the `firebase.json` CSP — the Brevo
API key lives only as a Worker secret; setup steps are in
`worker/emergency-email/README.md` and it is not deployed until the
maintainer completes them. (2) EmailJS when its `VITE_EMAILJS_*`
variables from `.env.example` are set (public key is publishable; the
template's "To Email" must be `{{to_email}}`). (3) FormSubmit fallback,
where each recipient activates once via an email link. The UI only
reports an email as sent when the provider confirms it.

## License

[MIT](LICENSE) for the code — free to use, fork, and improve. Companion portraits, companion voice audio and the companion corpus are **not** MIT; see [ASSETS-LICENCE.md](ASSETS-LICENCE.md). Bundled meditation audio provenance is tracked in [docs/AUDIO-LICENSING.md](docs/AUDIO-LICENSING.md). If you build something that helps people feel calmer, we'd love to hear about it.
