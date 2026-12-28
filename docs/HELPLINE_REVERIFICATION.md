# Companion helpline re-verification (#565)

Companion helpline and fixed-crisis chunks expire **90 days** after their
`last_verified` date. This replaces the earlier 180-day interval. The expiry is
implemented by `HELPLINE_STALE_AFTER_DAYS` and
`nextHelplineReverificationDue()` in `src/lib/emergencyContacts.ts`; the admin
and emergency-contact screens show the stale warning from that value.

This file is the checklist for the shipped helpline chunks. It is deliberately
boring: every number has a readable source, every date is the date the source
was actually read, and a source that cannot be read is marked blocked rather
than guessed.

## Rules

1. **999 stays first and unchanged.** It is the emergency route for police,
   fire, and ambulance. Do not move it behind any other number.
2. **Kaan Pete Roi is never labelled free or 24/7.** Current source says
   `09612-119911`, every day `3pm–3am`; it does not state a free call.
3. **Two-number LLM limit.** Companion retrieval may only route to `999` and
   `09612-119911`. The other verified numbers stay in fixed app/crisis paths and
   are never placed in an LLM prompt.
4. **One source, one date.** Update `verifiedOn` for an entry only when its
   `sourceUrl` was readable on that date and still supports the number, hours,
   and cost shown.
5. **Blocked is a status, not a reason to invent.** If the primary source is
   down at re-verification time, keep the last successfully verified value,
   mark the recheck blocked, and try again before the due date. Do not refresh
   from a mirror, social post, or listicle.
6. **Expired means hide or fix.** If a line is still unverifiable on its due
   date, remove it from the predefined list rather than keep an unsupported
   number.

## Re-verification run: 2026-12-28

All chunks below were checked on 2026-12-28 unless the status says otherwise.
Next due dates are `last_verified + 90 days`.

| Pair / chunks                                                                                   | `last_verified` | Next due   | Source                                                                                                                                               | 2026-12-28 result                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------- | --------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `help-bd-999` / `help-bd-999-en`, `help-bd-999-bn`                                              | 2026-12-28      | 2027-03-28 | [Bangladesh government emergency-call-centre listing](https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b)                  | **PASS.** Source states 24 hours and toll-free; 999 remains first.                                                                                                               |
| `help-kaan-pete-roi` / `help-kaan-pete-roi-en`, `help-kaan-pete-roi-bn`                         | 2026-12-28      | 2027-03-28 | [The Daily Star, 18 May 2024](https://www.thedailystar.net/life-living/news/suicide-prevention-helpline-kaan-pete-roi-10-years-and-counting-3612786) | **PASS with caveat.** Number `09612-119911`, daily `3pm–3am`; article does not state cost. Label says normal operator rate, not free/24-7.                                       |
| `help-moner-bondhu` / `help-moner-bondhu-en`, `help-moner-bondhu-bn`                            | 2026-12-28      | 2027-03-28 | [Moner Bondhu official website](https://monerbondhu.com/)                                                                                            | **PASS with caveat.** Number `+88 01776632344` and 24/7 help claim visible; no fee is published, so label tells callers to ask.                                                  |
| `help-shastho-batayon-16263` / `help-shastho-batayon-16263-en`, `help-shastho-batayon-16263-bn` | 2026-12-28      | 2027-03-28 | [Bangladesh government emergency-call-centre listing](https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b)                  | **PASS, corrected.** Official listing says doctor consultations and `2 taka 45 paisa per minute`; it does not state hours. Removed the unsupported “free” and “24 hours” claims. |
| `help-women-children-109` / `help-women-children-109-en`, `help-women-children-109-bn`          | 2026-12-28      | 2027-03-28 | [Bangladesh government emergency-call-centre listing](https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b)                  | **PASS.** Source states 24 hours and toll-free.                                                                                                                                  |
| `help-child-helpline-1098` / `help-child-helpline-1098-en`, `help-child-helpline-1098-bn`       | 2026-12-28      | 2027-03-28 | [Bangladesh government emergency-call-centre listing](https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b)                  | **PASS.** Source states 24-hour emergency help and toll-free.                                                                                                                    |
| `help-nimh-dhaka` / `help-nimh-dhaka-en`, `help-nimh-dhaka-bn`                                  | 2026-12-26      | 2027-03-26 | [NIMH official website](https://nimh.gov.bd/)                                                                                                        | **BLOCKED.** `nimh.gov.bd` returned HTTP 522 / did not resolve on 2026-12-28. No change; keep the 2026-12-26 verification and recheck before 2027-03-26.                         |

## Fixed safety chunks

These chunks also contain crisis copy and must be re-read when the helpline
copy changes. They are not BM25 results and are never sent to an LLM.

| Chunks                                                                             | `last_verified` | Next due   | Source                                                |
| ---------------------------------------------------------------------------------- | --------------- | ---------- | ----------------------------------------------------- |
| `safety-rules-1-en`, `safety-rules-1-bn`                                           | 2026-12-26      | 2027-03-26 | `src/data/helplines.ts#SAFETY_RULES`                  |
| `safety-rules-2-en`, `safety-rules-2-bn`                                           | 2026-12-26      | 2027-03-26 | `src/data/helplines.ts#SAFETY_RULES`                  |
| `safety-rules-3-en`, `safety-rules-3-bn`                                           | 2026-12-26      | 2027-03-26 | `src/data/helplines.ts#SAFETY_RULES`                  |
| `app-learning-audio+app-crisis-fixed-en`, `app-learning-audio+app-crisis-fixed-bn` | 2026-12-28      | 2027-03-28 | App fixed crisis copy (999 first, then Kaan Pete Roi) |

## Source evidence read on 2026-12-28

- Official emergency-call-centre listing: “This call center remains open 24
  hours a day. 999 is a toll-free number; callers do not have to pay to call
  it.”
- Same listing for 16263: “a call rate of 2 Taka 45 Paisa per minute will
  apply.” The listing gives no opening hours.
- Same listing for 109: “24 hours a day … (toll-free).”
- Same listing for 1098: “24-hour emergency assistance … toll-free.”
- Daily Star for Kaan Pete Roi: “available at 09612-119911, 3pm - 3am every
  day.” The article contains no free-call claim.
- Moner Bondhu homepage: “Helpline: +88 01776632344” and “24/7 Help
  Round-the-clock mental health support through our helpline”. No price is
  listed.
- NIMH: HTTP 522 / no response. Last readable verification remains
  2026-12-26.

## After changing a helpline

1. Update only the affected entry's `verifiedOn` (and hours/cost/source if the
   source changed) in `src/data/helplines.ts`.
2. Run `node scripts/build-companion-corpus.mjs` so the paired EN/BN chunks
   carry the same `last_verified` date.
3. Run `npm test`, `npm run lint`, and `npm run build`.
4. Re-read this table and move the next due date forward by 90 days.
5. If the change affects visible copy, check that exactly one visible `tel:999`
   remains in companion crisis states and that EN is default with BN `আপনি`.
