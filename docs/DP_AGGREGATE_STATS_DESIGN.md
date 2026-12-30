# Differential-privacy aggregate statistics — design (#450)

Status: **design only, 2026-12-30, base `main` `8dd36d8`. No collection
code, no prototype, no flag.** Nothing in this document is shipped.
Collection code may only be written after a maintainer approves this
design (or an amended version) on issue #450.

Headline recommendation: **do not build this yet.** With the constraint
that no per-user row ever leaves the device, the only honest mechanism
on the free tier is local differential privacy, and at this app's
likely opt-in cohort size local DP noise swamps the signal (§5). The
design below is the smallest version that would be defensible if the
cohort grows, plus the gates that must pass before any code.

Crisis facts are untouched by this design: 999 first, free, 24 hours;
Kaan Pete Roi 09612-119911, daily 3pm–3am, not free, not 24/7.
Statistics must never count crisis behaviour (§3), so this feature can
never hide, move, or instrument the emergency path.

## 1. Principles (non-negotiable)

1. **Off by default, explicit opt-in only.** No pre-ticked box, no
   bundled consent with sign-up, sync, or community. Declining has no
   penalty, no nagging, no re-prompt for at least 12 months, and the
   decline is stored only on-device.
2. **Guest mode collects nothing.** No counters, no budget store, no
   contribution. The opt-in control is not even shown to guests; it
   appears only in Settings for signed-in users. (Participation itself
   is sensitive in a panic-support app; tying it to an account the
   user already chose to create is the lesser exposure, and it gives
   the free-tier write path an auth gate against drive-by spam, §6.)
3. **No per-user row leaves the device.** Noise is added on-device
   before anything is sent (local DP). The server only ever receives
   an already-noisy number and only ever stores sums.
4. **Coarse counts only.** §3 is an allowlist; anything not listed is
   never counted. Never journal text, episode notes, free text,
   precise timestamps, location, faith/prayer choice, companion
   choice, diagnosis-adjacent signals, or crisis/helpline use.
5. **Budgeted, and the budget is real.** Every contribution spends
   from a finite on-device privacy budget; when it is exhausted,
   contributions stop permanently (§5.4). The budget never silently
   resets.
6. **Honest withdrawal.** Withdrawing stops the future; it cannot
   claw back a noisy aggregate already contributed, and the consent
   copy says so before opt-in, not after (§8).
7. **Free tier only.** No paid analytics, no Blaze, no Cloud
   Functions. If a step needs one, the design stops and a free
   alternative is proposed on the issue first.
8. **No diagnosis or treatment claims** in copy, docs, or any future
   code. These statistics describe feature use, never health state.

## 2. Consent and withdrawal UX

### 2.1 Where and how

- Settings → Privacy → "Anonymous usage counts" (signed-in only).
- One screen, plain language, what is counted listed by name, what is
  never counted listed by name, the epoch rhythm, the budget in plain
  words ("about N contributions, then it stops by itself"), and the
  withdrawal honesty line — all before the toggle, not behind a link.
- Toggle on = opt-in recorded on-device with the consent-copy version.
  If the copy ever materially changes (new statistic, larger epsilon,
  new recipient), contributions pause until the user re-consents to
  the new version. Silence is never consent.
- One-tap withdraw on the same screen, no confirmation dark pattern,
  no "are you sure, you'll hurt the app" copy. Withdrawal deletes
  local counters immediately (§8).
- A "what would be sent" preview: the exact noisy payload shape with
  example numbers, so consent is informed, not vibes.

### 2.2 Consent copy sketch (EN)

> **Anonymous usage counts (off unless you turn this on)**
>
> If you turn this on, once a month the app sends **one noisy number**
> — for example, whether you used the breathing tool at least once —
> with random noise added on your phone before it is sent, so the
> number cannot show what you personally did. We only ever see totals
> across many people.
>
> Never sent: anything you write, journal or episode notes, times,
> location, faith choices, or whether you used emergency help.
>
> This happens at most **[N] times in total**, then it stops by
> itself. You can turn it off at any time; turning it off stops
> future counts and deletes the counters on this device. **Counts
> already sent cannot be taken back** — they were added to a total
> with noise, and there is no record of yours to delete. That is the
> same property that protects you.
>
> Saying no changes nothing about the app.

### 2.3 Consent copy sketch (BN, আপনি register — native review required)

> **বেনামি ব্যবহারের হিসাব (আপনি চালু না করলে বন্ধ থাকবে)**
>
> আপনি চালু করলে মাসে একবার অ্যাপটি **একটি নয়েজ-যুক্ত সংখ্যা**
> পাঠাবে — যেমন, আপনি অন্তত একবার শ্বাস-প্রশ্বাসের টুলটি ব্যবহার
> করেছেন কি না — পাঠানোর আগেই আপনার ফোনে এলোমেলো নয়েজ যোগ করা
> হবে, যাতে সংখ্যাটি থেকে আপনার ব্যক্তিগত আচরণ বোঝা না যায়। আমরা
> শুধু অনেক মানুষের মোট হিসাব দেখতে পাই।
>
> কখনোই পাঠানো হয় না: আপনার লেখা কোনো কিছু, জার্নাল বা এপিসোডের
> নোট, সময়, অবস্থান, ধর্মীয় পছন্দ, কিংবা আপনি জরুরি সাহায্য
> নিয়েছেন কি না।
>
> এটি সর্বোচ্চ **[N] বার** হবে, তারপর নিজে থেকেই বন্ধ হয়ে যাবে।
> আপনি যেকোনো সময় বন্ধ করতে পারবেন; বন্ধ করলে ভবিষ্যতের হিসাব
> থামবে এবং এই ডিভাইসের কাউন্টার মুছে যাবে। **ইতিমধ্যে পাঠানো
> হিসাব ফেরত নেওয়া যাবে না** — সেগুলো নয়েজসহ একটি মোটের সঙ্গে
> যোগ হয়ে গেছে, এবং মুছে ফেলার মতো আপনার কোনো রেকর্ডই নেই। এই
> বৈশিষ্ট্যটিই আপনাকে সুরক্ষা দেয়।
>
> না বললে অ্যাপের কোনো কিছুই বদলাবে না।

Bangla digits are used wherever numbers are shown in Bangla mode, per
existing app convention. Roman Bangla mode reuses the Bangla copy
through the existing romanisation path; no separate consent text.

## 3. What is counted — allowlist

One statistic per epoch (§5.3 explains why only one). Candidate
allowlist, each a single clipped binary per user per epoch
("used at least once this month": 0/1, never a count of sessions):

| Statistic | Why it helps | Sensitivity |
|---|---|---|
| Breathing tool used ≥1× | Prioritise calm-tool work | Δ = 1 |
| Grounding tool used ≥1× | Same | Δ = 1 |
| Learn chapter completed ≥1× | Content investment | Δ = 1 |
| Journal opened ≥1× (never content) | Feature reach | Δ = 1 |
| Companion opened ≥1× | Beta prioritisation | Δ = 1 |
| UI language (en/bn/roman) | Translation investment | Δ = 1 per category |

Explicitly **never** counted, even though they would be "useful":

- Panic Mode entries, 999 taps, helpline taps, crisis-screen views.
  Counting crisis behaviour could deter help-seeking and is the most
  sensitive signal in the app. No epsilon makes this acceptable.
- Episode counts, check-in values, mood/sleep values, exposure steps.
- Faith Corner use, prayer settings, companion character choice.
- Session counts, durations, time-of-day, streaks, retention.
- Anything cross-tabulated (language × tool, platform × tool).
  One dimension per epoch, ever. Cross-tabs are how small cells and
  differencing attacks are born (§7).

Clipping rule: the on-device counter for the epoch's statistic is
clipped to {0, 1} before noise. A user who breathes 200 times and a
user who breathes once contribute identically; that is what bounds
sensitivity at Δ = 1 and stops heavy users dominating the estimate.

## 4. On-device data

- Counters live in the existing encrypted local-store registry
  (AES-GCM at rest, same as other private stores), one small record:
  consent version, budget spent, current epoch id, current clipped
  counter. No history of past epochs is kept on-device after a
  contribution is sent.
- The record is registered for export/wipe/sign-out like every other
  store: sign-out and account deletion wipe it; "delete my data"
  wipes it; withdrawal wipes the counter and keeps only the fact of
  withdrawal (so the app does not re-nag), which itself is wiped on
  sign-out.
- Guest mode creates none of this (§1.2). Switching from guest to
  signed-in does not retroactively count guest activity.

## 5. Privacy mechanism

### 5.1 Local DP, Laplace, pure ε-DP (δ = 0)

Noise is added on-device (local DP) because §1.3 forbids a per-user
row leaving the device, which rules out central DP (a trusted server
seeing true values and noising once) and, on the free tier, shuffle
DP / secure aggregation (Spark has no Cloud Functions to shuffle or
aggregate; Firestore cannot do it). §5.5 prices that constraint
honestly.

For a clipped binary with sensitivity Δ = 1, the Laplace mechanism
adds noise `Lap(b)` with scale `b = Δ/ε`. It gives pure ε-DP
(δ = 0): for any two possible true values, the probability of any
output changes by at most a factor `e^ε`.

Gaussian noise is **not** recommended for v1: it only gives
(ε, δ)-DP with δ > 0, and for a single low-dimensional binary it is
strictly worse — at ε = 0.5, δ = 10⁻⁶, the Gaussian σ ≈ 10.7 versus
Laplace scale b = 2 (sd ≈ 2.83). Gaussian/zCDP earns its keep for
high-dimensional vectors and many compositions; §5.3 avoids both by
asking one question per epoch. If a future version ever contributes
a vector, revisit with zCDP accounting and δ ≪ 1/N stated in the
consent copy.

Randomised response (flip the bit with probability 1/(e^ε + 1)) is
the other pure-ε option for a binary and is easier to explain
("sometimes the app reports the opposite"), but at ε = 0.5 it flips
≈ 37.8% of answers and its estimator variance is comparable to
Laplace while producing a payload that looks like a real answer —
worse for maintainer trust and debugging. Laplace on a clipped
binary, rounded only at publication, is preferred.

### 5.2 Epsilon choice

- **ε_epoch = 0.5** per monthly contribution. This is deliberately
  conservative for a mental-health app: published local-DP
  deployments have used ε of 2–8 per collection, which this design
  rejects as too weak for this context.
- **ε_lifetime = 2.0**, i.e. at most 4 monthly contributions per
  user, ever, under one consent. Basic composition: total privacy
  loss is the sum, so 4 × 0.5 = 2.0. (Advanced composition would
  allow slightly more epochs for the same total; not worth the
  explanatory cost in consent copy.)
- When the budget is exhausted, contributions stop and the Settings
  screen says so plainly. There is no silent annual reset: resetting
  a budget is composition across years and would make the lifetime
  claim false. A future maintainer who wants more epochs must ask
  for fresh consent that discloses the cumulative total spent so
  far. The recommended answer to "we want more data" is a bigger
  cohort, not a bigger epsilon.

### 5.3 One question per epoch

If all k allowlisted statistics were contributed each epoch, basic
composition splits ε_epoch across them: at k = 6, ε_i ≈ 0.083 each,
Laplace scale b = 12 per user, aggregate noise sd ≈ 17·√N — useless
at any plausible cohort. Instead each epoch asks **exactly one**
statistic, rotating through the allowlist, announced in advance in
Settings ("this month: breathing tool"). Rotation also caps
differencing surface (§7): consecutive epochs measure different
things.

### 5.4 Budget tracking on-device

- Stored with the counter (§4): `budgetSpent`, incremented by
  ε_epoch **before** the contribution is sent, so a crash or a
  killed app mid-send can lose a contribution but can never
  double-spend. A failed send is not retried with fresh noise —
  re-noising the same true value and sending both is composition
  the budget did not account for. One epoch, one noisy value, sent
  at most once; if it does not land, that epoch is simply missing.
- The budget is per-device because enforcing it server-side would
  require storing a participation record keyed by uid — itself a
  sensitive fact ("this account contributes statistics"). Honest
  limit, stated here and in review: a user who wipes app data or
  uses two devices resets their own budget. That weakens the
  guarantee for that user by their own action; it does not expose
  anyone else. The alternative (server-side budget) is a maintainer
  decision (§10), not a silent default.
- Contribution timing is jittered: sent at a random point in the
  last week of the epoch, only while the app is already open for
  the user's own reasons. No background wake-ups, no exact
  timestamps in the payload — the epoch id (`2027-03`) is the finest
  time granularity that ever leaves the device.

### 5.5 Utility — the honest arithmetic

Per-user Laplace noise at ε = 0.5: b = 2, sd ≈ 2.83. Aggregated over
N contributors, noise sd ≈ 2.83·√N, so the standard error of the
estimated proportion is ≈ 2.83/√N:

| Contributors N | SE of proportion | Verdict |
|---|---|---|
| 100 | ±28 pp | Noise. Publish nothing. |
| 500 | ±13 pp | Directional at best. |
| 1,000 | ±9 pp | Coarse trend only. |
| 10,000 | ±2.8 pp | Genuinely useful. |

For contrast, central DP (forbidden by §1.3) would add b = 2 noise
**once** to the total: sd ≈ 2.83 regardless of N. That gap is the
price of "no per-user row leaves the device", and it is why the
headline recommendation is **not yet**: until the signed-in opt-in
cohort is plausibly ≥ 1,000 (and ideally ≥ 10,000), this feature
spends users' privacy budget to produce numbers nobody should act
on. Spending budget on useless statistics is not a neutral act.

## 6. Aggregation path on the free tier

Constraints: Firebase Spark only — Firestore + Auth + Hosting, no
Cloud Functions, no paid analytics, no Blaze.

Proposed path, if built:

1. The client sends one noisy value for the epoch. Firestore rules
   accept it **only** as an increment to a single aggregate document
   per epoch (`dpAggregates/{epoch}`: `noisySum`, `contributors`),
   with the delta validated to a plausible Laplace range
   (e.g. |delta| ≤ 20; values outside are rejected, which truncates
   the noise tail — the truncation must be accounted for in the
   estimator and disclosed in the design review, since naive
   truncation biases small sums).
2. **No contribution document is stored.** There is no per-user row
   to read, leak, subpoena, or delete — only the running sum. Rules
   deny reads of the aggregate to everyone except admin, and deny
   all updates except the bounded increment; no client can set,
   decrement, or delete.
3. Auth is required to write (guest mode collects nothing, §1.2),
   but the uid is **not stored** with the increment. Honest limit:
   Firebase/Google necessarily sees the authenticated request, IP,
   and timing at the platform layer. DP protects the payload; it
   does not make the network request anonymous, and the consent copy
   must not claim otherwise.
4. One contribution per user per epoch cannot be enforced by rules
   without storing who contributed. Options: (a) accept it —
   duplicates are an integrity problem, not a privacy one, and the
   on-device budget stops honest clients; (b) a per-epoch
   participation marker keyed by a salted hash of uid, deleted after
   the epoch — reintroduces a participation record. Recommendation:
   (a), with (b) as an explicit maintainer decision (§10).
5. Publication is a manual, reviewed step after the epoch closes:
   admin reads the aggregate, applies suppression (§6.1), and
   publishes a snapshot (e.g. in release notes or a docs file). The
   live aggregate is never publicly readable, so nobody can watch
   increments land in real time and difference them against a known
   person's app use.

Integrity honesty: DP protects privacy, not truth. A malicious
client can increment garbage within the validated range, and rules
cannot verify that noise was honestly added. At small N this can
skew results; that is another reason publication requires the
cohort threshold below and a human sanity check. Do not present
these numbers as precise measurements anywhere.

### 6.1 Small-cohort suppression

The beta-feedback rule (`MIN_SLICE = 5`, docs/BETA_FEEDBACK_AGGREGATE.md)
is far too small here. For DP statistics:

- **Publish nothing unless contributors ≥ 500** for that epoch
  (maintainer may raise; never lower without re-review). Below that,
  the epoch is reported as "not enough contributors to publish",
  and the aggregate is deleted after review rather than kept.
- The threshold test itself must not leak: deciding suppression on
  the true contributor count reveals one bit about that count.
  Use the noisy contributor count (contributing "1" is itself part
  of the same ε_epoch spend — split ε_epoch between the statistic
  and the count, e.g. 0.4/0.1, and redo §5.5 arithmetic at review)
  or a propose-test-release threshold with its own budget slice.
  The exact split is a review decision (§10); publishing on a
  true-count threshold without accounting is not acceptable.
- One dimension only (§3), so there are no small cross-tab cells.
  If a categorical statistic (language) is ever published, every
  category must independently clear the threshold, with
  complementary suppression (withhold the smallest published
  category too) so a suppressed category cannot be recovered by
  subtraction — same rule as the beta-feedback aggregate.
- Published figures are rounded (whole percents), always shown with
  the noise interval ("≈ 40% ± 9 pp, n ≈ 1,000, ε = 0.5"), never as
  exact counts.

## 7. Threat model

Attacker assumed to have: the full published aggregate history, any
auxiliary knowledge about a target (e.g. "she told me she started
using the app in March"), and possibly a malicious client. A
stronger variant also has read access to the live Firestore aggregate
(compromised admin, rules mistake).

What they **cannot** learn, if the design holds:

- Whether a specific person contributed, or their true 0/1, beyond
  the ε bound: any output is at most e^0.5 ≈ 1.65× more likely
  under one true value than the other, per epoch, e^2 ≈ 7.4× over
  the whole lifetime budget. That lifetime factor is exactly why
  the budget is finite and small.
- Anything about journal/episode content, crisis behaviour, faith,
  timing, or location: never counted, so no epsilon spent on them.
- A per-user record: none exists server-side to breach.

What they **can** still learn or do — stated plainly:

- **Population facts.** DP allows learning that "≈40% of opt-in
  users used breathing". That is the point of the feature. If a
  population fact itself would be harmful (it should not be, given
  the §3 allowlist), the statistic must not be collected.
- **Differencing across epochs.** Comparing epoch totals before and
  after a known person joins/leaves is bounded by the same ε per
  contribution, but only if epochs measure the same statistic and
  cohorts are stable does differencing even get traction; rotation
  (§5.3) and the ≥500 threshold blunt it further. Differencing
  *within* an epoch is prevented by never exposing the live
  aggregate (§6.5); if live reads ever leak, real-time increments
  plus timing jitter are the only defence, which is weak — treat
  aggregate read access as a security-critical rule.
- **Participation inference at the platform layer.** Google/Firebase
  sees authenticated writes; a network observer sees traffic to
  Firebase. DP does not address this (§6.3). Jittered timing inside
  normal app use reduces, not eliminates, correlation.
- **Sybil / poisoning.** Fake accounts can bias sums (§6 integrity).
  Privacy of real users is unaffected; utility is. Auth-gating and
  the contributor threshold raise the cost; nothing on Spark
  eliminates it.
- **Budget reset by the user themselves** (§5.4): reinstalling
  resets the on-device budget. Self-inflicted, disclosed, and not
  a risk to others.
- **Opt-in cohort bias.** Contributors are signed-in users who
  consented — not representative of guests or of all users.
  Published figures must say "of opt-in signed-in users" and must
  never be generalised to "our users" in copy or decisions.

## 8. Withdrawal and deletion semantics

- Withdraw (one tap, §2.1): local counter and consent record deleted
  immediately; no further contributions; no re-prompt for 12 months.
  The privacy budget already spent is **not refunded** — if the user
  later re-opts-in, the spent total is disclosed and the remaining
  budget is what is left of ε_lifetime, because composition does
  not care that consent lapsed in between. (Storing "budget spent"
  after withdrawal is the one retained fact, kept on-device only,
  wiped on sign-out/wipe; if even that is unacceptable, re-opt-in
  after withdrawal must be refused instead — maintainer decision,
  §10.)
- Already-contributed noisy values **cannot be deleted**: there is
  no per-user row, and subtracting a remembered contribution from a
  published total would itself leak information. The consent copy
  says this before opt-in (§2.2/§2.3). This is honest, and it is
  also the protection working as intended.
- Account deletion / sign-out / data wipe: local DP record wiped
  with everything else (§4). Server-side there is nothing keyed to
  the account to delete.
- Epoch aggregates below the publication threshold are deleted after
  review (§6.1). Published snapshots are kept with their ε, N, and
  interval annotation; they are population facts (§7).

## 9. What would have to be true before building

All of these, not some:

1. Maintainer approves this design (or amended ε/budget/allowlist)
   on #450.
2. Plausible signed-in opt-in cohort ≥ 1,000, evidenced without
   collecting anything new (e.g. existing signed-in counts the
   maintainer already sees). Below that, §5.5 says the numbers are
   not worth the budget.
3. Firestore rules for the bounded-increment aggregate reviewed and
   tested (emulator tests: no read, no set/decrement/delete, delta
   bounds, auth required, guest rejected), published by the account
   that owns Firebase rules.
4. Consent copy native-reviewed (BN আপনি), including the withdrawal
   honesty line and the platform-layer limit (§6.3) in plain words.
5. Estimator + truncation + suppression-threshold accounting
   (§6.1) written down with the ε split, and unit tests proving
   budget depletion stops contributions, double-send is impossible,
   and guest mode creates no record.
6. 999/Kaan surfaces untouched and verified unchanged; no crisis
   instrumentation anywhere in the diff.

## 10. Maintainer decisions

1. **Build at all, and when?** Recommendation: not until cohort
   gate (§9.2) plausibly passes.
2. ε_epoch = 0.5 and ε_lifetime = 2.0 (4 epochs) — accept, tighten,
   or reject? Recommendation: accept as ceiling, never raise
   without fresh consent design.
3. Allowlist (§3) — any statistic to add/remove? Crisis/faith/
   episode counting stays forbidden regardless.
4. Publication threshold ≥ 500 contributors — accept or raise?
5. ε split for the noisy contributor count / suppression test
   (§6.1).
6. Duplicate-contribution posture: accept (a) or participation
   markers (b) (§6.4)?
7. Budget-after-withdrawal: retain spent total on-device, or refuse
   re-opt-in after withdrawal (§8)?
8. Server-side budget enforcement (participation record) vs
   on-device only (§5.4)? Recommendation: on-device only.

## 11. Overlap check

- `docs/BETA_FEEDBACK_AGGREGATE.md` (#560): summarises already-
  collected beta feedback locally with n ≥ 5 suppression. Different
  problem (no collection, no DP, no budget); this design reuses its
  complementary-suppression idea at a much larger threshold.
- Privacy Center / consent ledger (#375, PR #712 at design time):
  if that lands, DP opt-in should register as a consent-ledger entry
  rather than inventing a parallel consent store. Coordinate, do
  not duplicate.
- On-device personalisation spike (#453): personalisation stays
  on-device and sends nothing; DP statistics are the opposite flow
  (noisy aggregate leaves). No shared code; do not merge the two
  consent surfaces.
- No DP/aggregate collection code or prior design doc exists in the
  repo (verified in the 2026-12-29 slice-E report on #450 and
  re-checked against `main` `8dd36d8` for this design).
