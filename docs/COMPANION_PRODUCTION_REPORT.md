# Panic Support AI Companion (Joya / Joy) — Production Audit & Handoff Report

Date: 2026-12-29 (Asia/Dhaka)  
Base branch inspected: `main` @ `cf17844` (already includes PRs `#554`, `#557`, `#574`, `#576`, `#577`, `#578`, and `#579`).  
Open PRs checked for overlap: `#570`, `#571`, `#572`, `#573` (all draft/blocked with 0 changed files).

This document records **honest, verified status** for every requirement — what is built, what this PR fixed, and what cannot honestly be claimed as photoreal, realtime speech-to-speech, voice-cloned, or real-device-verified without hardware/licensing/paid backends.

## 1. Existing Architecture Reused (No Duplication)

- **3D Avatar (`src/features/companion/avatar3d/`):**
  - `Avatar3D.tsx` (lazy opt-in wrapper, default OFF behind `Controls > 3D beta` until screenshot gate approval; 2.5D `Avatar2D.tsx` remains default + instant fallback).
  - `avatar3dEngine.ts` (dependency-free WebGL2 GLB renderer, no `three.js`, 24 morph targets packed in RGBA32F vertex texture, ACES tone mapping, eye saccades, asymmetric blinks, breathing, FPS watchdog, DPR capped at `1.75`).
  - `public/companion/3d/joya.glb.b64` (~2.6 MB wire) and `joy.glb.b64` (~2.3 MB wire) — CC0 MakeHuman/MPFB2 original parametric characters, lazy-loaded per selected persona only, never precached.
- **Voice & Live Mic (`src/features/companion/voice.ts`):**
  - Browser Web Speech STT with explicit EN/BN consent before first use, editable review-before-send transcript, 30s cap + silence auto-stop, and crisis detection across all recognition alternatives.
  - Opt-in live mic (`startLiveMic`) with Web Audio VAD, candidate ducking, instant barge-in cancellation, `vad-unavailable` honest fallback, and `pagehide`/`visibilitychange` teardown.
  - Fixed-line MP3 playback + device TTS + opt-in unofficial Google Translate TTS bridge (`translate_tts`, disabled for crisis/medical/faith/low-data turns).
- **Curated RAG (`src/features/companion/rag.ts`, `public/companion/corpus.json`):**
  - **297 curated chunks** (`265` final, `27` machine-draft-needs-native-review excluded from retrieval, `5` missing BN).
  - **0 missing `source` or `last_verified` metadata** (verified dates: `2026-12-14`, `2026-12-26`, `2026-12-28`).
  - **0 `তুমি`/`তোমার`/`তোমাকে` hits** across `corpus.json`.
  - **49 faith-gated chunks** (returned only after exact user self-selection, never sent to an LLM provider).
- **Day-wise CBT-Inspired Journey (`src/features/companion/dayJourney.ts`):**
  - Day 1–7 cycle + Day 8+ loop at user's pace, clear non-clinical disclaimer, no streaks/penalties, optional 0–10 self check-in, device-local non-exportable store cleared on wipe/logout, never offered during crisis/medical/panic-guide states.
- **Deterministic Crisis Safety (`src/features/companion/turnEngine.ts`, `src/lib/safetyPolicy.ts`, `src/lib/crisisDetection.ts`):**
  - Safety runs before RAG and LLM. Crisis and medical phrases (including `"kill me now"` at `turnEngine.ts:212` and `"shash bondho"` at `turnEngine.ts:259`) bypass RAG/LLM and render fixed scripts with **exactly one visible `tel:999` + Kaan Pete Roi `09612-119911` (daily 3pm–3am, call charges may apply, never free / never 24/7)**.
- **Guest Access & Privacy:**
  - Full guest access at `/?companion=1` and in-app overlays (`COMPANION_ENABLED = true` rollback flag).
  - Choice/prefs/mic-consent/day-journey are scoped per device/account (`dataStores.ts`), non-exportable, cleared on wipe/logout.
  - Zero companion chunks, portraits, 3D models, audio, or corpus entries in `dist/sw.js` precache.

## 2. Gaps Closed in This PR

1. **WebGL2 context-loss fallback & complete GPU disposal (`avatar3dEngine.ts`, `Avatar3D.tsx`):**
   - Added `webglcontextlost` listener calling `onContextLost` so mobile tab suspension / GPU reclamation switches immediately to `Avatar2D` instead of freezing blank.
   - Tracked and deleted all allocated `WebGLTexture`, `WebGLBuffer`, `WebGLVertexArrayObject`, `WebGLProgram`, and `WebGLShader` objects in `dispose()`, plus removed the event listener before `loseContext()`.
2. **Honest `interrupted` state across avatar & UI (`avatar3dEngine.ts`, `Avatar3D.tsx`, `CompanionPrototype.tsx`):**
   - Added `'interrupted'` to `FaceMode` (outranked by `concerned`/crisis, calm attentive brow + closed mouth + centred gaze, no wide-eye startle).
   - Pressing **Stop**, pressing **Escape**, or triggering **live-mic barge-in** during an active turn surfaces a calm `"{name} paused — go ahead"` / `"{name} থেমেছে — বলুন"` status pill and screen-reader announcement for `1.8s` (suppressed on unmount, tab hide, companion switch, or crisis).
3. **Direct "Replay last reply" button (`CompanionPrototype.tsx`):**
   - Added a `Replay last reply` (`সর্বশেষ উত্তর আবার শুনুন`) button in `Controls > Voice`, synchronized via `hasReplay` state.
   - Disabled before any reply is spoken and cleared automatically on crisis/medical turns so crisis text is never replayed through an online voice route.
4. **Honest 3D fallback status copy (`CompanionPrototype.tsx`):**
   - Wired `onReady3D` and `onError3D` from `<Avatar3D>` so the Avatar controls group truthfully reports `3D active` vs `3D beta` vs `3D unavailable on this device — showing the picture instead`.
5. **Formal Bengali `আপনি` fix (`avatar3d/previewMain.tsx`):**
   - Updated the preview harness default line from informal `তুমি`/`নাও` to formal `আপনি`/`নিন` (`"আমি আছি, আপনি একা নন। ধীরে ধীরে শ্বাস নিন।"`).
6. **P0 Night-theme `Stop` button & skip-link contrast fix (`CompanionPrototype.tsx`):**
   - Headless screenshot inspection caught `bg-white` being remapped by `src/index.css` (`.bg-white { background-color: var(--surface-white); }`) in night/midnight themes, making the `Stop` button dark-green text on a near-black fill. Switched `Stop` (and skip link) to explicit high-contrast `bg-[#e8f2e7] text-[#12332e]` matching the active language pill and control toggles.
7. **Lip-sync & 3D natural-life fixes (`Avatar2D.tsx`, `avatar3dEngine.ts`, `Avatar3D.tsx`, `CompanionPrototype.tsx`):**
   - Added missing Bengali sentence-end dari (`।`) and double-dari (`॥`) to `visemeSequence` so lips close naturally at Bengali sentence endings (`weight 1.6`) instead of flapping continuously.
   - Connected the previously hardcoded `uNight = 0` shader uniform to `darkTheme` (smooth transition `0` day → `1` night) so the 3D bust sits naturally inside night/midnight rooms.
   - Added subtle eye micro-drift while dwelling, ~8–10% organic left/right expression asymmetry, and phase-offset chest/shoulder breathing.
   - Stopped displaying the previous turn's stale `.cp-caption-card` across Joya's eyes while `thinking` (live captions stay visible during `speaking`).
8. **Avatar2D full lip-sync & presence parity (`Avatar2D.tsx`, `CompanionPrototype.tsx`):**
   - Added pure `mouthTarget2D` helper with `amplitudeSeen` + advancing-clock silence gating matching `Avatar3D`.
   - Fixed `concerned-speaking` pauses to close cleanly (`opacity: 0`) instead of holding a frozen `0.55` mouth over the concerned plate.
   - Fixed the failed-`closed.webp` fallback so `'closed'` hides the open mouth layer (`opacity: 0`) instead of staying wide open on `'speaking'`.
   - Added `interrupted` state (centres gaze, closes mouth, `data-interrupted="1"`), occasional organic double-blink (~18%), and voice-linked head micro-nod via DOM writes only.
9. **Voice naturalness & smooth lip-sync rhythm (`voice.ts`):**
   - Replaced the jerky 190 ms `0.85/0.15` square-wave fallback rhythm (used by Google `translate_tts` and suspended `AudioContext` MP3s) with a smooth 60 ms organic syllable envelope.
   - Added calm inter-sentence breath pauses (`SPEECH_CHUNK_PAUSE_MS`: `420 ms` panic-guide, `300 ms` crisis, `280 ms` gentle, `200 ms` greeting, `180 ms` normal) closing the mouth cleanly (`onAmplitude(0)`) between sentences and cancelled immediately on `stop()`.
   - Lowered device TTS mouth floor (`0.45` → `0.12`) with a softer syllable curve so device TTS lips relax naturally between syllables.

## 3. Honest Limitations & Quality Gaps

### 3D Digital Human (NOT GTA6-Quality)
- Joya and Joy 3D models are **CC0 MakeHuman/MPFB2 parametric characters** — game-character quality, **not** photoreal / GTA6-grade.
- Skin and hair read visibly synthetic at close phone sizes; Joya's kurti is sleeveless (sleeve tubes detached in prior Blender exports and were omitted rather than shipped broken).
- File size: `joya.glb.b64` (~2.6 MB wire) and `joy.glb.b64` (~2.3 MB wire) remain opt-in & lazy; meshopt quantization is future work.
- 2.5D portraits (`Avatar2D`) remain default until Abid approves the 3D gate screenshots (`docs/companion-3d-avatar.md`).

### Voice Cloning (Intentionally NOT Implemented)
- Project safety & ethics rules in `.agent/skills/*` explicitly prohibit voice cloning (`"No voice cloning. TTS voices only, always labelled synthetic."`), and free-only constraints forbid paid cloning services.
- Companion voices remain **synthetic TTS only**, clearly labelled synthetic in the UI.

### Voice & Realtime Speech-to-Speech Limitations (Free-Only Architecture)
- True end-to-end low-latency speech-to-speech (e.g., paid Realtime WebRTC models) is **not available** within the strict zero-cost, no-Blaze, no-embedded-API-key architecture.
- Current pipeline is the best free-only flow: **browser Web Speech STT (with optional VAD barge-in) → existing keyless/BYOK turn engine → fixed MP3 / device TTS / opt-in Google `translate_tts`**.
- **Audio licensing caveat (`docs/AUDIO-LICENSING.md`):** 264 bundled companion MP3 files used unofficial `edge-tts` (and some EN JennyNeural); Azure Speech F0 is **not** deployed and bundled synthetic audio provenance is still pending final licence resolution. The optional live online-voice route uses unofficial `translate_tts`, not Google Cloud.

### Free-Tier / Cost Summary
| Layer | Service / Tech | Cost / Plan | Notes |
| --- | --- | --- | --- |
| Hosting & Auth | Firebase Spark | Free | No Blaze upgrade required |
| 3D Avatar | Dependency-free WebGL2 + CC0 MPFB2 GLBs | Free | No paid assets, no `three.js` |
| STT | Browser Web Speech API + Web Audio VAD | Free | Browser-dependent (Chrome sends audio to Google) |
| TTS | Bundled MP3s / Device `speechSynthesis` / opt-in `translate_tts` | Free | Unofficial endpoints documented honestly above |
| RAG | On-device BM25 over `corpus.json` (297 chunks) | Free | Zero vector DB, zero embeddings download |
| LLM | Existing keyless provider / user BYOK | Free / User-supplied | No embedded API keys in frontend |

## 4. Verification Matrix (Automated vs Real-Device)

- **CI workflows in `.github/workflows/`** (exact repo structure — NOT "9/9" invented checks):
  1. `ci.yml`: `Typecheck and build` (`npm run lint`, `npm run check:i18n`, `npx tsc -b`, `npm test`, `npx vite build`, `npm run check:bundle`) + `Firestore rules tests` (`npm run test:rules` with emulator).
  2. `visual-regression.yml`: Playwright baselines for `dashboard`, `settings`, `chat`, `learn`, `checkin`, `panic`.
  3. `firebase-hosting-pull-request.yml`: Deploy Preview (note: prior PR #550 hit HTTP 429 preview-channel quota).
  4. `good-first-issue-guard.yml`, CodeQL / security analysis (as configured on GitHub).
- **What headless Chromium / jsdom CANNOT prove** (still requires real Android/iOS run per `docs/COMPANION_DEVICE_QA.md`):
  - Real microphone capture, acoustic echo cancellation on phone speakers, and zero self-interruption during speaker playback.
  - Real Android Gboard Bangla IME / iOS Safari overlay keyboard feel.
  - Real device Bengali TTS voice availability (`Nabanita` / `Pradeep` / `bn-BD` vs missing voice fallback).
  - Native Bangla clinical/cultural review of the 27 `machine-draft-needs-native-review` corpus chunks.

## 5. Deployment Notes

No Firebase Blaze upgrade, no new environment variables, no `firestore.rules` changes, and no new npm dependencies are required. The companion remains behind `COMPANION_ENABLED = true` in `src/App.tsx` (set `false` to roll back cleanly).
