# i18n Architecture & RTL-Readiness Audit (#385)

## ICU MessageFormat decision
- Hand-rolled zero-dependency ICU subset ([`src/i18n/icu.ts`](../src/i18n/icu.ts)) instead of `@formatjs/intl-messageformat` (`~10–15 kB` gzipped), because the `entry` bundle budget (`212.0 kB`) only had `1.1 kB` headroom on `main` (`20f8dff`).
- Supports simple `{name}` interpolation (unchanged for existing keys), `plural` (with exact `=0` override, native `Intl.PluralRules('en-GB' | 'bn-BD')`, and locale-formatted `#`), `select`, and nested expressions.
- Note on CLDR Bangla plurals: `bn-BD` categorizes both `0` and `1` as `one`, so count-dependent strings that distinguish zero should provide an explicit `=0 {…}` branch.

## Central locale formatting
- [`src/i18n/format.ts`](../src/i18n/format.ts) provides `localeForLanguage` (`en-GB` / `bn-BD`), `directionForLanguage`, `toBengaliDigits`, `formatNumber` (explicit `{ numberingSystem: 'beng' }` for Bengali), `formatDate`, `formatTime`, `formatDateTime`, and `formatRelativeTime`.
- Kept out of `LanguageContext.tsx` so screens that do not format dates/numbers pay zero entry-bundle cost.

## Translation-coverage CI gate
- Run locally or in CI (`.github/workflows/ci.yml`):
  ```bash
  npm run check:i18n
  ```
- Parses `en` and `bn` dictionaries in `src/i18n/LanguageContext.tsx` via TypeScript's AST parser (`scripts/check-i18n.mjs`) and fails on:
  - Missing `bn` keys
  - Orphan `bn` keys absent from `en`
  - Empty / whitespace-only values
  - Placeholder mismatches (simple `{var}` and ICU `plural`/`select` variable names, including nested branches)
  - Untranslated `bn` strings identical to `en` (excluding pure symbols/placeholders and explicit allowlist entries)
- Allowlist: [`scripts/i18n-allowlist.json`](../scripts/i18n-allowlist.json) — every entry carries an explicit reason (currently `admin.moderatorEmailPlaceholder`: `"name@example.com"`).

## RTL-readiness audit
- `LanguageProvider` sets `document.documentElement.dir = directionForLanguage(language)` (`'ltr'` for `en`/`bn`, `'rtl'` for future RTL locales).
- **Migrated core shell to logical CSS utilities**:
  - `src/components/AppHeader.tsx`: `ml-auto` → `ms-auto`.
  - `src/components/TabBar.tsx`: `left-3 right-3` → `inset-x-3`, `left-4` → `start-4`, `text-left` → `text-start`.
- **Remaining physical directional classes (snapshot at `#385`)**:
  - ~93 occurrences across `src/components/` (`ml-*`/`mr-*`/`pl-*`/`pr-*`/`text-left`/`text-right`/`border-l-*`/`border-r-*`) and ~19 in core layout files before migration.
- **Documented intentional exceptions** (keep physical coordinates even if an RTL locale is added later):
  - Map controls and tile overlays (`leaflet` CSS / `EmergencyMap.tsx`).
  - SVG chart axes and time-series progression (`ProgressTrendChart.tsx`, `src/report/charts.tsx` — left-to-right chronology unless explicitly mirrored).
  - Audio progress/seek bars and directional arrows inside inline technical snippets (DOI/URL/phone numbers, e.g. `999`, `09612-119911`, which must stay `dir="ltr"` / `unicode-bidi: isolate`).
  - A4 print layout rules (`src/report/report.css`).
- **Next steps when adding an RTL locale (e.g. Arabic/Urdu)**:
  - Migrate remaining `ml-/mr-/pl-/pr-/border-l-/border-r-/text-left/text-right` utilities in non-excluded components to `ms-/me-/ps-/pe-/border-s-/border-e-/text-start/text-end`.
  - Wrap phone numbers/URLs/emails in `<bdi>` or `dir="ltr"`.
  - Add directional icon flipping (`rtl:rotate-180` / `rtl:-scale-x-100`) only on navigation chevrons/back arrows, never on logos or clock/check icons.
