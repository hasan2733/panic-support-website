# Automated accessibility gate (#490)

Axe-core scans of the key guest screens in CI, so accessibility
regressions are caught by a machine instead of only by manual
review. This complements the visual-regression screenshots (#337)
and the manual screen-reader journey (#339); it replaces neither.

## What is covered

- Screens (guest mode only, no accounts or personal data):
  home/dashboard, Calm space (`/?panic=1`), the helpline/emergency
  reach-out dialog, Learning, Settings and the chat entry.
- Matrix: English/Bangla × day/night at 390px = 24 scans, plus a
  360px overflow/crisis-reachability check with screenshots for
  dashboard and chat in both languages and themes.
- Rules: axe-core WCAG 2.0/2.1 A + AA tags. Only **serious** and
  **critical** impacts gate the build; moderate/minor findings are
  in the report artifact but do not fail CI.
- Crisis safety is asserted on every scanned screen: Calm,
  emergency and chat show exactly one visible `tel:999`;
  dashboard/Learn/Settings show at most one (999 is reached there
  through Calm space / reach-out, the existing design); a visible
  Kaan Pete Roi link (`tel:09612119911`, daily 3pm–3am, not 24/7)
  always comes after 999. No horizontal overflow at 390px/360px.

Suite: `tests/a11y/a11y.suite.ts`, config:
`playwright.a11y.config.ts`, baseline: `tests/a11y/baseline.json`,
comparison logic + unit tests: `tests/a11y/baseline.ts` /
`baseline.test.ts`. Run locally with `npm run test:a11y`
(Chromium via Playwright; the config builds and previews the app
with a fake Firebase config).

## Determinism

- Seeded guest `localStorage` (guest mode, language, theme) before
  any app script runs, frozen date, reduced motion, animations
  disabled.
- Default-deny network: only the local preview origin and Google
  Fonts are allowed; Europe PMC articles are fulfilled from a
  fixed fixture; Firebase, AI, maps and analytics are aborted and
  websockets closed. Assertions never depend on live content.
- Exclusions: no scanned screen embeds a map or other third-party
  frame. The breathing `canvas` is excluded — it is decorative
  motion and the same guidance is present as text. If a future
  screen adds a map/canvas embed, either scan it or add a written
  exclusion here with the reason.

## Baseline (shrink-only)

`tests/a11y/baseline.json` lists pre-existing serious/critical
violations, one entry per screen/language/theme/rule/target, each
with an owner `note` (issue link or why it is accepted for now).
CI fails when:

- a serious/critical violation is **not** in the baseline (a new
  regression — fix it, do not just add it to the baseline), or
- a baseline entry **no longer occurs** (it was fixed — remove the
  entry; this is what makes the baseline shrink-only), or
- the baseline contains **duplicate** entries.

Adding a baseline entry for a genuinely pre-existing violation
found by a new screen/rule needs a note explaining why it cannot
be fixed in the same change.

## CI

`.github/workflows/accessibility.yml` runs on every pull request
(and manually), reusing the cached Playwright Chromium. The
readable report (`a11y-report/axe-report.md`), the raw violations
JSON, the Playwright HTML report and 360px screenshots are
uploaded as the `axe-report-<run_id>` artifact on every run,
pass or fail.
