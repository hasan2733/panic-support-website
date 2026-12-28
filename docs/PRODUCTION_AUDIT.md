# Production Audit

Baseline: main `e86ae06` (merged #354-#358). Stack verified: React 19, TypeScript, Vite, Tailwind 4, Firebase Auth/Firestore/Hosting, App Check, Vitest, PWA. No own server, no Cloud Functions, no Storage.

## Baseline evidence (2026-12-27)
- `npm ci` ok; `npm run lint` 0 errors, 5 pre-existing warnings.
- `npm test` 2394/2394 passed.
- `npm run build` succeeds (2 ineffective-dynamic-import warnings).
- `npm run test:rules` emulator suite exists (`tests/firestore-rules.ts`, 795 lines); local run blocked by missing Java; CI ensures a Java runtime is present (installs it only if missing) and runs it.

## Findings
| Sev | Finding | Evidence | Fix |
|---|---|---|---|
| High | No trusted server: provider secrets, scheduled email, server rate limits impossible client-side | no functions/; firebase.json hosting+firestore only | Gate 3 design; Blaze decision |
| High | BYOK OpenRouter key can sync in `settings/openrouter` Firestore doc, only when the user opts in to cross-device sync (device-only by default) | firestore.rules validSettings; src/hooks/useSyncedSettings.ts; dataStores psw_openrouter_key | Disclose; prefer device-only; owner-only rules mitigate |
| Med | Auth persistence is Firebase default (local); no remember-device choice, idle lock, or auth-age policy | no setPersistence in src | SESSION_AND_ROLE_POLICY; phased Gate 2 |
| Med | Admin identity hard-coded in rules (GitHub id + email) | firestore.rules isAdmin | Acceptable for single owner; document rotation |
| Med | CI lacked a lint step | .github/workflows/ci.yml | Added lint step in this batch (0 errors required; warnings do not fail) |
| Low | 5 lint warnings; 2 dynamic-import warnings | lint/build output | Cleanup PR |
| Low | SECURITY.md is 7 lines | SECURITY.md | Expand reporting policy |

## Simulated/incomplete
No mock hospitals or fake sent states found: reachOut honesty contract returns sent only on provider confirmation; learningAi never fakes replies. Prescription scan and scheduled email are planned, not built. Header bell/avatar, dashboard, emergency row, map travel modes are open PRs #359-#361 + header v2, not in this baseline.
