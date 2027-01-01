# Documentation index

Every guide in `docs/` is listed exactly once below, grouped by audience.
**Living guides** describe how the app works now and should be kept in step
with `main`. **Dated audits and snapshots** record what was true on their
date/baseline — they may be stale, so verify against current `main` before
acting on them. Crisis facts wherever they appear: 999 first; Kaan Pete Roi
09612-119911, daily 3pm–3am.

## Start here (contributors)

- [ARCHITECTURE.md](ARCHITECTURE.md) — living: browser SPA, Firebase Auth/Firestore/Hosting, trust boundaries.
- [TEST_PLAN.md](TEST_PLAN.md) — living: test commands and coverage areas (baseline counts inside are dated).
- [VISUAL_REGRESSION.md](VISUAL_REGRESSION.md) — living: Playwright screenshot tests for Bangla, night theme, mobile widths.
- [ACCESSIBILITY_CI.md](ACCESSIBILITY_CI.md) — living: axe accessibility gate for guest screens, EN/BN, day/night, mobile widths.
- [FLOATING_OVERLAP_REGRESSION.md](FLOATING_OVERLAP_REGRESSION.md) — living checklist: floating chrome must never cover inputs or primary actions.
- [design-tokens.md](design-tokens.md) — living: colour/radius/shadow/spacing/motion tokens in `src/index.css`.
- [RTL_READINESS.md](RTL_READINESS.md) — living: i18n architecture, ICU subset, RTL-readiness audit notes.
- [PDF_ACCESSIBILITY_CHECK.md](PDF_ACCESSIBILITY_CHECK.md) — living: accessible, Bangla-safe clinician PDF export checks.
- [SCREENSHOTS.md](SCREENSHOTS.md) — snapshot: README screenshots captured 2026-12-28, guest mode, no personal data.
- [screenshots/](screenshots/) — the captured README images (dashboard, panic mode, practice studio).

## Maintainers and operations

- [OPERATIONS_RUNBOOK.md](OPERATIONS_RUNBOOK.md) — living: deploy flow, incidents, backups, budget alerts.
- [DATA_DICTIONARY.md](DATA_DICTIONARY.md) — living: Firestore private/shared trees and on-device stores.
- [SESSION_AND_ROLE_POLICY.md](SESSION_AND_ROLE_POLICY.md) — living: current session/role behaviour and phased targets.
- [DATA_SAVER_CRISIS.md](DATA_SAVER_CRISIS.md) — living: standalone text-first crisis page for weak connections.
- [HELPLINE_REVERIFICATION.md](HELPLINE_REVERIFICATION.md) — living: helpline re-verification interval and expiry behaviour.
- [AUDIO-LICENSING.md](AUDIO-LICENSING.md) — living inventory: audio provenance status; do not assume the MIT licence covers audio.
- [companion-rollback-rehearsal.md](companion-rollback-rehearsal.md) — living checklist: companion flag-flip rollback steps.
- [SHARE_TARGET_DEVICE_QA.md](SHARE_TARGET_DEVICE_QA.md) — living checklist: installed-PWA share-target/file-handler device verification still outstanding for #391.
- [INDEXEDDB_MIGRATION.md](INDEXEDDB_MIGRATION.md) — living: IndexedDB migration and recovery notes.

## Safety and privacy

- [SECURITY_RULES_MATRIX.md](SECURITY_RULES_MATRIX.md) — living: Firestore rules read/create/update/delete matrix.
- [THREAT_MODEL.md](THREAT_MODEL.md) — living: assets, threats/mitigations, residual risks.
- [BD_MENTAL_HEALTH_DIRECTORY_RESEARCH.md](BD_MENTAL_HEALTH_DIRECTORY_RESEARCH.md) — research dated 2026-12-28: professional-directory sources, consent, re-check cadence.
- [BETA_FEEDBACK_AGGREGATE.md](BETA_FEEDBACK_AGGREGATE.md) — living: companion beta feedback reduced to counts/medians only, never a person profile.
- [OFFLINE_VOICE_NAVIGATION.md](OFFLINE_VOICE_NAVIGATION.md) — spike dated 2026-12-29: offline Bangla voice navigation support matrix, fixed grammar and the open engine decision for #455; not a shipped feature.

## Design notes

- [design/122-emergency-email.md](design/122-emergency-email.md) — design note: reliable emergency email alerts and their status.
- [design/124-funding-transparency.md](design/124-funding-transparency.md) — design note: funding transparency; blocked on maintainer, no sponsor link invented.
- [design/127-prayer-aware-support.md](design/127-prayer-aware-support.md) — design proposal awaiting maintainer approval; no code yet.
- [design/331-e2ee-cloud-sync.md](design/331-e2ee-cloud-sync.md) — design only: opt-in end-to-end encrypted cloud sync, maintainer review required.
- [E2EE_SYNC_DESIGN.md](E2EE_SYNC_DESIGN.md) — status + generalisation design: Phase 1 `dailyCheckins` pilot shipped, phases 2+ design only, maintainer decisions listed.
- [CRDT_JOURNAL_DESIGN.md](CRDT_JOURNAL_DESIGN.md) — design + isolated merge prototype for #454 multi-device journal editing; not wired into sync, maintainer decisions listed.
- [ON_DEVICE_PERSONALISATION_SPIKE.md](ON_DEVICE_PERSONALISATION_SPIKE.md) — research spike for #453: existing adaptive ranking / coping feedback / pattern intelligence audit, heuristics vs WASM models, recommendation heuristics-only; no production code.
- [DP_AGGREGATE_STATS_DESIGN.md](DP_AGGREGATE_STATS_DESIGN.md) — design only for #450: opt-in local-DP aggregate statistics, epsilon/budget, free-tier aggregation, suppression and threat model; recommendation not to build until cohort gate passes, no collection code.
- [SEMANTIC_SEARCH_DESIGN.md](SEMANTIC_SEARCH_DESIGN.md) — design only: local semantic-search evaluation, privacy boundaries and rollout constraints.

## Companion (beta, opt-in)

- [COMPANION_DEVICE_QA.md](COMPANION_DEVICE_QA.md) — living: real-device keyboard/mic QA matrix for the companion.
- [COMPANION_RELEASE_ALT_TEXT.md](COMPANION_RELEASE_ALT_TEXT.md) — snapshot: companion release alt-text review and remaining accessibility checks.
- [SCREEN_READER_QA.md](SCREEN_READER_QA.md) — living: screen-reader journey policy, #339 fixes, device checklist (real SR pass pending).
- [companion-3d-avatar.md](companion-3d-avatar.md) — status dated 2026-12-29: opt-in 3D avatar beta, default off.
- [COMMUNITY_DESIGN.md](COMMUNITY_DESIGN.md) — design/spec: community prototype status and production backend notes.
- [qa/companion/2026-12-28/](qa/companion/2026-12-28/) — dated QA screenshots (phone widths, EN/BN, keyboard states).

## Dated audits and snapshots (may be stale — verify against current main)

- [PRODUCTION_AUDIT.md](PRODUCTION_AUDIT.md) — snapshot: baseline `main` `e86ae06`, evidence dated 2026-12-27.
- [PRODUCTION_READINESS_REPORT.md](PRODUCTION_READINESS_REPORT.md) — snapshot: readiness verdict and residual risks at its baseline.
- [COMPANION_PRODUCTION_REPORT.md](COMPANION_PRODUCTION_REPORT.md) — snapshot dated 2026-12-29: companion production audit at `main` `cf17844`.
- [COMPANION_EVAL_REPORT.md](COMPANION_EVAL_REPORT.md) — snapshot: companion reply eval harness and CI gate status.
- [TIER1_RETRIEVAL_EVAL.md](TIER1_RETRIEVAL_EVAL.md) — snapshot: Tier-1 embedding retrieval evaluation; recommendation was not to adopt.
- [COMPANION_EVAL_REPORT.md](COMPANION_EVAL_REPORT.md) — snapshot: companion evaluation harness and CI gate status.
- [FULLSCAN_380_FOLLOWUPS.md](FULLSCAN_380_FOLLOWUPS.md) — snapshot: follow-up findings from the 380-item full scan.
- [HARDCODED_STRINGS_AUDIT.md](HARDCODED_STRINGS_AUDIT.md) — snapshot: generated hard-coded string inventory.
- [TABLET_LAYOUT_PROPOSAL.md](TABLET_LAYOUT_PROPOSAL.md) — design proposal: tablet layout and responsive follow-ups.
