# Audio licensing inventory (#3)

Status: **provenance not yet documented — do not assume the MIT licence
in `LICENSE` covers the audio files below.** This file records what is
known from the repository itself so the maintainer can fill in the
missing provenance; it does not grant or claim any rights.

## Removed legacy meditation audio (formerly `src/assets/audio/`)

Removed on 2026-12-28. These three files were unused — no code imported
or referenced them — and are no longer bundled in this repository, so
their undocumented provenance no longer needs to be resolved for
redistribution. Current meditation playback uses the pre-generated
paragraph audio under `public/audio/en/meditations/` and
`public/audio/bn/meditations/` instead.

Provenance history, for the record: the removed files were
`calm-breathing.mp3` (208.1 s, 1.6 MB), `grounding-meditation.mp3`
(261.7 s, 2.0 MB) and `muscle-relaxation.mp3` (219.1 s, 1.7 MB) —
64 kbps / 24 kHz mono MP3s with an ID3 comment reading "AI Generated";
which generator/service and voice produced them was never documented.
Their spoken scripts remain checked in under `scripts/`
(`calm-breathing.txt`, `grounding-meditation.txt`,
`muscle-relaxation.txt`) and embedded as transcripts in
`src/data/meditations.ts`.

## Streamed recitation audio (not bundled)

Faith Corner streams Qur'an recitation (Mishary Rashid Alafasy) from
third-party hosts; no audio is copied into this repository:

- `download.quranicaudio.com` — `src/data/faith.ts`, `src/components/FaithCorner.tsx`
- `audio.qurancdn.com` — `src/data/faith.ts`
- `cdn.islamic.network` — `src/lib/timedQuotes.ts` (host allow-listed there)

Still needed:

- [ ] Confirm each host's terms allow hotlinking/streaming from a public
      website, and record the source/attribution requirement here.
- [ ] Keep the CSP `media-src` list in `firebase.json` in sync with the
      hosts above; do not add a host without recording it here.

## Synthesized sounds

Calm Games soundscapes are generated in code with the Web Audio API
(`src/components/CalmGames.tsx`) and the spoken exercises use the
browser's speech synthesis; no third-party recordings are involved.
