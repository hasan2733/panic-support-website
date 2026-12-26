# Changelog

Notable changes to Panic Support Website are recorded here. This file follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dates below identify
when changes landed in the repository, not when they were deployed.

## [Unreleased]

### Added

- 2026-12-25: The Offline CBT Guide now follows the conversation: grounding for
  panic, one tiny step for low energy, and testing a worried thought move forward
  step by step instead of restarting. It replies in English, Bangla or romanized
  Bangla, varies its wording, and can mention an earlier answer. It works this
  out from the chat on screen and stores nothing extra. Its crisis replies list
  Kaan Pete Roi, with its hours, after 999.
- 2026-12-25: Moderator system for the `/admin` console: the owner admin can
  appoint/remove moderators by verified email (or from the user directory);
  moderators sign in with that email to view the overview and read-only user
  directory and manage site notes, with a role badge, English/Bangla strings,
  directory search/sort/expandable details, and content search plus
  section/status filters. Until the new Firestore rules are published, the
  console shows a guidance banner while admin access keeps working.
- 2026-12-25: About page contributors now update automatically from GitHub
  (compact avatar chips, capped with a show-more toggle; bundled snapshot
  fallback when offline or rate-limited).
- 2026-12-25: New green leaf logo across the sidebar, mobile header, About
  page (slightly larger, fully visible), favicon, PWA icons (including
  maskable), and social preview image, replacing the previous logo.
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

- 2026-12-16: Google sign-in now uses a redirect rather than relying on the
  popup flow.
- 2026-12-16: The map offers manual location entry when browser location is
  unavailable and a Google Maps fallback when the embedded map cannot load.
