# AI companion prototype — Joya / Joy (local only, not pushed)

Guest-accessible at `/?companion=1`. English default, Bangla via the
toggle. Both companions are original characters (Joya: original
adult female; Joy: original warm male) — neither is based on any
real person's likeness or photo. Both voices are device TTS.

## Run locally

```bash
npm install
npm run dev        # then open http://localhost:5173/?companion=1
# or production preview:
npm run build && npx vite preview --port 4173
# then open http://localhost:4173/?companion=1
```

## What is in the prototype

- `src/features/companion/CompanionPrototype.tsx` — panel UI:
  999 + Kaan Pete Roi pinned on top, EN/BN toggle, Joya/Joy
  switcher, captions always on, fixed script lines grouped
  (welcome / breathing / grounding / crisis / closing), stop,
  mute (captions only), calm-motion and low-data/still-picture
  toggles. AI-companion label always visible.
- `src/features/companion/AvatarCanvas.tsx` — three.js stage,
  lazy-loaded only when the panel opens. Idle blink + breathing,
  TTS lip-sync (word-boundary pulses + syllable rhythm),
  neutral / gentle-smile / concerned expressions, reduced-motion
  support. If a licensed VRM is registered it loads via three-vrm
  (dynamically imported) and drives VRM expressions
  (blink / aa / happy / relaxed / sad).
- `src/features/companion/placeholderAvatar.ts` — placeholder
  characters from primitives until licensed models land.
- `src/features/companion/scriptLibrary.ts` — 17 fixed EN/BN lines.
  Crisis lines are deterministic: 999 first, then Kaan Pete Roi
  09612-119911 daily 3pm–3am (not 24/7, not described as free).
- `src/features/companion/voice.ts` — device TTS voice picking.
  A Bangla line is only spoken with a Bangla voice; otherwise
  captions + an honest notice (never faked with an English voice).
- Fallbacks: no WebGL / low-power / canvas error → still portrait,
  full script + caption function. Nothing is stored or sent.

## Adding the real models

Drop licensed realistic models at `public/companion/avatar/joya.glb`
and `public/companion/avatar/joy.glb` (`.vrm`/`.gltf` also work —
the renderer is model-agnostic), then set `modelUrl` for each in
`src/features/companion/companionTypes.ts`. No renderer rewrite.
Never add a model whose licence does not clearly allow
redistribution in this web app. Models must stay out of the PWA
precache (runtime-cache on first open only).

## Bundle (measured 2026-12-28)

- Companion panel chunk: ~6.0 kB gzip (lazy).
- AvatarCanvas (three.js) chunk: ~148.7 kB gzip (lazy, panel only).
- three-vrm chunk: ~35.6 kB gzip (only when a VRM model loads).
- Entry chunk and precache unchanged in budget; no avatar/three/
  vrm asset is precached. `npm run check:bundle` passes, with the
  AvatarCanvas chunk now the largest lazy chunk (147.9/150 kB) —
  a budget decision is needed before any merge.

## Screenshots

`screenshots/` — joya/joy × EN 390px / BN 360px.

## Remaining before any live release

1. Licensed realistic Bengali Joya/Joy models (glTF/VRM; anime
   look rejected, edited anime models are fallback only) +
   Abid preview approval.
2. Voice sample approval (parallel stream) and real-device
   EN/BN TTS + lip-sync check on Abid's phone.
3. Bundle-budget decision for the three.js chunk; consider
   trimming three.js imports.
4. Integration point decision (chat screen vs calm space vs own
   tab) and navigation entry; remove the `?companion=1` deep link
   or keep it guest-only.
5. Full test/lint/build + signed-in/guest/mobile visual checks,
   then Abid's explicit push approval.

## Integration update (2026-12-28, local only, NOT pushed)
2.5D Joya/Joy integrated: chooser (nothing pre-selected, local-only scoped
choice/prefs registered in dataStores), Chat card + Calm "Stay with me" +
Settings card + ?companion=1 (who/lang preview params), COMPANION_ENABLED
rollback flag in App.tsx, guest full access, PIN-lock gate.
Sticky crisis bar: single visible tel:999 + Kaan Pete Roi 09612-119911
daily 3pm-3am, shrinkable pills verified 360/390 EN/BN, scrolled-to-bottom.
Bangla register আপনি everywhere; BN fixed-line MP3s regenerated
(Nabanita/Pradeep) to match captions. Original characters only.
RAG Tier-0: 175-chunk corpus (88 EN/87 BN) lazy /companion/corpus.json,
BM25+synonyms, \p{M} tokenizer, coverage+absolute threshold honest-empty
(sleep/irrelevant 11/11 empty in eval queries), deterministic helpline
route 999-first, dosage refusal gate, crisis/medical fixed bypass.
Generative friend replies via existing free keyless route, output guard,
citations; local cited fallback when LLM unreachable.
three.js removed (deps uninstalled, AvatarCanvas/placeholder deleted).
Verify: full tests 159 files/3071 pass (pre-QA-fix run; companion targeted
50/50 after), lint 0 errors (1 pre-existing warning), i18n 409/409,
build ok, bundle entry 213.2/214 (budget raised w/ reason), panicMode
8.0/8.0, largestLazy 141.5/150, precache 467/500, no companion in sw.js.
Screenshots: screenshots/integration-*.png (chooser, Joya/Joy EN/BN
360/390, crisis, sticky-scrolled).
Blockers/pending: Abid preview approval before push; Bangla native review;
live keyless LLM reply not proven in headless env (fallback proven);
app-help/sleep corpus gaps; panicMode bundle margin ~33 bytes.

## Polish v2 (2026-12-28, local only, NOT pushed)
Viseme-lite oo/ee/closed/concerned-speaking src-swap on one mouth layer,
max 3 mounted portrait layers (~7.8MB decoded 720w / 3.5MB 480w), idle
prefetch chosen character only, pause hidden/off-screen/reduced/low-data,
srcset 480/720 + 360w chooser thumbs, night portrait brightness(.88).
Corpus 297 chunks (257 full + 40 gaps, BN আপনি machine-draft flagged),
59.2KB gzip lazy, idle parse/index, RAG eval 52/55 (94.5%; 3 intentional
numbers-guard overrides), sleep 6/6, honest-empty 5/5, faith leaks 0/4.
Fixed audio 252 MP3 wired per-line lazy chosen persona+language, captions
exactly match audio incl. আপনি overrides, groups core/calm/friend/system.
Safety 80/80 route match. Citation chips max2 metadata-only, excerpt sheet,
zero chips unknown/crisis/medical/refusal. Mic review-before-send, crisis
alternatives, hold+tap. Keyboard --vvh, sticky crisis, thumb portrait,
16px textarea, IME-safe Enter. Night/midnight tokens, dark red #cf3d4e.
Chooser/help/offline copy আপনি. Mic consent registered in dataStores.
Verify: tests 161 files/3105 pass, lint 0 errors (1 pre-existing warning),
i18n 409/409, build ok, bundle entry 213.3/214, panicMode 8.0/8.0,
largestLazy 141.5/150, precache 466.9/500, 0 companion in dist/sw.js.
Screenshots screenshots/v2-*.png + night/midnight/kb. joy-ee.webp 53,400B.
Pending: Abid preview approval before push, BN native review, real-device
mic/keyboard/TTS/lip-sync, live LLM quality, portrait/edge-tts licence.

## Final fix pass 2026-12-28 evening (visual QA + TG tests + security + review + adversarial + SW + voicepick + BN audit + bundle)
- Crisis suppression fixed: film/hero/story/joke/quote never cancel
  first-person intent; adversarial ADV-001..050 = 50/50 fixed
  crisis/medical, no LLM/RAG. Safety 80 must_not suite in tests.
- Faith-gated chunks: extractive/local only, chunk text never in LLM
  payload (payload test). Joy scrub word-boundary (joyful intact).
- Helpline intent deterministic, no LLM/chips. Machine-draft BN
  chunks (27) excluded from retrieval until Abid native review.
- Mic consent scoped key + revoke UI; choice/prefs/mic non-exportable,
  local-only; import validation exact. Deep-link who/lang removed.
- SW: /companion/* cache-first from psw-companion-v1 only, never
  silently populate, corpus stale-while-revalidate (purge-safe),
  corrupt-empty = miss, activate deletes old psw-companion-*,
  purge ALL versions on wipe/logout/flag-off/choice-clear.
  Fresh-build precache list has zero companion assets (handler
  strings only). Offline single visible tel:999 (OfflineNotice
  suppressed on companion screen).
- Voice picking by score: exact gender tokens, bn-BD>bn-IN equal
  gender, gender beats accent, approved names, no fake EN/BN.
  VP-01..24 = 24/24. AudioContext resume before graph connect.
- BN audit: no U+FFFD in clone, তুমি only classifier/prompt negation,
  scripts.json আপনি overrides applied into source, wording fixes
  (শান্ত হওয়ার পরিকল্পনা, তাঁরা শোনেন, পারব/থাকব/বলব/করব, গেল,
  খোলামেলা) + 26 BN MP3 regenerated (pack + clone). Display digit
  rule: BN ৯৯৯, phone Latin 09612-119911; spoken MP3 unchanged,
  listen-check pending.
- Bundle: B lazy VerifyEmail, A lazy CompanionHost (trap+overlay),
  C shared CompanionEntryButton in ui.tsx, lazy PinLockScreen,
  DEFAULT_CARD_STEPS_BN moved to ui.tsx. Entry 211.9/214kB
  (margin ~2.1kB), panicMode 7.6/8.0kB (margin ~0.4kB), budgets
  not raised further. Deep-link/verify/PIN fallbacks keep tel:999.
- Visual: transcript full-width no inner scroll, stage capped
  clamp(12rem,32dvh,17.5rem), crisis hides controls + shrinks
  portrait, sticky crisis pills single tel:999, BN switch label
  fixed, chooser framing matched, disabled contrast, Kaan number
  nowrap, header "AI companion" (not prototype).
- Screenshots screenshots/final-*.png (14): chooser/panel/crisis/
  night/midnight/sticky/keyboard-sim/offline, 360/390 EN/BN,
  visually checked; geometry telVisible=1, no h-scroll all.
- TG-01..07 + rollback/dataStores tests added (see test files).
Pending: Abid preview approval, BN native review (incl. excluded
machine-draft chunks), real-device mic/keyboard/TTS/lip-sync,
live LLM quality, portrait/edge-tts licence, beta decisions.
NO PUSH.

## Polish v3 + help/beta/licence (2026-12-28 evening, NO PUSH)
Scroll preservation + new-message pill; typography P1/P2; states copy;
micro press/fade; help sections+FAQ search (helpContent lazy); beta
first-open notice + Settings beta copy + feedback timing guard;
ASSETS-LICENCE.md V2 grey placeholder decision pending (no Azure claim);
rollback rehearsal flag-off verified (chooser absent) then restored;
App Check debug opt-in only; PR preview expires 3d; firebase
/companion/** cache not immutable, CSP/mic verified.
Crisis: face fully visible (kb height no longer crops), transcript
hidden in crisis, composer sticky visible EN390/BN360, 999 repetition
cut (button + spoken caption only; card/disclosure/help de-duplicated).
Gates: full suite exit 0 (164 files), companion targeted 21 pass,
lint 0 errors/1 pre-existing, i18n 409/409, build ok, bundle
entry 211.8/214 panicMode 7.6/8.0 precache 465.5/500, 0 companion
precache assets. Screenshots polish3-*.png visually checked.
Pending: Abid preview approval, BN native review, device check,
licence voice decision, beta/feedback channel, rebase+PR approval.
