# Tablet and landscape layout system — audit and proposal (#336)

Status: proposal for maintainer approval. No implementation in this PR.
Audit date: 2026-12-30, main `4a06687`, guest seeded state, headless
Chromium, local production build. Screenshots: 32 captures (dashboard,
chat, learn, check-in, settings, panic overlay) at 768×1024 and
900×1200 portrait, 1024×768 and 1279×800 landscape, EN day for all,
BN night sample at 900/1024. Local set kept with the audit; key frames
are described below so the findings survive without the images.

## What the audit found

Breakpoint usage in `src/**/*.tsx`: `sm:` 315, `lg:` 117, `md:` 23,
`xl:` 11, `2xl:` 7. Tailwind `lg` is 1024px, so the real intermediate
gap is **768–1023px**, not the whole 768–1279 range in the issue:
from 1024px the desktop sidebar rail already appears. That splits the
problem into two different failures.

### 768–1023px: stretched phone (worst band)

- The mobile bottom tab bar spans the full width (768–900px wide,
  six items spread edge to edge). It reads as a phone bar stretched,
  not a tablet navigation pattern, and its centre items sit far from
  either thumb.
- Content column is effectively full-bleed: dashboard hero, check-in
  cards and settings cards run edge to edge with phone padding, so
  text lines reach ~110 characters on check-in explainers — well past
  comfortable reading length, EN and BN alike.
- Chat is the clearest waste: starter chips cluster in a narrow
  centre column while the composer, model picker and crisis strip
  stretch full width. The screen is neither phone nor desktop.
- Dashboard "Today" cards do form two columns and look acceptable;
  the hero card above them is one very wide, mostly empty panel.
- No horizontal overflow anywhere (measured 0px on all 32 captures),
  tap targets stay large, panic overlay is usable and the single
  visible `tel:999` plus Kaan Pete Roi pill stay in viewport. This
  band is ugly and wasteful, not broken or unsafe.

### 1024–1279px: desktop rail, tablet content

- The expanded sidebar rail is 256px — a quarter of a 1024px screen —
  leaving ~768px of content, i.e. the same stretched column as the
  band below, now with a desktop nav beside it. At 1279px content is
  ~1023px and lines again exceed comfortable length on Learn and
  Settings.
- Settings theme cards and Learn article cards stretch to full
  content width; two-column grids exist but cards are oversized for
  their content.
- Sidebar footer shows both a `999` button and, on Settings/panic
  surfaces, a second visible `tel:999` in content (measured 2 visible
  on settings/panic at 1024/1279, 1 elsewhere). The one-999 rule
  needs an explicit decision for rail layouts (see Decisions).
- Landscape height is the constraint nobody designed for: chat
  composer + crisis strip + header consume a large share of 768px
  height; the existing `max-height:600px` header hiding helps phones,
  not tablets.

## Proposed intermediate system

Design intent, in this product's own terms: a calm room, not a
dashboard. Tablet should feel like the phone layout given breathing
room and a second column where content is genuinely parallel — never
a shrunken desktop, never a stretched phone. Keep the existing
palette, type and card language untouched; this is a layout system,
not a redesign.

### Breakpoint bands

| Band | Width | Navigation | Content |
| --- | --- | --- | --- |
| Phone | <768 | Bottom tab bar (unchanged) | Single column (unchanged) |
| Tablet portrait | 768–1023 | Centred floating bottom dock, max-width 560px | Max-width 720px centred; two-column card grids |
| Tablet landscape / small desktop | 1024–1279 | Collapsed icon rail (80px) by default, expandable to 256px | Max-width 880px; two-column where parallel |
| Desktop | ≥1280 | Sidebar rail as today | As today |

Implementation notes:

- Use `md:` (768) as the tablet-portrait entry and keep `lg:` (1024)
  for the rail, so phone (<768) and desktop (≥1280) classes are
  untouched. The 1024–1279 rail change is the one deliberate desktop
  -adjacent change and needs approval (below).
- Content max-widths are per screen type, not one global cap:
  reading screens (Learn article, check-in explainers, settings
  forms) 720px; card-grid screens (dashboard, practice, learn list)
  880px with two columns; chat transcript 720px with composer matched
  to transcript width, crisis strip full content width.
- Line length target ≤80 characters EN, equivalent BN measure;
  check-in explainer cards become two-column at ≥900px instead of
  full-width stacked.
- Dashboard hero splits: greeting + primary actions left, mood
  check-in card right at ≥900px; stacked below that.
- Settings section chips become a left sub-nav column at ≥1024px
  (inside content, not a second rail); single column forms stay
  720px.
- Panic overlay: centred panel max-width 720px at ≥768px, crisis
  actions (Call 999, Kaan Pete Roi 09612-119911 daily 3pm–3am) in
  the first viewport at 1024×768 landscape without scrolling;
  one-hand mode unchanged. Exactly one visible `tel:999` per surface
  must be re-verified at every band after the rail change.
- Tap targets ≥44px everywhere; bottom dock items keep phone size,
  dock centred so both thumbs reach; no hover-only affordances.
- EN/BN আপনি parity: BN strings are longer in several nav labels;
  dock and rail must be screenshot-checked in BN night as well as EN
  day at 768/900/1024/1279 before merge.

### Phasing

1. Shell only: dock max-width, content max-widths, collapsed rail
   default 1024–1279. Screenshot matrix EN/BN × day/night ×
   768/900/1024/1279 for dashboard/chat/learn/check-in/settings/
   panic; phone 390 and desktop 1280 regression shots unchanged.
2. Per-screen columns: dashboard hero split, check-in two-column,
   settings sub-nav, chat composer match.
3. Visual-regression baselines for the four tablet widths added to
   the existing suite (CI-generated only, per docs/VISUAL_REGRESSION.md).

## Decisions for the maintainer

1. Rail at 1024–1279: collapsed 80px icon rail by default
   (recommended), or keep expanded 256px and only cap content?
2. Bottom dock at 768–1023: centred max-width 560px (recommended),
   or move navigation to a left rail already at 768px?
3. One visible 999: when the rail shows its 999 button, should
   in-content 999 hide at ≥1024px, or should the rail button hide on
   crisis/settings surfaces? (Recommended: rail 999 is the one;
   content keeps no second 999, only the Kaan pill; panic overlay
   keeps its own Call 999 and rail is covered by overlay.)
4. Content caps: 720px reading / 880px grids as proposed, or wider?
5. Foldables: treat unfolded (~884px) as tablet portrait band —
   confirm no separate fold handling in v1.

## Acceptance mapping (implementation PR, later)

- No stretched-phone layout or horizontal scroll at 768/900/1024/1279
  on dashboard, chat, check-in, learn, settings, panic overlay.
- Phone <768 and desktop ≥1280 layouts unchanged (screenshot diff).
- EN + BN, day + night screenshots at each width; full suite, lint,
  i18n, build and bundle checks pass.
- One visible `tel:999` and Kaan pill in viewport on crisis surfaces
  at every band; panic overlay first-viewport crisis actions in
  landscape.
