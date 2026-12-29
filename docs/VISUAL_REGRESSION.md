# Visual regression testing (#337)

Playwright screenshot tests that catch layout regressions in
Bangla, night theme and mobile widths before users do.

## What is covered

- Screens (guest mode only): dashboard, Panic Mode (`/?panic=1`),
  chat empty, chat with seeded composer text, daily check-in,
  Learn (fixed article fixture), Settings, calm-game practice
  history (seeded guest game sessions, #345).
- Matrix: English/Bangla x day/night x mobile (390x844) /
  desktop (1280x800) = 8 screens x 8 combinations = **64
  screenshots**, viewport-sized (not full-page).
- Chromium only. Signed-in screens, the service worker and
  below-the-fold layout are out of scope for this suite
  (the game-history capture scrolls its card into view).
- Expected runtime in CI: about 5-6 minutes for the visual job
  (measured 2026-12-29 on PRs #672/#673, including build and
  cached Chromium install). The same job also runs the
  companion proof, accessibility and guest panic-smoke suites
  (`tests/visual/*.suite.ts`), so it is not screenshots alone.

Suite: `tests/visual/visual.suite.ts`, config:
`playwright.visual.config.ts`, typecheck project:
`tsconfig.visual.json`, baselines:
`tests/visual/__screenshots__/*.png`.

## Companion screenshot + voice proof (no baselines)

`tests/visual/companion.suite.ts` runs in the same job but does
**not** compare pixels. The companion renders photographs, 2.5D
plates and optionally WebGL, so pixel baselines would be a
maintenance trap. Instead it proves, on every pull request:

- the guest chooser and panel render in EN and BN at phone width,
- exactly one visible `tel:999` and the composer stay reachable,
- there is no horizontal overflow at 390px and 360px,
- picking a companion starts the first-run voice greeting — the
  avatar exposes `data-avatar-state="speaking"` — and returns to
  `idle` with `data-mouth-shape="closed"` when the greeting ends,
- the live lip-sync clock is observable via `data-mouth-shape`
  on `Avatar2D`/`Avatar3D`.

Whole-screen PNGs are written to
`test-results/companion-proof/` and uploaded as the
`companion-proof-<run id>` artifact on every run (success or
failure), so a reviewer can see the proof without a phone.

Deterministic mouth-shape mapping (amplitude/progress → viseme →
mouth layer, EN + BN + guide mode + reduced motion) is unit-tested
in `src/features/companion/voiceProof.test.tsx`. Neither test
claims real-device acoustic accuracy: microphone capture, Gboard
Bangla IME and the phone speaker echo path still need
`docs/COMPANION_DEVICE_QA.md`.

## Determinism

Screenshots must not flake from time, animation, fonts or live
data, so the suite seeds everything before the app loads:

- Lazy screens are waited for by a screen-specific element
  (e.g. the chat composer) so captures never take the loading
  fallback, which the compare run's capture retries would
  otherwise outgrow.
- Bangla article summaries are seeded in the summary cache
  (keyed by `source:id`, e.g. `MED:39000001`)
  (otherwise BN Learn races the sequential AI-summary chain),
  the data-saver suggestion is seeded dismissed, and
  `navigator.onLine`/`connection` are pinned so environment
  banners cannot appear in one run only. Font faces are
  polled until Figtree and Noto Sans Bengali are actually loaded
  (`document.fonts.check` returns true for unknown families), so
  a slow font fetch cannot capture fallback-font rendering.
- Fresh browser context per test; `localStorage` seeded with
  guest mode (`psw_guest_mode=1`), language (`psw_language`) and
  appearance (`psw_appearance` theme). No real accounts or data.
- `Date` frozen at 2026-01-15 10:00 Asia/Dhaka and
  `Math.random` seeded; real timers keep running so loading
  states settle. Timezone is pinned to `Asia/Dhaka`, locale to
  `en-US`/`bn-BD` matching the seeded language.
- Default-deny network: only the local preview origin and
  Google Fonts (Figtree/Fraunces/Noto Sans Bengali) are allowed.
  Europe PMC is fulfilled from a fixed fixture; Firebase, AI
  providers, maps and analytics are aborted and websockets are
  closed. The build also uses fake `VITE_FIREBASE_*` values, so
  the real project is never touched and fork PRs are safe.
- Interval-driven UI (minute ticks, countdowns) is frozen at
  its initial state (`setInterval` is a no-op in the seeded
  page; `setTimeout` stays real because freezing it stalls
  Playwright's in-page screenshot/font waits), every webfont
  family/weight is loaded explicitly before capture, and the
  suite waits for network idle plus a short hydration settle — `document.fonts.ready` alone
  can resolve before the font CSS arrives.
- Scrollbars are hidden and the page is scrolled to the top
  before capture (thumb size/position and focus-scroll offsets
  vary with async content height).
- Service workers are blocked, animations/transitions disabled,
  `prefers-reduced-motion` and colour scheme emulated to match
  the seeded theme, caret hidden, device scale factor 1.
- Each screenshot waits for `document.fonts.ready`, image
  decoding and two animation frames; Playwright additionally
  retries until two consecutive captures are identical.
  Tolerance is `maxDiffPixelRatio: 0.01` with CI retries,
  because CI rendering jitters at roughly 0.2% of pixels; a
  change affecting under 1% of pixels can therefore pass, so
  review small UI changes by eye as well. Tighten only with
  evidence, and treat tolerance as the last lever, not the first.

## CI behaviour

`.github/workflows/visual-regression.yml` runs on every pull
request (read-only token). A visual difference — or a missing
baseline — fails the job and uploads a `visual-diff-<run id>`
artifact (14 days) containing the Playwright HTML report with
expected/actual/diff images. Download it from the failed run's
Artifacts section and open `playwright-report/index.html`.

Classify every failure before acting: real regression (fix the
code), intentional change (update baselines, below), or flake
(stabilise the source: environment, time/network/font/animation,
then a narrow mask, tolerance last). Never update baselines
just to make CI green.

Chat captures pin the transcript and support rail scroll position to the top after fonts settle: the transcript ResizeObserver otherwise re-sticks to the bottom on container resizes, and the empty-state starter prompts overflow the transcript, making the captured offset timing-dependent.

## Updating baselines intentionally

Baselines are generated **in CI only**, because rendering varies
by OS/browser/fonts and only CI-generated PNGs match the CI
comparison environment. Never commit locally generated
snapshots.

On a pull request branch in this repository:

1. Push your UI change.
2. Add the `update-visual-baselines` label to the PR (remove and
   re-add it to run again). The *Update visual baselines*
   workflow generates screenshots in a read-only job, then a
   separate write-only job that executes no repo code validates
   and commits only `tests/visual/__screenshots__/*.png` (and
   `package-lock.json` if it changed) back to your branch.
3. Review every changed PNG in the PR's image diff. Baseline
   changes deserve the same scrutiny as code; where possible a
   second person approves them.
4. Bot commits made with `GITHUB_TOKEN` do not trigger new
   workflow runs, so push any follow-up commit (or re-run via
   *Visual regression* -> *Run workflow* on your branch) and
   confirm the comparison job is green before merging.

The label is the only trigger: *Update visual baselines* has no
`workflow_dispatch` (manual) trigger, so it cannot be run from
the Actions tab or against a branch or `main` directly.
Baselines always arrive via a reviewed PR, committed back to
that PR's branch.
Fork branches cannot receive bot commits; a maintainer can
regenerate baselines on a branch in this repository instead.

Bumping `@playwright/test` (pinned exactly in `package.json`)
changes the browser build, so regenerate all baselines in the
same PR as the bump.

## Running locally (debugging only)

```bash
npm ci
npx playwright install chromium
npm run test:visual            # compare (may differ from CI rendering)
npm run test:visual:update     # regenerate — do NOT commit these PNGs
npx playwright show-report     # inspect expected/actual/diff
```

Local results are for debugging the flow (navigation, seeding,
waits). A local pass/fail does not prove the CI result, and
locally generated baselines must never be committed — use the
label workflow above so the committed PNGs come from CI.

The suite and config are typechecked by `tsconfig.visual.json`
(DOM lib, because the suite seeds browser globals via
`page.addInitScript`/`page.evaluate`); `tsconfig.node.json`
excludes `tests/visual` so the Node-only project stays DOM-free.

<!-- follow-up after main-merge baseline regeneration -->

Panic captures pin the dialog scroll position to the top after fonts settle, for the same scroll-anchoring reason as chat.

<!-- follow-up after panic-pinned baselines -->

<!-- follow-up after font-face-poll baselines -->

<!-- follow-up after font-weight baselines -->

<!-- second consecutive comparison run -->
