# Test Plan

Commands: `npm ci`, `npm run lint`, `npm test`, `npm run test:rules`, `npm run build`.
Baseline 2026-12-27: lint 0 errors/5 warnings; unit/component 2394 passed; build succeeds; rules suite in tests/firestore-rules.ts (795 lines); local run blocked: no Java runtime in this environment (emulator needs Java; CI ensures Java is present, installing it only if missing). Not claimed as passed.
Coverage areas: auth/shell, dashboard/settings, calm tools, check-in/tracking, routine logic (midnight/snooze/.ics), emergency/map, AI routes, data layer/i18n, Firestore rules cross-user/admin boundaries.
Visual QA practice: 360/390/768/1024/1280/1600/1920, EN/BN, light/night, no overflow; demo screenshot before UI push.
Gaps: no E2E framework, no load tests, MFA/session-expiry tests pending Gate 2, Functions tests pending Gate 3.
Floating/tab-bar overlap: see docs/FLOATING_OVERLAP_REGRESSION.md (#139) — viewport matrix 360/768/1280 across Dashboard, Notes, Practice, Learn, Chat, Faith Corner, Settings; desktop 1920 audit passed 2026-12-28, 360/768 need manual device check.
