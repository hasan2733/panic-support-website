# Changelog

Notable changes to Panic Support Website are recorded here. This file follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates below identify
when changes landed in the repository, not when they were deployed.

## [Unreleased]

### Added

- 2027-01-01: Development dependencies refreshed (#721), including Playwright,
  Vite, the React plugin, TypeScript ESLint and the related tooling updates.
  The application behavior and free-tier deployment model are unchanged.

- 2026-12-31: Joy and Joya companion presentation and guided-practice updates
  (#726). Existing 2D/3D avatars now share pause, expression and transcript
  timing, with four calm themes, two accent families, desktop layout polish,
  and three short non-clinical guided sessions in EN/BN. The shipped avatar
  assets remain the existing models, with the visual improvements applied in
  the current rendering pipeline.

- 2026-12-31: UI polish across text-size labels, language and key toggles,
  Roman Bangla mobile navigation, the Kaan Pete Roi action, guest CTAs and
  community sorting (#725). The changes keep existing crisis routing and
  44px touch targets while improving wrapping and spacing on narrow screens.

- 2026-12-30: Accessibility profiles, voice guidance, and local tool
  feedback (#375, blueprint F12/F10/F34/F32). Settings gains one
  Accessibility profile entry (Standard / Low stimulation / Large
  text / High contrast / Screen-reader friendly, plus a custom mix)
  that writes the existing calm-plan sensory profile — one encrypted,
  device-local profile, no competing settings, and no profile
  disables 999 or Panic Mode. Panic Mode gains fixed, reviewed
  voice guidance (grounding / breathing / quiet pause) read by the
  device voice only after tapping Listen, with the full transcript
  on screen and honest Bangla-voice fallback copy (bn-BD). Optional
  "Was this helpful?" marks and on-device tool-open counts stay
  encrypted on this device, appear only in the private Settings
  insights card, and are never sent anywhere or shown to admins or
  moderators; the sharing-consent switch defaults off and nothing is
  sent today. EN/BN (আপনি) throughout; free/device features only.

- 2026-12-29: Chat Stop button, honest history-cap notice, and deferred
  service-worker registration (#514, #518, #519). While a cloud chat
  reply is in flight, a labelled Stop button replaces the disabled Send
  spinner; stopping aborts the request without auto-routing to another
  model, keeps the user's message and any guard-passed partial reply
  labelled stopped/incomplete, and never removes the canonical
  999-first crisis block (Kaan Pete Roi 09612-119911, daily 3pm–3am).
  Guest turns stay session-only; the instant Offline CBT Guide shows no
  Stop button. When signed-in history loads the 300-message cap, the
  transcript top now says only the most recent 300 messages are shown
  there (EN/BN, no pagination). Service-worker registration now waits
  for page load + idle (timer fallback where `requestIdleCallback` is
  unsupported) so first-visit precache does not compete with first
  paint; update-prompt and offline behaviour are unchanged once
  registered.

- 2026-12-29: Clean-licence fixed-voice regeneration pipeline (#563).
  Added a dry-run-first Azure Speech path for the 252 line-level
  companion fixed-line MP3s: a 65-line manifest with exact EN/BN
  captions, approved voices (Joya Aria/Nabanita, Joy Andrew/Pradeep)
  and SHA-256 caption hashes; a manifest builder; a validator covering
  manifest parity, caption/audio source matching, MP3 frame/duration,
  size budgets and the no-precache guard; and a regeneration script that
  defaults to no key, no network and no writes. The 12 legacy top-level
  fixed-line MP3s are allowlisted and not regenerated. No account was
  created, no key was used, no MP3 was replaced, and the existing
  licence/voice-route decision is unchanged. Docs: `docs/AUDIO-LICENSING.md`.

- 2026-12-29: One-hand Panic Mode inside Calm space. A big-button,
  one-thumb layout (left/right hand toggle persisted on-device) puts
  breathing, 5-4-3-2-1 grounding, Call 999, Kaan Pete Roi, reach
  someone and "I'm feeling better" in the bottom thumb zone with
  56-88px targets and almost no reading. Breathing (calm 4-6) starts
  on the first tap; grounding needs only one big Next per sense.
  Exactly one 999 link is shown, crisis/medical logic is untouched,
  and the mode is statically imported into the precached PanicMode
  chunk so it works offline and for guests. EN/BN throughout.

- 2026-12-29: "Was it panic?" reflective check inside the episode log. A
  one-minute, few-tap chip flow (how it started/peaked, body sensations,
  thoughts and fears, trigger, what they did, how it ended, similar
  before, red-flag safety check) reuses the form's symptoms/context/
  afterwards and ends with a before → peak → after recap plus feared
  outcome vs. what actually happened. The result is qualitative only —
  panic-like / unclear / medical-check-first with reasons from the
  person's own answers; no diagnosis, no probability, and any red flag
  overrides to a 999-first medical block. The reflection is saved with
  the episode (export/import validated, result re-derived on read) and
  never changes panic counting: the person's own classification stays
  the only label that counts. EN/BN throughout.

- 2026-12-29: Community production hardening without Cloud Functions. Vote
  and comment counters are now maintained by the client in the same
  transaction as the vote/comment, with `firestore.rules` recomputing the
  exact delta from `getAfter` and enforcing `voteScore == upvotes - downvotes`;
  direct counter inflation and writes that skip the sibling document are
  denied. Added per-account `communityRateLimits/{uid}` cooldowns (60s posts,
  15s comments, 30s reports, monotonic, fresh-timestamp checked, auto-hold
  reports exempt), App Check initialization order + CSP regression coverage,
  a calm rate-limit UI message, and expanded emulator coverage for counter
  tampering, cooldowns, comment counts, and the full post/comment moderation
  transition matrix (82 rules tests). Docs now include the App Check
  enforcement checklist and the counter/rate-limit model.

- 2026-12-29: Community production backend: `firestore.rules` now defines
  `communityPosts`, nested `comments`, `communityVotes`, `communityReports`,
  `doctorBadges`, and append-only `moderationLogs` with emulator coverage in
  `tests/firestore-rules.ts` (25 new cases). The rules enforce verified-account
  writes, verified-doctor claim + active badge binding, deterministic
  one-per-user votes with no self-votes and no client-written aggregates,
  crisis hold flags that must stay `pending` with a matching report in the
  same batch, a one-way moderation status matrix, and actor-bound immutable
  audit logs. The signed-in UI now reads and writes these collections through
  `communityFirestore.ts` + `useCommunityFirestore`; guests keep the
  device-local prototype. A Cloud Function for vote/comment counters remains a
  follow-up.

- 2026-12-29: Community live UI wiring: signed-in members post, comment, vote,
  report, and read the live feed; moderators get a live review queue (posts,
  pending comments, open reports) with approve/hide/remove/lock and report
  resolve; the owner admin verifies/revokes doctor badges from the badge tab.
  Crisis/medical submissions are held and reported atomically. Added
  `tests/community-firestore.ts` (13 data-layer emulator cases) plus
  `communityFirestore.test.ts` and `communityFirestoreUi.test.tsx` unit/UI
  coverage. Community reads now null-guard missing documents so a missing vote
  returns a clean permission decision instead of a rules evaluation error.

- 2026-12-28: Companion helpline re-verification (#565): every shipped
  EN/BN helpline chunk now has a 90-day expiry (was 180), a next-due
  helper and a coverage test; the 2026-12-28 recheck corrected 16263
  to the official 2.45 taka/minute rate with hours marked “not stated”,
  kept 999 first, and kept Kaan Pete Roi 3pm–3am and not free/24-7.
  NIMH keeps its 2026-12-26 verification because its site was
  unreachable; the checklist records it as blocked, not refreshed.

- 2026-12-28: Bangladesh psychologist/doctor directory research
  (#561): source, consent and update-cadence review in
  `docs/BD_MENTAL_HEALTH_DIRECTORY_RESEARCH.md`. No individual
  clinician or new crisis number is listed; BPA member data is not
  scraped, and every future listing needs a source, consent status and
  maintainer approval before it can enter fixed app data.

- 2026-12-28: Companion real-device keyboard + mic QA (#558): a
  repeatable device matrix (`docs/COMPANION_DEVICE_QA.md`) plus fixes
  found in it — the composer, crisis popup and new-message pill anchor
  to `--keyboard-height` so iOS Safari's overlay keyboard cannot cover
  the single 999, entering crisis while typing dismisses the keyboard
  first, hold-to-talk is scroll-proof, and mic end/error/start-failure
  paths clear timers and stale recognition state with calm EN/BN
  notices. Headless regressions cover keyboard, IME, rotate, crisis and
  mic lifecycle.

- 2026-12-28: Privacy-safe beta feedback aggregate (#560):
  `scripts/beta-feedback-summary.mjs` reads a strict allowlist and
  prints counts/medians only, excludes responses older than 90 days,
  suppresses slices with n<5 (including complementary suppression), and
  flags the P0 safety lane separately. No chat/journal/audio/avatar/
  faith values are ever read; no dependency, network or key.

- 2026-12-28: Data-saver crisis mode (#388): a standalone text-first
  crisis page (`/crisis.html`, ~17kB raw for HTML+JS, CI budget
  <50KB) with 999 first, verified helplines, breathing + grounding
  as pure text, EN/BN toggle and a clear exit — no images, audio, AI
  or maps. Opt-in in Settings (panic/help buttons then open it),
  suggested once on slow connections, preference remembered on the
  device for guests and signed-in users, precached for offline use.

- 2026-12-28: Free server-sent emergency email path (#122, not yet
  deployed): a dependency-free Cloudflare Worker
  (`worker/emergency-email/`) verifies the Firebase ID token, resolves
  saved trusted-contact IDs server-side, and sends via Brevo Free
  (300/day; Workers Free 100k requests/day) with KV rate limits +
  idempotency. The client tries it first for signed-in users only when
  `VITE_EMERGENCY_EMAIL_ENDPOINT` is configured, and keeps
  EmailJS/FormSubmit/mailto fallbacks. Maintainer account/deploy/test
  steps remain before it goes live.

- 2026-12-27: Bangla audio now plays on any device — pre-generated Bangla
  MP3s (257 files, ~13 MB, bn-BD voice) for the 3 guided meditations,
  10 techniques and every Bangla Learning chapter paragraph, with synced
  transcript highlighting; device Bangla TTS is only a fallback, so the
  "no Bangla voice" notice no longer blocks Practice/Learning audio.

- 2026-12-27: Learning diagrams are now chapter-specific flowcharts —
  every chapter gets its own diagram (flow / steps / cycle / decision /
  triangle shapes) carrying that chapter's key ideas in EN/BN, so the
  idea lands before reading; no repeated generic diagram.
- 2026-12-27: Phone UI fixes — chat message area at least 65% of the phone
  screen (999 stays one tap), dashboard 30-day trend legend no longer wraps
  into a giant oval, Learning docs expanded beyond the abstract into full
  EN/BN chapters with capped wrap-safe diagrams, and Practice meditations
  and techniques speak Bangla (bn-BD voice + Bangla transcript) in Bangla
  mode, English in English mode, with honest no-Bangla-voice fallback.
- 2026-12-27: Learning reader overhaul — one language model (article follows
  app language, no conflicting toggles; AI translate now translates into the
  language being read), one chapter at a time with resume, progress and
  EN/BN SVG diagrams, per-chapter AI summary, and Listen audio for every
  article (Bangla mode = bn-BD voice, English = en voice) with the article
  text as a synced transcript and honest no-Bangla-voice fallback.

- 2026-12-27: Medicine & routine reminders (#358): medicine/exercise/breathing
  reminders with a taken/skipped log and calendar export. Signed-in reminders
  sync to the account database (`routineItems`/`routineLog`, owner-only;
  admin/moderators cannot read them) with an AES-GCM-encrypted on-device
  cache; guest reminders stay on the device only.
- 2026-12-27: Emergency contacts are now AES-GCM-encrypted at rest on the
  device (CodeQL #8/#9 fix); signed-in trusted contacts sync privately to
  Firestore with the encrypted on-device cache.
- 2026-12-27: Desktop/laptop layout width (#354), guest Sign-in pills removed
  from navigation (#355), sticky app header with day/night and Bangla/English
  toggles (#356), and decluttered Settings copy (#357).
- 2026-12-26: Guest mode: panic tools, games, helplines, hospitals, learning,
  chat, check-in and reminders without an account; guest data is saved only
  on the device in a separate guest scope. Journal and episode history remain
  sign-in features.
- 2026-12-26: Synced settings and trusted contacts, "Reach someone" auto-email
  (FormSubmit by default — the first email to each recipient is an activation
  link they must tap once; EmailJS only if configured), hospitals ranked by
  driving time with verified numbers, Learning in-app reader with AI
  summary/translate and MCQ practice, and full Bangla coverage.
- 2026-12-26: The Offline CBT Guide (#351) now follows the conversation: grounding for
  panic, one tiny step for low energy, and testing a worried thought move forward
  step by step instead of restarting. It replies in English, Bangla or romanized
  Bangla, varies its wording, and can mention an earlier answer. It works this
  out from the chat on screen and stores nothing extra. Its crisis replies list
  Kaan Pete Roi, with its hours, after 999.
- 2026-12-26: Moderator system for the `/admin` console: the owner admin can
  appoint/remove moderators by verified email (or from the user directory);
  moderators sign in with that email to view the overview and read-only user
  directory and manage site notes, with a role badge, English/Bangla strings,
  directory search/sort/expandable details, and content search plus
  section/status filters. Moderator access needs the current Firestore rules
  published; if the console ever shows a rules reminder, republish
  `firestore.rules`.
- 2026-12-25: Crisis-language detection in Bangla and romanized Bangla (#348).
- 2026-12-25: About page contributors now update automatically from GitHub
  (compact avatar chips, capped with a show-more toggle; bundled snapshot
  fallback when offline or rate-limited).
- 2026-12-25: New green leaf logo across the sidebar, mobile header, About
  page (slightly larger, fully visible), favicon, PWA icons (including
  maskable), and social preview image, replacing the previous logo (the
  2026-12-23 orb-and-leaf logo below was replaced again by this one).
- 2026-12-23: Five new calm themes (Ocean Mist, Forest Sage, Lavender Dusk,
  Rose Dawn, Midnight) alongside Day, Night, and Read, with a swatch picker in
  Settings and Bangla theme names.
- 2026-12-23: New breathing-orb-and-leaf logo across the sidebar, mobile
  header, About page, favicon, PWA icons (including maskable), and social
  preview image.

- 2026-12-16: Added email verification for email/password accounts and a Google
  sign-in option. Guest Panic Mode is still available without an account.
- 2026-12-16: Added a public About page in English and Bangla, available to
  guests.
- 2026-12-16: Added a sitemap and richer page metadata so search engines and
  link previews can describe the site.
- 2026-12-15: Added a Bangla language toggle and an optional device PIN lock.
- 2026-12-14: Added backup restoration and account deletion in Settings, and an
  exposure hierarchy builder in Practice Studio.

### Changed

- 2026-12-23: Calmer, cooler, more professional UI: a gentle home hero with
  one "I need calm now" action and mood check-in, a single feature grid, a
  soft progress empty state for new users, unified card surfaces with visible
  hairline borders in light themes, a larger Panic Mode breathing orb showing
  only the phase word, larger tap targets, and Bangla strings for the quote
  card and sleep log.

- 2026-12-16: Added an ESLint setup for contributors to check TypeScript and
  React code with `npm run lint`.

### Fixed

- 2026-12-27: Backups with up to 100,000 cloud rows can be restored, and
  Settings names on-device data that could not be read and was left out of an
  export (#372, thanks AdityaSinghShishodia).
- 2026-12-16: Google sign-in now uses a redirect rather than relying on the
  popup flow.
- 2026-12-16: The map offers manual location entry when browser location is
  unavailable and a Google Maps fallback when the embedded map cannot load.
