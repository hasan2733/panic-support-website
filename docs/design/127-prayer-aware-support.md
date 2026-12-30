# Design proposal (#127): prayer-aware gentle routine support (opt-in only)

Status: **DESIGN PROPOSAL — awaiting maintainer approval. No code, no content
approved, no implementation until the maintainer approves this design**
(acceptance criterion 5 of #127).

Reconciled against the live issue on 2026-12-29 (maintainer sweep). The
earlier draft of this note was written from a recorded summary; this version
answers the issue's questions directly and maps each acceptance criterion.

Revision 2026-12-30 (maintainer-requested design pass, still no code):
grounded in the current faith code (`FaithChooser`, `IslamicComfortContext`,
`lib/faithChoice.ts` — self-select only, account-scoped, AES-GCM encrypted at
rest, never synced, never inferred), and the calculation research in
"Calculation research (2026-12-30)" below, which narrows the open method/
library/location decisions to a concrete recommendation for approval.

## Scope — read first

This is for practicing Muslim users who explicitly opt in. Prayer features are
never added for all users by default, and the app never assumes or infers a
user's religion. Choosing the Islam path in Faith Corner does **not** enable
prayer support; it needs a second, separate opt-in.

## Current state

Faith Corner already provides a separate optional tab with verified Qur'an/dua
content kept apart from general notes, hourly timed reflections
(`src/lib/timedQuotes.ts`, AlQuran Cloud + offline fallback), and an opt-in,
local-only, off-by-default check-in reminder (`src/hooks/useCheckInReminder.ts`,
open-tab only). Since #350 the faith path itself is a neutral self-select
chooser (`src/components/FaithChooser.tsx`, Islam/Hinduism/Christianity/
secular, nothing pre-selected); the choice is account-scoped, AES-GCM
encrypted at rest, local-only, never synced and never inferred
(`src/lib/faithChoice.ts`, `src/context/IslamicComfortContext.tsx`). Faith
content is never sent to the companion LLM. Routine reminders already have a
no-guilt pattern to reuse (`src/lib/routineSchedule.ts`: dedup ledger,
timezone/clock-jump handling, calm missed-reminder summary with no
guilt/streak/scoring). There are **no prayer times, no calculation
method/madhab setting, and no prayer-aware routine** today, and no
prayer-calculation dependency in `package.json`. CSP allows
`api.alquran.cloud` only. Adjacent pieces (Faith Corner, the opt-in dhikr
counter from #126) are not this feature.

## Answers to the issue's questions

### Show prayer times, or attach a routine to the user's own schedule?

Recommendation: **both, in stages, display first.**

1. Phase 1 (display only): next prayer + today's times inside Faith Corner
   only, for opted-in users. No reminders, no routine suggestions yet.
2. Phase 2 (routine attach): let the user attach one gentle calming routine
   (e.g. breathing, a short dhikr, a quiet sit) to a prayer they choose. The
   app suggests; it never tracks whether the prayer or the routine happened.
3. Phase 3 (reminders, only if separately approved): reuse the existing
   opt-in reminder pattern, state open-tab limits honestly, suppress entirely
   during Panic Mode.

Nothing prayer-related appears on Dashboard, in general motivational content,
in the companion, in community, or in the panic/emergency flow. A prayer
countdown or reminder must never displace, delay, overlay, or duplicate the
crisis route: exactly one visible `tel:999`, first, and Kaan Pete Roi stays
`09612-119911`, daily 3pm–3am, not 24/7 and not free, wherever helplines are
repeated.

### Calculation method, location source, privacy, accuracy

| Option | How | Trade-offs |
|---|---|---|
| A. On-device calculation library | Bundle a maintained prayer-calculation library (verify licence/maintenance before adopting); user picks a city or enters coordinates once, stored locally only | Works offline, no API/CSP change, no location leaves device; bundle size (lazy-load with Faith Corner); accuracy depends on chosen method |
| B. Prayer-times API (e.g. Aladhan-style) | Fetch by city/coordinates; add host to CSP `connect-src` | No bundle cost; sends location/city to a third party, needs privacy disclosure, offline fallback, and API reliability/terms check |
| C. Manual times | User enters their mosque's five times; app only displays/uses those | Most locally accurate and private; highest user effort; times drift across the year unless re-entered |

Recommendation: **A with manual override (C)**, city-level input preferred over
GPS. If GPS is offered at all, round coordinates before storage and never sync
them to Firestore. Avoid B unless bundle size proves prohibitive — location
privacy matters more here than convenience. An even lower-risk Phase 1 is
manual times only (C), avoiding a new dependency and calculation-accuracy
responsibility entirely.

Accuracy limits, stated in the UI, not buried: calculated times are labelled
"Calculated times may differ from your local mosque — follow your local
timetable." The calculation-method default (e.g. Muslim World League, Karachi,
ISNA) and the Asr madhab setting (Hanafi/Shafi'i, with a plain-language
explanation) are religious-accuracy decisions for the maintainer and a
qualified reviewer, not defaults a coder picks.

#### Calculation research (2026-12-30) — concrete recommendation

**Method default for Bangladesh: Karachi + Hanafi Asr.** The University of
Islamic Sciences, Karachi method (Fajr and Isha at 18° sun depression) with
the Hanafi Asr shadow ratio (twice object length plus noon shadow) is the
convention Bangladeshi mosques and the Islamic Foundation Bangladesh follow;
it is the standard across Bangladesh, Pakistan and India. Hanafi Asr is
materially later than the Shafi'i/standard Asr (roughly 45–80 minutes in
Dhaka depending on season), so defaulting to a library's Shafi'i default
would be visibly wrong for most Bangladeshi users — the madhab must be an
explicit, plainly explained setting, defaulting to Hanafi only inside this
opt-in, with Shafi'i one tap away. Offer Muslim World League (18°/17°) and
ISNA/North America (15°/15°) as alternatives for users abroad; do not offer
a long method list — three explained choices beat twelve unexplained ones.

**Library: `adhan` (batoulapps/adhan-js), MIT, if calculation is approved.**
Well-tested, TypeScript declarations included, no runtime dependencies,
ESM+CJS, astronomical equations from Meeus's *Astronomical Algorithms*,
pre-populated `CalculationMethod.Karachi()` and `Madhab.Hanafi`, per-prayer
minute adjustments supported. Lazy-load it with the Faith Corner chunk so
opted-out users download nothing; measure the gzip delta against the bundle
budget at implementation time and report it in the PR (do not assume a size
from marketing pages). Vendoring a small astronomical routine instead was
considered and rejected: prayer-time correctness is exactly where a tested
library earns its keep, and hand-rolled solar math is a silent-error risk.
An API (option B, e.g. Aladhan) stays rejected: it would send city/
coordinates to a third party, need a CSP change, and break offline — all
cost, no benefit, since on-device calculation is free and private.

**Location input: coarse city/district picker, no GPS in v1.** Ship a small
built-in list of Bangladeshi district headquarters (name EN/BN + rounded
coordinates, ~2 decimal places ≈ 1 km — plenty for prayer times, useless
for tracking) plus a short list of common diaspora cities only if the
maintainer wants them. The picked city is stored local-only, account-scoped
and encrypted like `faithChoice`; coordinates never leave the device and
are never synced, exported or logged. Manual mosque times (option C)
remain available as an override for any single prayer or all five, and a
per-prayer minute adjustment (±15) lets users match their mosque's
precaution minutes — Islamic Foundation timetables have historically added
a few precautionary minutes (e.g. sehri ending early, iftar a little late),
and district-edge conventions can differ from a city-centre calculation by
1–3 minutes. That gap is normal, is stated in the accuracy note, and is
exactly what the adjustment is for; the app never claims its calculated
time overrides the local mosque.

**What not to build** (explicit, beyond the no-guilt rules below): no
streaks/scores/leaderboards, no missed-prayer state or history, no
congregation/jamaat-time scraping, no qibla compass in v1 (needs precise
location + sensors for marginal value here), no Hijri-calendar content
beyond possibly a date line if separately approved, no fatwa/ruling
content, no "prayer improves anxiety" or any medical claim, no Ramadan
fasting tracker inside this feature (separate design, separate approval),
and no adhan audio autoplay ever.

Sources (accessed 2026-12-30): adhan-js methods and licence —
<https://github.com/batoulapps/adhan-js/blob/develop/METHODS.md>,
<https://github.com/batoulapps/adhan-js>; Karachi/Hanafi convention in
Bangladesh and Islamic Foundation practice —
<https://bdrate.fyi/en/guides/prayer-times-explained>,
<https://ezanim.app/prayer-times/bangladesh>,
<https://www.rijaalalfajr.com/prayer-times/methods/>. These are calculation
references, not religious authorities; the maintainer/qualified reviewer
still owns the method decision.

Location/privacy handling, explicit:

- No precise location is stored or shared by default; city-level or manual
  times are the default inputs.
- Prayer settings (including the opt-in itself, which reveals religion — a
  sensitive attribute) are stored local-only, account-scoped like
  `faithChoice`, and excluded from Firestore sync, export/admin views,
  analytics, logs, beta-feedback aggregates, companion prompts, and
  lock-screen notification text.
- Registered for wipe/logout/account-switch cleanup like `faithChoice`;
  corrupt stored values mean "off", never a guessed default.
- One-tap off deletes all stored prayer settings and location.

### Gentle, optional reminders — no guilt

- Off by default; each reminder is separately opt-in, per prayer, with a
  user-chosen offset. No reminder is armed by opting into display.
- No streaks, scores, missed-prayer tracking, or "you missed" state anywhere —
  the app does not record whether a prayer happened.
- Reminder copy is an invitation, never an obligation or a ruling (see draft
  wording below). No fatwa/religious-ruling content.
- **No medical claims**: prayer support is never presented as treating,
  preventing, or improving panic, anxiety, or any condition, and never as a
  substitute for care or for the crisis route.
- Suppressed entirely during Panic Mode; honest "open tab only" limits if the
  existing reminder pattern is reused.

### Respectful Bangla/English wording (draft — needs native + qualified review)

Language follows the existing app choice (English default, Bangla via
Settings). Opting into a Muslim feature must never auto-switch the language —
that would conflate religion, language, and nationality.

| Surface | English (draft) | Bangla (draft) |
|---|---|---|
| Opt-in title | Prayer times (optional) | নামাজের সময় (ঐচ্ছিক) |
| Opt-in explanation | Only if you want it. Times are calculated on this device and stay on this device. You can turn this off any time, and turning it off deletes these settings. | আপনি চাইলে তবেই। সময় এই ডিভাইসেই হিসাব করা হয় এবং এই ডিভাইসেই থাকে। যেকোনো সময় বন্ধ করতে পারবেন, বন্ধ করলে এই সেটিংস মুছে যাবে। |
| Accuracy note | Calculated times may differ from your local mosque — follow your local timetable. | হিসাব করা সময় আপনার এলাকার মসজিদের সময়ের সঙ্গে নাও মিলতে পারে — আপনার মসজিদের সময়সূচি অনুসরণ করুন। |
| Next prayer | Next: Maghrib at 5:42 pm | পরবর্তী: মাগরিব, বিকেল ৫:৪২ |
| Routine attach | Attach a calming routine to a prayer, if you'd like. | চাইলে কোনো নামাজের সঙ্গে একটি শান্ত রুটিন যোগ করতে পারেন। |
| Reminder | Maghrib is near. Take a quiet moment if you wish. | মাগরিবের সময় কাছাকাছি। চাইলে একটু শান্ত সময় নিতে পারেন। |
| Turn off | Turn off and delete prayer settings | বন্ধ করুন এবং নামাজের সেটিংস মুছে ফেলুন |

Deliberately absent: "missed", "streak", "don't forget", "you should",
obligation or reward/punishment framing, and any health benefit claim.
Any dua or religious text needs the same verified-source bar as existing
Faith Corner content.

## Opt-in flow (described, not built)

1. Default: off for guest and signed-in users. Opted-out users see no prayer
   UI anywhere, including Settings beyond the Faith Corner entry they already
   chose to open.
2. Entry point: inside the Islam path of Faith Corner only, a clearly
   optional card using the draft wording above. Choosing Islam alone changes
   nothing.
3. Setup: city picker or manual times (per approved option), method/madhab
   only if calculation is approved, each explained in plain language.
4. Display: Faith Corner only. No Dashboard card, no companion/community
   surface, no badge or profile field.
5. Off: one tap, deletes stored prayer settings/location, returns to the
   exact opted-out state. Account switch/logout/wipe clears it like
   `faithChoice`.

## Principles (non-negotiable)

- Off by default; explicit opt-in; one-tap off that deletes stored settings.
- Never shown to users who did not opt in; never mixed into general
  motivational content, panic flow, or emergency flow.
- Gentle, non-guilt language. No streaks, scores, missed-prayer tracking, or
  religious ruling/fatwa content. No medical claims.
- No precise location stored or sent anywhere by default.
- Verified sources only for any religious text.

## Acceptance-criteria mapping (#127)

- [x] Opt-in flow and default-off behaviour are described (above).
- [x] Location/privacy handling is explicit; no precise location stored or
  shared unnecessarily.
- [x] Accuracy limits and calculation-method choices are documented.
- [x] No medical claims and no religious-pressure language (draft wording
  above, pending native + qualified review).
- [ ] **Maintainer approves the design before implementation begins** — this
  is the remaining step. #127 stays open until then.

## Decisions the maintainer must make

Narrowed by the 2026-12-30 research; each has a recommendation, approval is
still the maintainer's (with a qualified reviewer for 3):

1. Scope staging: display only first (recommended), then routine attach,
   reminders last and separately approved?
2. Prayer-time source: on-device `adhan` calculation + manual override
   (recommended), manual times only, or API (not recommended — location
   leaves the device)?
3. Method default Karachi 18°/18° + Hanafi Asr, alternatives MWL and ISNA,
   Shafi'i Asr one tap away (recommended for Bangladesh) — confirm.
4. Location model: coarse district/city picker, no GPS in v1, local-only
   encrypted storage, never synced/exported (recommended) — confirm, and
   whether diaspora cities are in the v1 list.
5. Content: who writes/reviews routine suggestions and the EN/BN wording;
   source-verification process for any dua/text.
6. Reminder timing offsets and copy, if reminders are ever in scope; quiet
   behaviour during Panic Mode (recommend: suppress entirely).

## Implementation sketch (only after approval — not part of this proposal)

- New `src/lib/prayerSettings.ts`: separate opt-in, default off,
  account-scoped local storage, corrupt = off, off deletes settings; pure
  next-prayer helpers (calculation in `src/lib/prayerTimes.ts` only if a
  library is approved, lazy-loaded with Faith Corner).
- New `src/components/PrayerRoutineCard.tsx`, mounted only under the Islam
  path in `src/components/FaithCorner.tsx` for opted-in users.
- Register the store in `src/lib/dataStores.ts` for delete-all/logout
  cleanup, with location excluded from export (store city/manual times only,
  or split exportable preferences from non-exportable location).
- Reuse patterns: `src/lib/faithChoice.ts`, `src/hooks/useCheckInReminder.ts`.
  Do not reuse synced routine storage for prayer location/settings.
- Tests: default-off and opted-out invisibility (guest + signed-in, EN/BN,
  360/390px), separate opt-in not implied by faith choice, off deletes
  storage, account-scope isolation, manual-override and next-prayer rollover,
  reference city/date fixtures and Hanafi/Shafi'i Asr difference if
  calculating, exactly-one-`tel:999`-first crisis regression, Kaan wording
  exact (3pm–3am, not 24/7/free), no Bangla auto-switch on opt-in,
  `check:i18n` parity, bundle check if a library is added.
