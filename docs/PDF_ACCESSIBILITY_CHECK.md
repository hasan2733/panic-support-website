# PDF Accessibility Check (#390)

This guide documents how Panic Support ensures clinician-shareable reports export as accessible, Bangla-safe PDFs, and how to inspect generated fixtures.

## Why print-CSS (`window.print()`) + bundled Noto Sans Bengali
- Browser **Print / Save as PDF** (`window.print()`) uses HarfBuzz/CoreText/DirectWrite shaping so Bengali conjuncts (যুক্তবর্ণ) render properly and remain selectable/searchable. Libraries like `jsPDF` break Bengali conjunct shaping.
- Free/open **SIL Open Font License 1.1 (`OFL-1.1`)** font files live in `public/fonts/`:
  - `NotoSansBengali-Regular.ttf` (`198 KB` raw / `~96.5 kB` gzip)
  - `NotoSansBengali-Bold.ttf` (`207 KB` raw / `~100.5 kB` gzip)
  - `OFL-NotoSansBengali.txt` (full copyright and license notice)
- `src/report/report.css` declares local `@font-face` rules with `unicode-range: U+0980-09FF, U+200C-200D, U+25CC, U+0020-007E;` so Bangla embeds reliably when Google Fonts is blocked. The service worker runtime-caches `/fonts/*.ttf` cache-first (`psw-fonts-v1`, see `src/pwa/precache.ts`) after the report is first opened online, so later offline Print / Save as PDF keeps the embedded font; the fonts are deliberately not precached (~405 kB would nearly double the first-visit shell download), so a first-ever offline visit before the report was opened online falls back to a system Bangla font.

## Bundle impact
- `public/fonts/*` is **not** precached (`PUBLIC_SHELL`) or part of the JS entry bundle; it is runtime-cached on first online report open (above).
- `entry`, `panicMode`, `largestLazyChunk`, and `precache` budgets are unaffected by the font files; only the small semantic/ARIA additions in `ReportView.tsx`, `charts.tsx`, and `report.css` touch app assets.

## Automated CI verification
Run:
```bash
npx vitest run src/report/pdfAccessibility.test.tsx
```
Tests verify:
1. Rendered `ReportView` (EN + BN, both signed-in `ready` and `guest` modes):
   - `<article lang="en|bn" aria-labelledby="report-title">`
   - Single `<h1>` followed sequentially by ordered `<h2>` (`1..15`), zero skipped heading levels
   - Tables carry `<caption>`, `<thead>`, `<th scope="col">`, and `<th scope="row">`
   - Lists (`<ol>`/`<ul>` + `<li>`) for notes timeline, Drama Triangle practices, and chart legend
   - Every chart (`TrendDots`, `StackedDays`, `EgogramBars`) wraps `<svg role="img" aria-labelledby="...">` with `<title>`, `<desc>`, and readable `<figcaption>` alt summaries using unique `useId()` IDs
   - Print footer CSS includes date range, privacy note, and `counter(page) / counter(pages)` in EN/BN
   - Print stylesheet sets `break-inside: avoid`, `break-after: avoid`, `thead { display: table-header-group; }`, `orphans: 3; widows: 3;`
   - Disclaimer text (999 first, Kaan Pete Roi `09612-119911`, daily 3pm–3am, not 24/7, not described as free) unchanged
2. Generated binary tagged PDF 1.7 fixtures (`scripts/build-accessible-pdf-fixture.mjs`):
   - `/MarkInfo << /Marked true >>`, `/Lang (en|bn)`, `/DisplayDocTitle true`
   - Valid `/StructTreeRoot` containing `Document`, `H1`, `H2`, `P`, `L`, `LI`, `Table`, `TR`, `TH`, `TD`, and `Figure` with `/Alt`
   - Embedded `Type0` / `CIDFontType2` `NotoSansBengali` font (`/FontFile2`) with `/ToUnicode` CMap

## Local inspection (Poppler / veraPDF-style checklist)
Generate the EN and BN fixture PDFs:
```bash
node scripts/build-accessible-pdf-fixture.mjs /tmp
pdfinfo /tmp/report-fixture-en.pdf
pdfinfo /tmp/report-fixture-bn.pdf
pdftotext /tmp/report-fixture-en.pdf -
pdftotext /tmp/report-fixture-bn.pdf -
```
Check each item (also applicable to browser-printed PDFs from **Print / Save as PDF**):
- [ ] `pdfinfo` shows `Tagged: yes` and `Title:` populated.
- [ ] `pdffonts` (or Acrobat Properties → Fonts) shows `NotoSansBengali` with `emb: yes` and `uni: yes`.
- [ ] `pdftotext` extracts readable English and Bengali UTF-8 with **no mojibake** (`???` or broken glyphs).
- [ ] Reading order matches top-to-bottom visual order: cover/H1 → period/disclaimer → sections 1..15 → footer.
- [ ] Tag tree inspector (Acrobat / PAC / veraPDF PDF/UA check) shows `H1` → `H2` headings in order, `Table` → `TR` → `TH`/`TD` headers, `L` → `LI` lists, and `Figure` nodes with non-empty `/Alt`.
- [ ] Multi-page print preview keeps tables repeating headers (`thead`), never slices rows/figures/cards mid-box, and prints the footer with date range + privacy reminder + page numbers without clipping.
