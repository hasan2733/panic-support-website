# Asset licence notes

> DRAFT — pending Abid Hasan approval. Voice route decision pending
> (see below); do not treat voice files as cleared until recorded.

The MIT licence in `LICENSE` covers this project's **code**. The assets
listed below are **not** offered under MIT and are not sublicensed to
you. Reuse them only under their own terms, described here. If you fork
this project, replace these assets with your own or obtain the relevant
rights yourself.

## Companion portraits — Joya and Joy

- **Files:** `public/companion/` portrait images (neutral, speaking,
  blink, concerned, and viseme variants for Joya and Joy).
  `[PLACEHOLDER: confirm final file list / paths at commit time]`
- **What they are:** AI-generated images of original fictional
  characters created for this project with Meta's Muse image tool.
  They are not based on any real person's photo or likeness, including
  the project author's.
- **Terms relied on:** Muse Supplemental Terms of Service, effective
  22 Dec 2026, https://muse.ai/terms — the creator retains the
  intellectual property rights they have in content created with Muse.
  Those terms do not expressly grant commercial or sublicensing rights.
- **How they are shared here:** for use in this free, non-commercial
  app only. No commercial reuse, no resale, and no claiming Joya or Joy
  as your own characters.
- **AI disclosure:** these portraits are AI-generated. The app discloses
  this to users. Any AI-generated markings or metadata in the files
  must not be removed.
  `[PLACEHOLDER: confirm markings/metadata status after WebP conversion]`
- **Commercial use later:** if this app is ever commercialised (ads,
  paid tiers, sponsorship tied to the companion), these portraits must
  be regenerated through a route with express commercial rights or
  replaced, and this note updated, before that launch.

## Companion fixed-line voice audio

- **Files:** `public/companion/` fixed-line MP3s (264 files counted
  2026-12-29: Joya/Joy × English/Bangla). `[PLACEHOLDER: confirm final paths]`
- **What they are:** synthetic speech, not recordings of any real
  person. Voices: Microsoft neural voices Aria and Andrew (English),
  Nabanita and Pradeep (Bangla, bn-BD). The app labels these voices as
  synthetic. The voices themselves remain Microsoft's; this note grants
  no rights in the voices.

### Voice route — DECISION PENDING (Abid)

> **PLACEHOLDER — Abid decision pending.** The current files were
> generated via the unofficial `edge-tts` client against Microsoft
> Edge's online voices (V2 grey-area route). Microsoft has not
> expressly granted redistribution rights for this route. This file
> does **not** claim Azure generation or Azure Product Terms cover.
> Before public launch Abid must choose: (V2) explicit written
> grey-area acceptance for this free, non-commercial app on the same
> posture as this project's Learn audio — replaced if Microsoft
> objects or if the app is commercialised, do not redistribute as
> your own, do not use commercially — or (V1) regenerate through a
> route with express rights and update this note. Until that choice
> is recorded, treat the MP3s as not cleared for redistribution.

## Other audio

Learn-chapter audio elsewhere in this repository follows the same
posture as the companion voice option chosen above. See
[docs/AUDIO-LICENSING.md](docs/AUDIO-LICENSING.md) for the current
inventory, the 252-line fixed-voice manifest, and the dry-run
regeneration/validation pipeline. The voice-route decision above
remains pending; the pipeline does not change it.

## Companion 3D models — Joya and Joy (opt-in beta, not default)

- **Files:** `public/companion/3d/joya.glb.b64` (1.93 MB) and
  `public/companion/3d/joy.glb.b64` (1.68 MB). Lazy-loaded only if the
  user opts in to 3D; never precached. The shipped 2.5D portraits
  remain the default and fallback. Full build/provenance record:
  `docs/companion-3d-avatar.md`.
- **What they are:** original fictional Bengali adult characters,
  built parametrically by the maintainer in Blender 4.2.8 with the
  MPFB2 add-on (add-on code GPLv3, used at build time only; no MPFB
  code ships in the app). Not based on any real person's photo,
  scan or likeness. No anime/VRoid, Mixamo, MetaHuman, Ready
  Player Me, Rocketbox or marketplace models are used.
- **Base assets (CC0 1.0, no attribution required):** MPFB2 bundled
  base mesh/targets; MakeHuman system assets (hair `long01` /
  `short02`, high-poly eyes, eyebrows, eyelashes, teeth, tongue,
  Joy skin `young_asian_male`); Skins 01 pack (Joya skin
  `cutoff3d_indian_female_enhanced`); Shirts 01 pack (Joy polo
  `namuhekam_male_polo_shirt`); Dress 01 pack (Joya kurti-top
  geometry from `toigo_shift_dress`); Visemes 02 and Faceunits 01
  packs (face morph targets). Source:
  files.makehumancommunity.org asset packs (CC0 stated on the pack
  pages; per-asset CC0 headers verified in-file where present —
  the Indian-female skin's `.mhmat` carries no in-file header, so
  reliance there is on the Skins 01 pack page).
- **Original work on top:** recorded parametric slider values,
  retoned skin/hair/eye textures, original kurti jamdani-motif and
  polo repaint textures, posed/cropped bust geometry. Credits line
  shipped with the feature if it leaves beta: "Joya and Joy are
  original fictional characters built from CC0 MakeHuman/MPFB
  assets; their voices are AI-generated."
- **Redistribution posture:** the CC0 base assets may be reused by
  anyone under CC0; the character designs as assembled are project
  assets under the same posture as the portraits above — replace
  them in forks rather than assuming a grant.

## Provenance records

Prompts, original portrait files, the fixed-line manifest, and the
terms URLs/dates relied on are kept by the maintainer.
`[PLACEHOLDER: public docs path, or "available on request"]`

## Approval

- [ ] Abid Hasan approved this file's wording.
- [ ] Voice option chosen and recorded by Abid (V2 grey acceptance or V1 regeneration).
- [ ] File lists/paths confirmed against the committed tree.
- [ ] Portrait AI marking/metadata check done.
- [x] README licence section links to this file (2026-12-29, wording approval still pending).
- [ ] Re-check Muse terms and Azure Product Terms on any
      commercialisation.

*This note is a plain-language summary for contributors, not legal
advice.*
