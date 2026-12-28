# Beta feedback aggregate summary (#560)

The companion beta asks for feedback, but its results must never become
a profile of a person. `scripts/beta-feedback-summary.mjs` turns a beta
feedback export into **counts and medians only**, with small-sample
suppression and a separate P0 safety lane. It runs locally with Node:
no dependency, no network, no API key and no paid service.

## What it will never read

The script has a strict allowlist. Any other key in an exported record
is ignored without reading its value, so the summary cannot contain:

- chat, message or transcript text;
- journal, note or free-text feedback;
- audio, voice clip or recording metadata;
- avatar, faith, prayer or religion choice;
- names, email addresses, phone numbers, user IDs or device IDs;
- any cross-tabulation of these fields.

Rating, helpfulness, language, companion choice, platform, browser and
guest state are the only dimensions summarised. Each slice is a
one-dimensional count with a median; there are no cross-tabulations.

## Input contract

JSON (a single object, an array, or JSON Lines):

```json
{
  "responses": [
    {
      "submitted_at": "2026-12-20T18:04:00Z",
      "rating": 4,
      "helpful": true,
      "platform": "android",
      "browser": "chrome",
      "language": "bn",
      "companion": "joya",
      "guest": true,
      "safety_lane": "none"
    },
    {
      "submitted_at": "2026-12-21T09:10:00Z",
      "safety_lane": "P0",
      "safety_code": "crisis-route"
    }
  ]
}
```

Allowed fields (everything else is stripped): `submitted_at`, `rating`
(1–5), `helpful`, `platform`, `browser`, `language`, `companion`,
`guest`, `safety_lane`, `safety_code`.

Allowlisted fields are still treated as untrusted: category values are
normalised to known labels (`android`/`ios`/`desktop`/`other`, known
browsers, `en`/`bn`, `joya`/`joy`, guest/signed-in) and unknown safety
codes become `other`. A malformed export cannot smuggle free text into
the summary through a category field.

- A general record needs a valid `submitted_at` and a `rating` of 1–5.
- A `safety_lane: "P0"` record may omit the rating; it still needs a
  valid date.
- Invalid dates, out-of-range ratings and dates in the future are
  skipped and counted as invalid.
- `safety_code` is a short category chosen by the app (for example
  `crisis-route`, `999-missing`, `helpline-wrong`), never free text.

## Retention: 90 days after beta

`RETENTION_DAYS = 90`. Responses submitted before the cutoff
(`today − 90 days`) are excluded from every statistic. Only their count
appears as `retention.excluded_stale`. Run the export with
`--today YYYY-MM-DD` when reviewing a saved export so the cutoff is
reproducible; otherwise today's date is used.

Delete the raw export when the beta retention window closes. This
script summarises; it does not delete source data.

## Small-sample suppression

`MIN_SLICE = 5` by default:

- a general sample below 5 is marked `suppressed` and no ratings,
  helpful counts or slices are printed;
- any slice group below 5 is withheld;
- when exactly one group would be withheld, the smallest reported group
  is withheld too (complementary suppression), so the small group's
  count cannot be recovered by subtracting from the total;
- a rating median or helpful count computed from fewer than 5 answers is
  withheld even if the overall sample is larger.

Use `--min-slice N` to raise the threshold for a smaller beta; never
lower it below 5.

## P0 safety lane

Safety reports are split out **before** general statistics:

- `p0_safety.flagged` is true when any P0 report exists;
- `p0_safety.count` is always reported so a safety signal is not hidden;
- code breakdowns follow the same n≥5 rule (with complementary
  suppression), and no platform/language/companion profile is attached
  to a P0 report;
- P0 records never enter the general rating, helpful or slice numbers.

A flagged P0 lane is a prompt for a human to open the original report
through the normal support process; this script intentionally has no
free text to act on.

## Usage

```bash
# Human-readable counts/medians
node scripts/beta-feedback-summary.mjs feedback.json

# Machine-readable JSON for a spreadsheet or review doc
node scripts/beta-feedback-summary.mjs feedback.json --json

# Reproducible 90-day cutoff and a stricter slice
node scripts/beta-feedback-summary.mjs feedback.jsonl \
  --today 2026-12-28 --min-slice 5
```

Example output (small sample):

```text
# Beta feedback aggregate (privacy-safe)

Generated for 2026-12-28 · retention 90 days (cutoff 2026-09-29) · minimum slice 5

## P0 SAFETY LANE · none flagged

## General feedback · 6 responses

Median rating: 4 (n=6)
Ratings: 1★ 0 · 2★ 0 · 3★ 1 · 4★ 4 · 5★ 1
Helpful: yes 5 · no 1 · no answer 0

Slices (groups with fewer than the minimum are withheld):
- platform: android n=6 median=4
- browser: chrome n=6 median=4
...

## Privacy notes

- Retention: 0 responses older than 90 days excluded.
- Fields not on the allowlist were ignored without reading their values: 0 distinct field names.
- Invalid records skipped: 0.
- No free text, chat, journal, audio, avatar or faith data is present in this summary.
```

## Tests

`scripts/beta-feedback-summary.test.mjs` runs under `npm test` and covers
the allowlist (forbidden values never appear in the output), retention
boundaries, n<5 suppression and complementary suppression, medians,
P0 separation, invalid records and the CLI.
