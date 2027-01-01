# Companion 3D avatar (Joya / Joy) — opt-in beta, screenshot gate pending

Date: 2026-12-29 (Asia/Dhaka). Status: **built and screenshot-proven as a
real-time 3D rig; wired into CompanionPrototype as an explicit
opt-in toggle (Controls > 3D beta), default OFF.** The shipped 2.5D
portraits stay default + fallback until Abid approves the gate
screenshots; turning 3D on is the user's own tap, never automatic. Nothing here
changes guest access, the single 999 + Kaan pill, or the composer.

## Honest quality verdict

The 3D characters are original parametric humans built in Blender
4.2.8 + MPFB2 2.0.18 from CC0 MakeHuman assets. They read as
Bengali adults in a teal jamdani-motif kurti top (Joya, long black
hair) and a deep-green polo (Joy, short black hair), with warm
medium-brown skin and dark-brown eyes. They are **game-character
quality, not photoreal / GTA-grade**: skin and hair are visibly
synthetic at phone size, Joya's kurti is sleeveless (the modelled
sleeve tubes detached from the posed arm in every iteration and were
removed rather than shipped broken), and the 2.5D portraits still
win as stills. What 3D wins is motion: real blink, gaze saccades,
head micro-motion, expression morphs and viseme lip-sync with
teeth/tongue, all driven by the live voice pipeline.

Recommendation: keep 2.5D default; offer 3D only as an explicit
opt-in beta behind Abid's screenshot approval. Rejecting 3D and
keeping 2.5D is a successful gate outcome.

## What was built

- `src/features/companion/avatar3d/Avatar3D.tsx` — drop-in renderer
  with the same props as `Avatar2D`. Renders 3D only when a caller
  passes `modelUrl` or `enable3D` (per-companion
  `/companion/3d/<id>.glb`). On lowData/offline, WebGL2 failure,
  model error, or sustained <20 fps it falls back to Avatar2D, so
  the stage never blanks.
- `src/features/companion/avatar3d/avatar3dEngine.ts` —
  dependency-free WebGL2 GLB renderer (no three.js, so no new bundle
  dependency; reached only via dynamic `import()`, never in the
  entry bundle or PWA precache). Morph deltas (incl. Blender sparse
  accessors) are packed into an RGBA32F texture and blended in the
  vertex shader. ACES tone mapping, wrap-diffuse + fresnel SSS for
  skin, three-point studio lighting, DPR capped at 2 (phone-size) / 1.5 (large), pauses
  off-screen/hidden, FPS watchdog, full dispose.
- `public/companion/3d/joya.glb.b64` (1.57 MB decoded,
  sha256 `47deedf9087fe04a71746c24d0134fd5133db97b04fa30963996e2ff5d62f3a9`)
  and `public/companion/3d/joy.glb.b64` (1.34 MB decoded,
  sha256 `f9c17a75756ac33cc79ba11e53b67a507103dc4ba53733c83b0b75a54e5bb49f`).
  Shipped as base64 text (`.glb.b64`, ~2.10/1.79 MB on the wire,
  decoded in the engine) following this repo's binary-asset posture.
  Lazy, chosen-character-only, never precached. Texture pass
  2027-01-01 (`avatar3d/build/optimize_glb.py`: hair PNG-8, cloth
  768 q80; geometry/morph bytes verified identical) cut
  1.93→1.57 MB and 1.68→1.34 MB. **Still above the ≤1.2 MB
  target** — geometry + 24 morphs alone are ~1.0 MB, so the rest
  needs meshopt/quantisation or decimation in the Blender build.
- `src/features/companion/avatar3d/preview.html` + `previewMain.tsx`
  — screenshot-gate harness (not imported by the app): 3D vs 2.5D
  side by side, expression/state/blink/gaze/progress query params,
  one 999 + Kaan pill overlay.
- `src/features/companion/avatar3d/build/` — reproducible build
  scripts (`prep_textures.py`, `build_characters.py`).

**Coordinator note:** the stale `.gitignore` avatar3d line was
removed and the opt-in toggle (default off) wired at integration;
Abid's gate decision still decides whether 3D ever becomes default.

## Lip-sync connection (voice amplitude + viseme)

Same wiring as Avatar2D, no new coordinator contract:
`spokenText` (exact caption/TTS text) → Avatar2D's
`visemeSequence`/`visemeAtProgress` timeline (EN / BN script /
Roman Bangla), positioned by `progressRef` (MP3 clock) or
`speechStartedAt` + `speechDurationMs`; mouth-opening **amount** is
scaled every frame by the live voice amplitude in `mouthRef`
(`voice.ts` onAmplitude), with fast attack / slower release.
Shapes map to Meta viseme morphs (`viseme_aa/E/I/O/U/PP/CH`) +
`jawOpen`/`mouthPucker`/`mouthStretch*`; teeth/tongue translate
with the jaw. Guide/crisis mode forces the concerned expression
(soft brow + lip press, never wide-eye startle, never smiling).
This is viseme-lite, not true phoneme lip-sync — same honest limit
as 2.5D. Screenshot proof: closed / ee / open frames are clearly
distinct with teeth and tongue visible.

## Characters (original, parametric — no real person's likeness)

Recorded MPFB macro sliders (race asian/caucasian/african
0.62/0.18/0.20 for both):

- Joya: gender 0.0, age 0.46, muscle 0.40, weight 0.47,
  proportions 0.55, height 0.44, cupsize 0.45, firmness 0.55.
  Detail targets: head-oval 0.45, cheek volume +0.25, chin width
  −0.15, nose width/flare +0.15/+0.10, lip height +0.20, eye scale
  +0.15 (full list in `build_characters.py`).
- Joy: gender 1.0, age 0.46, muscle 0.52, weight 0.48,
  proportions 0.52, height 0.52. Detail targets analogous.

Assets (all CC0; pack pages are the licence proof, per-asset
headers checked where present):

| Part                           | Asset                                                                                                                             | Source pack                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Base mesh + targets            | MPFB2 bundled                                                                                                                     | CC0 (add-on code GPLv3, build-time only) |
| Joya skin                      | `cutoff3d_indian_female_enhanced`, retoned warm brown                                                                             | Skins 01 (CC0)                           |
| Joy skin                       | `young_asian_male`, retoned to match                                                                                              | System assets (CC0)                      |
| Hair                           | `long01` (Joya), `short02` (Joy), near-black                                                                                      | System assets (CC0)                      |
| Eyes/brows/lashes/teeth/tongue | high-poly eyes (brown, iris darkened), eyebrow002/003, eyelashes02/01, teeth_base, tongue01                                       | System assets (CC0)                      |
| Joya outfit                    | `toigo_shift_dress` geometry retextured as deep-teal kurti with tonal jamdani diamond motif + hem border (original texture paint) | Dress 01 (CC0)                           |
| Joy outfit                     | `namuhekam_male_polo_shirt` (real polo collar/placket), repainted deep green, no logo                                             | Shirts 01 (CC0)                          |
| Face morphs                    | 24 kept: 7 Meta visemes + blink/squint/brow/jaw/smile/frown/pucker/stretch/cheek                                                  | Visemes 02 + Faceunits 01 (CC0)          |

No anime/VRoid, Mixamo, MetaHuman, Ready Player Me, Rocketbox or
marketplace models. No orna/bindi (Abid's choice, not added
silently). Credits line for the app if 3D ships: "Joya and Joy are
original fictional characters built from CC0 MakeHuman/MPFB
assets; their voices are AI-generated." (+ BN after native review.)

## Rebuild

```bash
# Blender 4.2.8 portable + MPFB2 extension + CC0 packs
# (system, skins01, shirts01, dress01, visemes02, faceunits01)
# unpacked under .avatar3d-tools/assets/
python3 prep_textures.py
blender -b --factory-startup --python build_characters.py -- both
# -> out/joya.glb, out/joy.glb  (copy to public/companion/3d/)
```

## Direction A (soft realistic) — Abid's pick, 2027-01-01

Abid chose **Direction A — soft realistic** for both characters
(original fictional Bengali adults, never his likeness; Joya fully
sleeved/modest, no bindi). Poster assets ship at
`public/companion/{joy,joya}-poster.webp.b64` (base64 text, like
the GLB models — binary assets travel as base64 in this repo) and show
while the 3D model loads. Best-feasible in-engine steps landed
2027-01-01: softer frontal key + wider skin wrap, deep-teal
panjabi tone for Joy's covered shoulders (Joya's shader sleeves
already teal), gentler chin AO + wider neck-seam repair, capped
mouth-open (jaw ≤0.30), softened brow-down (no stern read), dead
morph names removed. **This is not photoreal and not a Blender
rebuild.** Remainder that only a Blender/MPFB rebuild can do:
sculpted wavy hair + alpha hair cards (current solid shell),
modelled sleeved kurti/panjabi meshes (current shader coverage),
hand-painted skin texture, orna drape, meshopt/quantisation to
≤1.2 MB. Until that rebuild passes Abid's phone check, 3D stays
opt-in beta and 2.5D stays default.

## Entry states + lip-sync (2027-01-01)

Entry is a named status end-to-end (`avatar3d/avatar3dEntry.ts`):
`loading` (pill + % + poster, 20 s timeout, chunked decode, shared
model cache), `ready` (only after the first rendered frame),
`error` (visible pill + 44 px Retry; one silent auto-retry heals
the first-load race; failure never latches across companion
switch), `blocked-low-data` / `blocked-offline` (gate reason in
place, EN/BN). The coordinator mirrors the same status for its
chip/status line.

Lip-sync (`src/features/companion/lipSync.ts`, shared 2D+3D):
7 shapes (closed/ff/ch/ee/oo/open/wide), Bengali orthographic-
syllable segmentation (কি → ee directly; closure/ff/ch onsets only
where lips visibly move), ~55 ms min-hold, 30 ms anticipation,
60 ms coarticulation blend into 3D morphs, shape-capped amount on
synthetic-amplitude routes (device/cross-origin TTS); the MP3
route keeps real AnalyserNode amplitude + `currentTime` clock.
Selector drift measured at 60 fps against the weighted timeline
(EN/BN/Roman greetings): **median 20–23 ms, p95 28–30 ms** —
inside the ≤60/≤120 ms targets at selector level. Real
mouth-vs-audio drift is **unmeasured** (needs forced alignment /
device recording); do not quote the selector numbers as audio sync.

## Gate checklist for Abid

1. Neutral/smile/concerned/blink/gaze + talking frames at 390 px,
   side-by-side vs shipped 2.5D (preview harness `compare=1`).
2. Decide: opt-in 3D beta, keep 2.5D only, or iterate (sleeves,
   hair, skin) before any beta.
3. Real-device check (his step): FPS/heat on his phone, EN/BN
   lip-sync against approved voices, crisis state, guest mode,
   reduced motion, WebGL failure → 2.5D.
