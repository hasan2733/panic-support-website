# Design tokens (#192)

Tokens live in `src/index.css`: colour, radius, shadow, spacing and motion
tokens are declared in the Tailwind v4 `@theme` block, and theme-dependent
values are overridden in the `html[data-theme="…"]` blocks. Accent families
(#199) override the primary colour roles in `html[data-accent="…"]` blocks.

**No visual change rule:** token values match the visuals that already
shipped. Migrating a component to a token must not change its rendered
radius, shadow, spacing or timing. If a value needs retuning, do it as its
own reviewed change with screenshots — not as part of a token migration.

## Radius

| Token | Value | Used for |
| --- | --- | --- |
| `--radius-sm` | `0.25rem` | Tailwind's existing `rounded-sm` scale, unchanged |
| `--radius-md` | `0.375rem` | `rounded-md`; checkbox/radio corner in `index.css` |
| `--radius-lg` | `0.5rem` | Tailwind's existing `rounded-lg` scale, unchanged |
| `--radius-panel` | `1rem` | Inputs/textareas/selects, alert and empty-state panels (`rounded-panel`) |
| `--radius-card` | `1.5rem` | Cards (`rounded-card`, was `rounded-3xl`) |
| `--radius-dock` | `1.7rem` | Tab dock / desktop sidebar (`rounded-dock`) |
| `--radius-pill` | `9999px` | Buttons, chips, switches, audio player (`rounded-pill`) |

`--radius-sm/md/lg` deliberately keep Tailwind's default scale: redefining
them to card sizes would silently re-round every existing
`rounded-sm/md/lg` element. Semantic aliases (`panel`, `card`, `dock`,
`pill`) name the radii components actually use.

## Shadow

| Token | Value | Used for |
| --- | --- | --- |
| `--shadow-card` | per theme, `0 8px 28px …` | `.card-surface` (via `var(--shadow-card)`; do not use a `shadow-card` utility — Tailwind inlines the day value into it, ignoring per-theme overrides) |
| `--shadow-float` | per theme, `0 12px 36px …` | `.glass-dock` floating surfaces |

Both are theme-dependent: every theme block sets `--shadow-card` /
`--shadow-float` next to the older `--card-shadow` / `--dock-shadow` names
(kept for existing `var()` users), with the same value. Light themes use a
tinted shadow at 0.07–0.08 alpha (card) / 0.11–0.12 (float); `night` and
`midnight` use black at 0.24–0.30 / 0.28–0.34. Day values:
`--shadow-card: 0 8px 28px rgba(36, 56, 43, 0.07)`,
`--shadow-float: 0 12px 36px rgba(36, 56, 43, 0.11)`.
Note the tab dock itself renders with the card shadow today via
`.card-surface`; it was not switched to the float shadow, to avoid a
visual change.

## Spacing

`--space-*` names the 0.25rem steps components already use through
Tailwind's `p-*`/`gap-*` utilities, for CSS and `var()` use
(Tailwind's `p-5`/`px-3.5` utilities already resolve through the same 0.25rem scale):

| Token | Value | Token | Value |
| --- | --- | --- | --- |
| `--space-1` | `0.25rem` | `--space-3-5` | `0.875rem` |
| `--space-1-5` | `0.375rem` | `--space-4` | `1rem` |
| `--space-2` | `0.5rem` | `--space-5` | `1.25rem` |
| `--space-2-5` | `0.625rem` | `--space-6` | `1.5rem` |
| `--space-3` | `0.75rem` | `--space-8` / `--space-10` | `2rem` / `2.5rem` |

Input padding is `var(--space-3) var(--space-3-5)`; card padding uses
the semantic alias `--spacing-card` (`p-card`, 1.25rem = `--space-5`);
panel padding `--spacing-panel` (`p-panel`, 1rem).

## Motion and easing

| Token | Value | Matches |
| --- | --- | --- |
| `--motion-fast` | `150ms` | Tailwind transition default (dock width) |
| `--motion-press` | `160ms` | Press feedback scale/deepen (`.press-feedback`, #194) |
| `--motion-base` | `200ms` | Global `button` colour/background/border transition |
| `--motion-slow` | `280ms` | Screen transition (`screen-in`/`screen-out`) |
| `--ease-calm` | `cubic-bezier(0.4, 0, 0.2, 1)` | Tailwind default curve (`ease-calm`) |
| `--ease-calm-out` | `cubic-bezier(0, 0, 0.2, 1)` | The `ease-out` curve the global button transition already used |

The reduced-motion block in `index.css` still overrides animation and
transition durations, and removes the press scale/ripple entirely
(colour-only feedback); tokens must never be used to bypass it. Longer
ambient animations (breathing, rise-in, orbs) keep their own durations —
they are content pacing, not UI motion.

## Colour roles

Working roles (aliases such as `--color-primary-*` exist but `glow-*` /
`mist-*` / `night-*` are what components use):

| Role | Token(s) |
| --- | --- |
| Page background | `--color-night-950` |
| Raised/tinted surfaces | `--color-night-900/850/800/700/600/500` |
| Card surface / border / shadow | `--card-surface`, `--card-border`, `--shadow-card` |
| Glass / dock | `--glass-bg`, `--dock-bg`, `--shadow-float` |
| Themed “white” surface (inputs) | `--surface-white` |
| Strongest / body text | `--color-mist-50` / `--color-mist-100` |
| Secondary / muted text, placeholders | `--color-mist-300/400/500`, `--color-mist-600` |
| Primary / accent | `--color-glow-200/300/400/500/700` (accent-family driven, see below) |
| Text on primary | `--color-on-accent` |
| AA-safe small-text variants | `--text-glow`, `--text-softblue`, `--text-warm`, `--text-accent`, `--text-rosesoft` |
| Info / warm / error-rose / warning | `--color-softblue-300`, `--color-warm-300`, `--color-rosesoft-300`, `--color-warning-400` |
| Input border | `--input-border` |
| Ambient page gradient | `--ambient-a/b`, `--ambient-from/to` |
| Fonts | `--font-sans` (Figtree), `--font-display` (Fraunces) |

There are eight themes — `day`, `ocean`, `sage`, `lavender`, `rose`, `read`
(light) and `night`, `midnight` (dark) — not only day/night/read. Effective
values for the acceptance-named themes (with the default `sage` accent):

| Role | day | read | night |
| --- | --- | --- | --- |
| Background (`night-950`) | `#f7f8f4` | `#f4efe2` | `#101713` |
| Card surface | `#fbfdfb` | `#faf7ef` | `#1b2920` |
| Strongest text (`mist-50`) | `#1d2b24` | `#302b20` | `#f2f6f0` |
| Body text (`mist-100`) | `#29382f` | `#403a2d` | `#e1eae1` |
| Muted text (`mist-600`) | `#576a5f` | `#615a4a` | `#8da292` |
| Input border | `#7e8b81` | `#8e7f69` | `#607769` |
| Card shadow | `0 8px 28px rgba(36,56,43,0.07)` | `0 8px 28px rgba(74,62,40,0.08)` | `0 8px 28px rgba(0,0,0,0.24)` |
| Float shadow | `0 12px 36px rgba(36,56,43,0.11)` | `0 12px 36px rgba(74,62,40,0.12)` | `0 12px 36px rgba(0,0,0,0.28)` |

Accent families (`sage` default, `ocean`, `clay`) override the primary
roles — `--color-glow-*`, `--color-on-accent`, `--text-glow`,
`--card-border`, `--ambient-a` — after the theme blocks, with lightened
variants under `night`/`midnight`. So the effective primary colour comes
from the accent, not the theme block: sage light `glow-400` is `#3f7659`
(on-accent `#ffffff`), ocean `#466d86`, clay `#846337`; on dark themes
`#8bc39e` / `#93bcd4` / `#d9b47f` respectively.

Contrast floors already encoded in `index.css` comments: muted small text
stays ≥ 4.5:1 on the tinted `night-800` surface in light themes; kickers
use `glow-300`, not `glow-400` (which fails on light `night-800`);
on-accent on `glow-400` stays ≥ 5.32:1 light / ≥ 8.09:1 dark. Keep these
floors when retuning any theme or accent.

## Icon rules

Icons are the hand-rolled set in `src/components/icons.tsx` — no icon
library. The shared `Icon` base defines the style:

- **24×24 viewBox grid** (`viewBox="0 0 24 24"`).
- **Stroke width 1.7.** Issue #192 said 1.75, but the shipped set uses
  `strokeWidth="1.7"`; changing it would be a visual change, so 1.7 is the
  documented rule until a deliberate retune. (`IconSent` is the one
  exception at stroke 2; mood faces and map pins outside `icons.tsx` use
  1.5 / 1.8 and are not part of this set.)
- **Round line caps and joins** (`strokeLinecap="round"`,
  `strokeLinejoin="round"`).
- `stroke="currentColor"`, `fill="none"` — colour comes from text colour.
  Exceptions: `IconStar`'s optional `filled`, and the filled dots in
  `IconChat` / `IconMore`.
- Decorative: `aria-hidden` on every icon; the accessible name comes from
  surrounding text or the control's `aria-label`.
- Default rendered size is `w-5 h-5` (20px) — 24 is the grid, not the
  display size. Resize via the `className` prop only.
- New icons go through the base `Icon` component; `IconGear` is a
  deprecated alias of `IconSliders` — prefer `IconSliders`.

## Migrated in #192

Cards (`ui.tsx` Card/skeleton/dialog), buttons (primary/ghost/chip),
the tab dock and More sheet (`TabBar.tsx`), and form inputs
(`index.css` base layer) now use these tokens at identical values.
Before/after screenshots were not captured for this change; equivalence is
by construction (same computed values) and guarded by
`src/designTokens.test.ts`.
