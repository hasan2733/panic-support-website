# Report engine prototype (Phase 2) — integration notes

Branch: `feat/report-engine-prototype` in ~/workspace/panic-report-engine. NOT pushed.
Base: chat-scroll fix commit (same content as main f37b8de). Phase 1 branch untouched.

## Files
- `types.ts` — DailyCheckin schema matching research brief (missing = null, never zero)
- `aggregate.ts` — period aggregation; egogram independent 0–4 means (not normalised);
  bars gated ≥5 answered days
- `window.ts` — report period window (7/30/365 calendar days, YYYY-MM-DD strings, timezone-safe)
- `insights.ts` — pattern cards: ≥14 days, ≥4/group, diff ≥1.0, max 3,
  "tends to go together" wording, EN+BN
- `charts.tsx` — custom SVG trend dots, stacked time bars, egogram bars w/ ghost
- `ReportView.tsx` + `report.css` — 10 sections, print-CSS A4, window.print()
  ("Print / Save as PDF" — correct Bangla shaping + selectable text; jsPDF would break conjuncts)
- `csv.ts` — CSV export with BOM for Excel/Bangla
- Demo data lives only inside `report.test.ts` as a test fixture — never shipped as user data
- `report.test.ts` — 5 tests (aggregation, missing≠zero, thresholds, CSV)

## Sample
- `sample/report-demo-bn.pdf` (105 KB, DEMO banner) + `sample/report-demo.png`
- Rendered via headless Chromium print; Bangla shaping visually verified.

## Integration into Phase 1
1. Phase 1 check-in must save `DailyCheckin` shape (or map to it in one adapter).
2. Add route/screen rendering `<ReportView checkins period lang />`; wire lang to app toggle.
3. Previous-period ghost egogram: pass prior aggregate means to EgogramBars `ghost`.
4. WOOP/lackings text is placeholder rule-based; make WOOP user-editable, carry to next report.
5. Crisis numbers: reuse app's verified data, re-verify BD lines before shipping.
6. Bangla copy needs native + clinician review before launch (per brief).
