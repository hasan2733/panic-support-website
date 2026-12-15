# Panic Support Website

A personal mental-health support web app for managing panic symptoms, building calm habits, and practicing CBT-inspired coping strategies. The app is designed to help users feel more grounded, track patterns, and access short support tools whenever they need them.

> Safety note: This app is a support tool, not medical advice, not a diagnosis, and not a replacement for professional treatment.

## Live demo

- Demo: https://anotherpanicattack.web.app/

## Repository snapshot

This project is primarily a TypeScript app, with the following language composition:

- TypeScript: 96.3%
- CSS: 3.2%
- HTML: 0.5%

## Why this app exists

Panic Support Website is built around the idea that people managing panic and anxiety benefit from a small, accessible set of daily tools:

- calming exercises during a panic episode
- emotional reflection and journaling
- structured coping techniques
- progress tracking over time
- supportive, privacy-aware personal data management

## Features

- Email/password authentication with Firebase
- Dashboard with quick actions and daily support prompts
- Panic Mode with a calming full-screen experience, breathing guidance, grounding exercise, and post-episode logging
- Notes for CBT-style thought records, reflection, and tracking
- Practice Studio with guided techniques and meditations
- Learning Library with curated health and coping resources, plus latest panic/anxiety research articles from Europe PMC with abstract summaries and original links
- Episode Tracker for symptom history and recovery log
- Optional Faith Corner with verified, sourced religious passages and recitations, general motivational notes, and source-linked web-note summaries from motivational speakers (general) and sheikhs (Islamic reflections only)
- AI-powered reflection chat with two provider options: keyless AI (Pollinations, no key, rate-limited) or the user's own OpenRouter API key
- Emergency Map to find nearby places and contacts in a crisis
- Emergency email contacts, saved only on the device, for one-tap outreach
- Settings for appearance, text size, safety plan, data export, and cleanup

## Tech stack

- React 19
- TypeScript
- Vite
- Firebase Authentication + Firestore
- Tailwind CSS

## Project structure

```text
src/
  assets/audio/        Guided meditation audio (verify licensing before public distribution)
  components/          Screens and UI components
  context/             Auth and appearance state
  data/                Techniques, meditations, learning content, faith references
  hooks/               Firestore subscription hooks
  lib/                 Firebase initialization and database helpers
  App.tsx              App shell and tab navigation
  main.tsx             Entry point
  index.css            Global styling and theme system
firestore.rules        Firestore access rules for per-user data
package.json
README.md
```

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- Firebase project

## Local setup

```bash
npm install
cp .env.example .env   # optional; many defaults are already provided
npm run dev
```

Then open the local URL shown in the terminal, typically:

```text
http://localhost:5173
```
## Linting

The project uses [ESLint](https://eslint.org/) 10 with the flat config in `eslint.config.js` (TypeScript + React rules). Run it with:

```bash
npm run lint
```

Run `npm run lint`, `npm test`, and `npm run build` before opening a pull request.

**Versions** (as pinned in `package-lock.json`):

| Package | Version | Purpose |
| --- | --- | --- |
| `eslint` | 10.17.0 | Linter |
| `@eslint/js` | 10.0.1 | Core recommended rules |
| `typescript-eslint` | 8.76.0 | TypeScript parser and recommended rules |
| `eslint-plugin-react-hooks` | 7.1.1 | Rules of Hooks and exhaustive-deps |
| `eslint-plugin-react-refresh` | 0.5.8 | Vite Fast Refresh safety checks |
| `globals` | 17.15.0 | Browser global variables |

**Compatibility**

- **Node.js:** ESLint 10 requires Node.js 20.19+, 22.13+, or 24+.
- **TypeScript:** `typescript-eslint` 8.76.0 supports TypeScript `>=4.8.4 <6.1.0`.
- **Config format:** flat config only (`eslint.config.js`, loaded as ESM because `package.json` has `"type": "module"`). The legacy `.eslintrc` format is not used.
- **Rule sets:** ESLint recommended, `typescript-eslint` recommended (not type-aware, so linting does not depend on `tsconfig` settings), React Hooks recommended, and React Refresh (Vite preset).
- **Files checked:** `.ts` and `.tsx` files; `dist/` is ignored.
- **Plugin support:** `eslint-plugin-react-refresh` 0.5.8 requires ESLint 9 or 10, and `typescript-eslint` 8.76.0 supports ESLint 8.57 through 10. Check these ranges before upgrading ESLint.

**Intentional rule exceptions** (all documented in `eslint.config.js`)

- The React Compiler-era rules `react-hooks/set-state-in-effect`, `react-hooks/purity`, `react-hooks/refs`, and `react-hooks/immutability` are turned off. They flag existing patterns in ~21 places, and fixing them requires component refactors, which is tracked as follow-up work.
- `react-refresh/only-export-components` is turned off only for files that export hooks or helpers next to components (`src/context/`, `ui.tsx`, `MotivationalNotes.tsx`, `PracticeStudio.tsx`). This only affects dev-time Fast Refresh.
- `@typescript-eslint/no-unused-vars` ignores rest siblings, so `const { a: _omit, ...rest } = obj` is allowed.
- One inline `eslint-disable-next-line preserve-caught-error` in `src/context/AuthContext.tsx`, because the user-facing message intentionally replaces the raw Firebase error.

## Running tests

Tests use Vitest 5.1.2, jsdom 31.0.1, [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) 16.3.3, and `@testing-library/jest-dom` 8.0.0 in a jsdom environment. Vitest globals (`describe`, `it`, `expect`, `vi`) are enabled in the `test` block of `vite.config.ts`. The test dependencies require Node.js 20.19+ 22.22.2+ (22.x), 24.15+ (24.x), or 26+.

Install the project dependencies (including Vitest and React Testing Library) with:

```bash
npm install
```

Run the test suite once with:

```bash
npm test
```

Re-run tests automatically as you edit files:

```bash
npm run test:watch
```

Test files live next to the code they cover and are named `*.test.ts` or `*.test.tsx` (for example `src/App.test.tsx`). Shared setup in `src/test/setup.ts` imports the jest-dom matchers only; it does not add a `matchMedia` stub because the App tests render the real sign-in screen, dashboard, and guest Panic Mode, while mocking the auth and appearance contexts, inactive screens, collection hook, and database functions. They do not mock `./lib/firebase`, `firebase/auth`, or `firebase/firestore` directly.


## Firebase setup

1. Create a Firebase project in the Firebase Console.
2. Enable Authentication → Email/Password.
3. Create a Firestore database.
4. Publish the rules from `firestore.rules`.
5. Add your production domain under Authentication → Settings → Authorized domains.
6. Configure environment variables if you are not using the bundled project defaults.

### Important security note

The Firebase web config in `src/lib/firebase.ts` is intentionally public by design because it is used in client-side JavaScript. Real protection comes from Firestore rules, not the API key itself.

The repository enforces a per-user data model under `users/{uid}/...`; this is locked down by `firestore.rules` and should be deployed before production use.

## Deployment

### Firebase Hosting (recommended)

```bash
npx firebase-tools login
npx firebase-tools use YOUR_FIREBASE_PROJECT_ID
npm run build
npx firebase-tools deploy --only firestore:rules
npx firebase-tools deploy --only hosting
```

Deploy `firestore.rules` with (or before) the hosting deploy so per-user data access is locked down from the start.

If you have not initialized hosting yet, run:

```bash
npx firebase-tools init hosting
```

Use `dist` as the public directory and enable SPA rewrites if prompted.

### Vercel

```bash
npm install -g vercel
npm run build
vercel --prod
```

Set `VITE_FIREBASE_*` environment variables in the Vercel project settings if you are not using the bundled Firebase project config.

## Privacy and data safety

- User data is stored in Firestore under `users/{uid}/...`.
- The checked-in rule file restricts access so each signed-in user only sees their own data.
- The AI chat offers keyless mode (messages go to Pollinations; anonymous free use is rate-limited to about one message every 45 seconds) or own-key mode (messages go to OpenRouter with the user's own API key; the key is never sent to Pollinations). By default the key and model are stored only in this browser (localStorage). If the user opts into account sync in Settings, the key and model are copied to the user's private Firestore settings document so other signed-in devices can load them automatically.
- Emergency email contacts are stored only in the browser and are never uploaded.
- Appearance settings (theme and text size) are stored only in the browser.
- Do not commit real `.env` files, JSON exports, or user data.
- Verify that no secrets or personal information remain in the git history before making the repository public.

## Security recommendations before public release

Before publishing this repository publicly, review the following:

- Remove or rotate any live Firebase config values you do not want exposed.
- Confirm your Firestore rules are deployed and correctly scoped to user data.
- Check for secrets in git history and working tree.
- Verify all included audio files, translations, and references have appropriate licensing or permissions.
- Add `SECURITY.md`, and issue templates for public collaboration.

## Notes for developers

- The app uses Firebase client SDKs for authentication and Firestore.
- The app is designed for a single-user experience with personal data separation.
- The optional Faith Corner uses fixed and verified religious content only; the AI chat is explicitly restricted from generating religious text.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.

## Suggested next steps

- Add `SECURITY.md`
- Add `CODE_OF_CONDUCT.md`
- Run a dependency security audit
- Add CI checks for lint and build

---

Built by Abid Hasan — more writing at [LearnWithAbid](https://learnwithabid.tech).
