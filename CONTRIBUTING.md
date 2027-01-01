# Contributing to Panic Support Website

Thank you for your interest in contributing to this project! Every thoughtful improvement helps make this panic support companion clearer, calmer, and more reliable.

We expect everyone who participates to follow our [Code of Conduct](CODE_OF_CONDUCT.md). Please take a moment to read it.

Looking for the architecture, test, security, or operations guides? See the [documentation index](docs/README.md), which groups every `docs/` guide and marks dated audits as snapshots.

## Start Here: Claim an Issue

New here? You are welcome — many parts of this app were built by first-time
contributors, and small, careful changes are genuinely useful.

1. Pick an open issue that is not already claimed:
   - First contribution here? Start with a
     [`good first issue`](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
     (one per newcomer — see below).
   - Already have a merged PR here, or want something bigger? Pick a
     [`help wanted`](https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22)
     issue instead.
2. Comment on the issue before you start, so two people do not build the same
   thing. A short comment is enough, for example:
   > Hi, I would like to work on this. I plan to start with <your approach>.
3. If someone has already claimed it recently, please pick another issue. If
   you claimed an issue and get stuck or run out of time, just comment and
   release it — no apology needed, and someone else can pick it up.
4. Fork, branch from `main`, make the smallest change that solves the issue,
   run the checks below, and open a pull request that references the issue
   (for example, `Closes #123`).

Questions on the issue are welcome before you write code. Asking early is
better than guessing, especially for anything touching crisis wording,
helplines, privacy, or Bangla copy.

## Local Development

1. Fork this repository and clone your fork locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure your Firebase environment variables if you are testing authentication and Firestore persistence locally.
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Before opening a pull request, verify that lint, the tests, and the
   production build pass (plus the conditional checks when they apply):
   ```bash
   npm run lint
   npm test
   npm run build
   npm run check:i18n   # only if user-facing strings changed
   npm run check:bundle # only if code or assets grew
   ```

   Automated checks run on every pull request and push to `main` — the
   `Typecheck and build` CI workflow installs dependencies, checks types
   with `tsc -b`, runs the Vitest suite with `npm test`, then builds with
   Vite. The maintainer requires CI to pass before merging, even though
   branch protection does not enforce it yet. If your pull request
   predates CI and has no run, push an update to trigger the check.

## Firestore Rules Tests

Changes to `firestore.rules` must be checked with the emulator-based rules
suite in `tests/firestore-rules.ts`. These tests are separate from
`npm test`: the default Vitest suite never starts an emulator, so a green
`npm test` alone does not verify a rules change.

### Prerequisites

- **Node.js 22** (the version CI uses) with npm. Check with `node --version`.
- **A Java runtime, JDK 21 or newer**, on your `PATH`. The Firestore
  emulator is a Java program; without Java it cannot start. Check with
  `java -version`. JDK 25 is recommended: the pinned Firebase CLI
  (15.39.0) already warns that Java versions below 25 are deprecated for
  emulators, and a future CLI major will require 25.
- **Network access for the first run.** The test command downloads the
  pinned `firebase-tools@15.39.0` package via `npx` and the Firestore
  emulator jar on first use; later runs reuse the local cache.
- No Firebase account, login, API key, or `.env` file is needed. The suite
  runs against the local emulator with the demo project
  `demo-panic-support` only — a `demo-` project ID can never reach
  production, so no real data or credentials are involved.

### Run the tests

From the repository root:

```bash
npm ci
npm run test:rules
```

`npm run test:rules` is the exact command CI runs. It expands to:

```bash
npx -y firebase-tools@15.39.0 emulators:exec --only firestore --project demo-panic-support "vitest run --config vitest.rules.config.ts"
```

That starts the Firestore emulator on `127.0.0.1:8080` (configured in
`firebase.json`, emulator UI disabled), runs `tests/firestore-rules.ts`
under `vitest.rules.config.ts` against the current `firestore.rules`, and
shuts the emulator down when the tests finish. You do not need to start or
stop the emulator yourself, and you should not point the suite at a real
Firebase project.

### Common failures and fixes

- **`java: command not found`, or "firebase-tools no longer supports Java
  version before 21"** — install JDK 21 or newer (25 recommended) and make
  sure `java -version` in the same terminal reports that version. On
  Debian/Ubuntu, CI installs `default-jre-headless` when Java is missing;
  locally, install a JDK 21/25 package if your distribution's default Java
  is older, and select it with `update-alternatives --config java` or
  `JAVA_HOME` if several versions are installed.
- **Deprecation warning about Java below 25** — harmless with the pinned
  CLI 15.39.0; the tests still run. Upgrade to JDK 25 to silence it and to
  be ready for the next Firebase CLI major.
- **`Port 8080 is not open` / `EADDRINUSE` / emulator fails to start
  because the port is taken** — something else (often an emulator left
  running from a previous session) is using `127.0.0.1:8080`. Stop that
  process, then re-run `npm run test:rules`. Do not just change the port in
  `firebase.json`: `tests/firestore-rules.ts` connects to port 8080
  explicitly, so the two must stay in step.
- **First run hangs or fails while downloading** — the first run fetches
  `firebase-tools` and the emulator jar. Check your network/proxy, then
  re-run; partial downloads are retried. Behind a restrictive proxy, allow
  npm registry and Google storage downloads, or run the suite once on an
  unrestricted connection so the cache is warm.
- **`Could not find ... firestore.rules` or tests run against stale rules**
  — run the command from the repository root (where `firebase.json` and
  `firestore.rules` live), and make sure you edited the root
  `firestore.rules`, not a copy elsewhere.
- **Tests time out connecting to the emulator** — confirm nothing is
  blocking loopback connections to `127.0.0.1:8080` (VPN/firewall rules can
  do this), then re-run. A cold first run is slower because of the
  downloads above.

If you cannot run the suite locally (for example, no Java on your machine),
say so in your pull request. The `Firestore rules tests` CI job runs the
same `npm run test:rules` command on every pull request, so the result is
still checked before merge — but a local run is strongly preferred for
rules changes, since CI feedback is slower to iterate on.

## Check-in, Egogram, and Report Architecture

The daily check-in, egogram charts, and period report share one stored
record per local date. The main pieces are:

- `src/lib/checkin.ts` — the stored `DailyCheckIn` shape, time-structuring
  categories, the five egogram states (`CP`, `NP`, `A`, `FC`, `AC`), the
  rotating daily questions, and the rolling-mean calculations.
- `src/components/DailyCheckIn.tsx` — the Learn / Check-in / My patterns /
  Report screen. It merges the encrypted local copy with the signed-in
  user's Firestore copy (latest `updatedAt` per date wins) and owns saving
  and deleting a day.
- `src/lib/checkinStorage.ts` — encrypted local storage plus the queued,
  retrying cloud writes and delete tombstones.
- `src/components/CheckInCharts.tsx` — the time bars and egogram dots/bars
  shown under My patterns.
- `src/report/` — the report engine. `adapter.ts` converts stored check-ins
  to the report shape, `aggregate.ts` computes period summaries,
  `ReportView.tsx` renders the weekly/monthly/yearly report, and `csv.ts`
  builds the CSV download. Print / Save as PDF uses the browser print path.

### Data flow

1. **Capture.** One check-in per local date (`YYYY-MM-DD`) records sleep,
   waking-time allocation, five egogram answers (one rotating question per
   state, scored 0–4), mood/anxiety, panic fields, and a free-text note.
   Saving also updates the linked canonical episode, sleep, and mood records
   where applicable (`src/lib/canonicalData.ts`); a tracker episode can be
   shown as a derived summary without fabricating a check-in.
2. **Store.** Guests are local-first: check-ins stay on the device, scoped to
   the guest. Signed-in check-ins also sync to
   `users/{uid}/dailyCheckins/{date}` through the encrypted pending-sync
   queue, so offline saves and deletes retry instead of being lost. Local
   copies are scoped per account, and guest data never merges into an
   account.
3. **Chart.** Egogram answers are reflection dots for the day. Bars are
   independent 7-day rolling means per state — never normalised to 100% and
   never presented as an ideal profile or personality label — and appear
   only once at least 5 of the last 7 days have answers.
4. **Report.** The report adapts the merged check-ins and combines them with
   the user's other saved data (thought records, episodes, sleep/mood logs,
   notes, practice, exposure, chat, Drama Triangle reflections, learning
   progress, and emergency contacts) for the selected week, month, or year.
   It never renders, prints, or exports a partial report while data is
   still loading or after a load error, and an empty period stays empty —
   no sample or zero-filled data.

### Privacy and data rules

- **Missing is not zero.** An egogram answer of "didn't come up today" is
  stored as `null` and excluded from every mean; an explicit `0` is a real
  answer and counts. The same rule applies across the report: unfilled
  defaults (for example the untouched 7-hour sleep slider or an all-zero
  time split) are treated as missing, not as real data.
- **Local encryption, owner-only cloud.** The on-device check-in copy is
  AES-GCM encrypted at rest. That encryption is local only: the synced
  Firestore copy lives in the private `users/{uid}/**` tree, which
  `firestore.rules` restricts to the verified owner — admins and moderators
  have no read path into it. Do not describe synced check-ins as
  end-to-end encrypted.
- **Deletes stay deleted.** Delete tombstones and the delete-all wipe
  generation stop a stale local or cloud copy from resurrecting a deleted
  day, including after a wipe on another device. Check-ins are covered by
  the export/import/delete-all registry in `src/lib/dataStores.ts`; new
  check-in-adjacent stores must be registered there too.
- **User text stays the user's.** Notes and other free text are never
  translated or altered, and report/CSV/PDF output is generated on the
  device from the user's own data when they ask for it.
- **Language.** English is the default. Bangla appears only when the user
  chooses it in Settings (the choice is kept on the device and, when signed
  in, synced to their own settings); check-in and report strings follow
  that choice, with English fallback for anything untranslated.
- **Self-reflection only.** Egogram and report wording must stay calm and
  non-diagnostic: patterns may "tend to go together", but nothing here
  diagnoses, labels a personality, or claims what caused a change.

## Adding Bangla Strings

**English is the default language. Bangla appears only when the user
chooses it in Settings** (the choice is kept on the device and, when signed
in, synced to their own settings). Anything without a Bangla translation
falls back to English — never to a raw key — and user-generated content
(notes, journal entries, coping cards) is never translated or altered.

### Where strings live

- `src/i18n/LanguageContext.tsx` — the core dictionaries: the `en` object
  near the top of the file and the matching `bn` object below it. This is
  where shared or reused UI strings belong.
- Components read them with the `useLanguage()` hook: `t('nav.settings')`
  looks the key up in the active dictionary. For a one-off string that
  lives in a single component, the same hook offers an inline pair,
  `tr('Save', 'সংরক্ষণ করুন')` — prefer a dictionary key for anything
  reused, and keep the pair adjacent so both languages change together.
- `src/i18n/icu.ts` — the `{var}` and ICU plural/select formatting behind
  `t()`; `src/i18n/format.ts` — locale-aware date and number formatting.
  You rarely need to touch either when adding a string.
- `scripts/check-i18n.mjs` — the parity check described below, with its
  allowlist in `scripts/i18n-allowlist.json`.

### Key naming

Keys are `area.camelCaseName`, grouped by screen or feature and kept near
related keys in both dictionaries: `nav.settings`, `auth.signIn`,
`dash.moodCalm`. Pick the existing area prefix for the screen you are
touching (search the file for a neighbouring string), name the key after
what the string is rather than its current wording, and add the **same
key** to `en` and `bn` in the same pull request.

Bangla copy addresses the user politely (আপনি register) and stays calm and
non-diagnostic, like the English. Crisis and helpline wording needs extra
care: 999 always comes first, and Kaan Pete Roi is 09612-119911, daily
3pm–3am — never describe it as free or 24/7.

### Example walkthrough

Say the dashboard needs a new heading, "Breathe with me":

1. Add the English string to the `en` object, near the other `dash.*`
   keys:

   ```ts
   'dash.breatheTitle': 'Breathe with me',
   ```

2. Add the same key to the `bn` object, near its `dash.*` keys:

   ```ts
   'dash.breatheTitle': 'আমার সঙ্গে শ্বাস নিন',
   ```

3. Use it in the component:

   ```tsx
   const { t } = useLanguage();
   return <h2>{t('dash.breatheTitle')}</h2>;
   ```

4. If the string takes values, use placeholders and keep them identical
   in both languages — `t('dash.greeting', { name })` for
   `'dash.greeting': 'Hello, {name}'` / `'হ্যালো, {name}'`. Plurals use
   ICU format, for example `{count, plural, one {# session} other
   {# sessions}}`; the placeholder names must still match across `en`
   and `bn`.

### Parity check

Before opening your pull request, run:

```bash
npm run check:i18n
```

This parses both dictionaries and fails on a missing Bangla key, an
orphan Bangla key with no English original, an empty value, a placeholder
mismatch between the two languages, or a Bangla string left identical to
the English. The rare legitimate exception (a brand name or acronym that
is the same in both languages) goes in `scripts/i18n-allowlist.json` with
a reason — never allowlist a string just to make the check pass. CI runs
the same command on every pull request.

Finally, switch the app to Bangla in Settings and look at your string on
a narrow phone width: Bangla often runs longer than English, so check
that nothing overflows, clips, or pushes a call button off screen. Then
run `npm test` and `npm run build` as usual.

## Good First Issues: One Per Person

**Good first issues are for first-time contributors.** Please claim only **one** `good first issue`, and only if you have no merged PR in this repository yet. If you already have a merged PR here, please leave good first issues for newcomers and pick a regular `help wanted` issue instead — you are very welcome there. PRs that close a good first issue from someone who already has a merged PR (or another open good-first-issue PR) may be held so a new contributor can take it.

Only a small set of easy issues carries the `good first issue` label at any
time, on purpose: they are the ones a maintainer has checked are truly
self-contained for a first PR. Other easy-looking issues stay `help wanted`
so returning contributors still have plenty to pick from. If every good first
issue is claimed, comment on one you like and ask — or open a docs or bug
report issue; those count as real contributions too.

## How to Submit a Pull Request

1. Create a focused branch from `main` (e.g., `fix/episode-validation` or `docs/contributing-guide`).
2. Keep changes small and focused on one issue or improvement at a time.
3. Run `npm run lint`, `npm test`, and `npm run build` — plus `npm run check:i18n` if user-facing strings changed and `npm run check:bundle` if code or assets grew — to make sure everything passes and TypeScript and Vite build cleanly. The pull request template checklist mirrors these checks.
4. Open a pull request against `main`. Summarize what changed and why, and reference the related issue (e.g., `Closes #1`).

## After Your PR Merges: Thank You

Thank you — seriously. This is a free, open-source support tool, and every
merged fix, translation, test, and doc improvement makes it calmer and more
reliable for someone opening it on a hard night.

How contributors are recognised:

- Your GitHub profile appears in the repository's
  [contributors graph](https://github.com/hasan2733/panic-support-website/graphs/contributors)
  once your PR merges — no extra step needed.
- Maintainers thank contributors by name in the merge message or release
  notes when a change ships.
- Bug reports, reproduction steps, Bangla wording fixes, and documentation
  improvements count as contributions, not only code.

One honest ask, only if the project has earned it: if this app helped you or
someone you love, consider
[starring the repository](https://github.com/hasan2733/panic-support-website).
A star helps people searching for panic and anxiety tools find a free option,
and it signals to the next first-time contributor that the project is alive.
It is never a condition for review, merging, or recognition — your
contribution stands on its own either way.

Maintainers: when you merge a contributor's PR, a short thank-you keeps this
funnel human, for example:

> Thank you, @username — merged! This helps people who open the app in a
> panic moment. If the project helped you, a star on the repo helps others
> find it. You are welcome back any time; `help wanted` issues are a good
> next step.

## Bundle Size Budgets

CI fails when the build grows past a limit in `bundle-budgets.json`. All limits are gzip bytes. To check a change yourself:

```bash
npm run build
npm run check:bundle
```

| Budget | What it covers |
| --- | --- |
| `entry` | The script every visitor downloads first |
| `panicMode` | The Calm space screen |
| `largestLazyChunk` | The largest script that is loaded later |
| `precache` | Everything the service worker stores for offline use |

The check also fails when the AI chat, the emergency map or audio files end up in the offline files.

When a budget is exceeded, first try to load the new code lazily. If the growth is needed, raise `limitBytes` and update `reason` in the same pull request, and say in its description why the extra download is worth it. A maintainer approves the new limit by approving the pull request.

## GitHub Actions Pinning

Actions in `.github/workflows/` are pinned to full commit SHAs, each with a version comment (for example `# v4.4.0`). To update one, look up the commit of the new release tag (`gh api repos/<owner>/<action>/git/ref/tags/<tag>`, resolving annotated tags to their commit), replace the SHA, and update the comment. Dependabot can also keep pinned SHAs up to date once it is enabled for the `github-actions` ecosystem.

## Reporting Bugs and Suggesting Features

Not sure how to fix something yourself? Opening an issue is just as useful as opening a pull request. Please use the [Issues](https://github.com/hasan2733/panic-support-website/issues) tab for both:

- **Bug reports** — describe what happened, what you expected instead, and the browser and device you were using. A screenshot helps if the problem is visual.
- **Feature suggestions** — describe the problem you want the app to help solve and how you imagine the feature working.

If an issue already covers your topic, add a comment there instead of opening a duplicate. Small issues labeled `good first issue` are a good place to start if you would like to contribute code.

## Important Note

This application provides self-help grounding tools and CBT-inspired tracking logs, **not medical advice or emergency care**. Please keep UI copy calm, non-judgmental, and supportive, and avoid adding diagnostic claims or clinical recommendations.

## Where to change what

Use this map before choosing a file. Paths are relative to the repository root and are checked on every documentation update.

| Area | Main folders and entry files | Required checks | Safety invariants |
| --- | --- | --- | --- |
| Community | `src/features/community/`, especially `CommunityHost.tsx` and `communityStore.ts` | `npm test -- src/features/community`; `npm run check:i18n` for copy | 999 first, no diagnosis claims, guests cannot read private reports |
| Companion and chat safety | `src/features/companion/`, `src/lib/ai*` and `src/components/` chat screens | `npm test -- src/features/companion`; `npm run check:i18n` | 999 first, guarded copy, no diagnosis or medication advice |
| Reports and journal | `src/report/`, `src/components/` report screens | `npm test -- src/report`; `npm run build` | private data stays device-only for guests, exports warn before private notes leave the device |
| Internationalisation | `src/i18n/`, `src/data/`, and user-facing component copy | `npm run check:i18n`; `npm test` | English, Bangla (আপনি) and Roman Bangla parity |
| PWA and offline | `src/pwa/`, `public/`, `vite.config.ts`, `firebase.json` | `npm test -- src/pwa`; `npm run build`; `npm run check:bundle` | free-only, offline calm tools remain available, no private data is added to precache |
| Documentation | `README.md`, `docs/`, `CONTRIBUTING.md` | `npm run check:docs`; `git diff --check` | no diagnosis claims, no invented sponsor links, 999-first wording |

The browser SPA talks to Firebase and device-only storage. Firebase Rules remain the authorization boundary for signed-in data. Guest data and local calm tools stay on the device. External free APIs are optional and must never be required for the panic path.

```mermaid
flowchart LR
    U[User] --> SPA[Browser SPA and PWA]
    SPA --> LOCAL[Device-only storage and offline calm tools]
    SPA --> FIREBASE[Firebase Auth and Firestore Rules]
    SPA --> EXT[Optional free external APIs]
    FIREBASE --> DATA[Signed-in user data]
```

### Diagram in plain text

A user reaches the browser SPA. The SPA can use device-only storage for guest data and offline calm tools. Signed-in data crosses the Firebase Auth and Firestore Rules boundary. Optional free external APIs support maps or outreach and are not required for the panic path. Every area keeps 999-first crisis routing, free-only operation and no diagnosis claims. Guest data remains device-only.
