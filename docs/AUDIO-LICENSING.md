# Audio licensing inventory (#3, #458)

Status: **bundled synthetic audio is documented below but NOT cleared —
do not assume the MIT licence in `LICENSE` covers any audio file in
this repository.** The README licence note points here and to
`ASSETS-LICENCE.md` for companion assets. This file records provenance
and the open clearance decision; it does not grant or claim any rights.
Last inventory check: 2026-12-30, main `d0cd689`.

## Bundled pre-generated audio under `public/audio/` (302 files)

All 302 are `.mp3.b64` (base64 MP3, decoded to a `blob:` URL at
runtime), generated at dev time with the unofficial `edge-tts` client
(`scripts/generate-bn-audio.py`, `src/data/bnAudio.ts`),
loudness-normalized:

| Path | Files | Voice |
| --- | ---: | --- |
| `public/audio/bn/learning/` | 166 | `bn-BD-NabanitaNeural` -6%/-2Hz |
| `public/audio/bn/meditations/` | 45 | `bn-BD-NabanitaNeural` -10%/-2Hz |
| `public/audio/bn/techniques/` | 46 | `bn-BD-NabanitaNeural` -6%/-2Hz |
| `public/audio/en/meditations/` | 45 | `en-US-JennyNeural` -8%/-2Hz |

Together with the 264 companion files below, the repo bundles **566
synthetic audio files**.

### Honest licence status (edge-tts output)

The `edge-tts` client's own licence covers that tool's code only; it
does not grant rights to Microsoft's voices/service or to redistribute
the generated output. No explicit Microsoft grant for redistributing
Edge Read Aloud / `edge-tts` output was found (checked 2026-12-28,
re-checked 2026-12-30). Microsoft's Product Terms grant audio-output
use rights for prebuilt neural voices to **paid-tier** Azure TTS
customers only; the free F0 tier does not carry that express grant,
and upgrading later does not retroactively clear earlier output.
Microsoft Q&A guidance likewise points to a paid Azure AI Speech (S0)
resource as the clear route, and to written Microsoft authorization
for any `edge-tts` workflow:

- https://learn.microsoft.com/en-us/answers/questions/6102333/is-microsoft-edge-tts-permitted-for-commercial-use
- https://learn.microsoft.com/en-us/answers/questions/6085784/commercial-use-of-azure-ai-speech-free-tier-f0-neu
- https://learn.microsoft.com/en-us/answers/questions/6053926/where-can-i-obtain-written-licensing-clarification

So: **this audio is not licence-cleared for redistribution today**,
even though the site itself is free and non-commercial. Do not add
new bundled audio without a clear licence/source recorded here first.

### Clearance route — maintainer decision pending

No route has been chosen or paid for. Options, with trade-offs:

1. **Written Microsoft permission** for the existing `edge-tts`
   output. Free if granted; no published route guarantees a reply,
   and silence is not permission.
2. **Regenerate through paid Azure AI Speech (S0)** — the expressly
   licensed route for prebuilt-neural-voice output, including
   commercial use, with synthetic-voice disclosure. Costs money
   (maintainer decision; companion regeneration pipeline already
   exists, see below), keeps the same voices/quality. Record
   generation records (resource tier, date, voices, character count)
   here if chosen. F0/free-tier regeneration does **not** clear it.
3. **Replace with clearly licensed TTS or human recordings** whose
   licence expressly permits redistribution (check Bangla voice
   quality first; a licence-clean voice users cannot understand is
   not a fix).
4. **Remove bundled audio** and fall back to device speech synthesis
   / streamed online voice only. Free and clean, but loses offline
   fixed-line and guided audio quality/consistency.

Until the maintainer picks one, the honest status above stands and
issue #458 stays open.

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

Terms checked 2026-12-30 against the hosts' own published pages.
Nothing is bundled, rehosted, or downloaded for offline use; playback
streams from the host in the user's browser.

| Host | Published terms (summary) | Attribution |
| --- | --- | --- |
| `download.quranicaudio.com`, `audio.qurancdn.com` (Quran Foundation) | Quran Foundation Developer Terms cover recordings streamed/downloaded directly from its audio hosts (explicitly including `download.quranicaudio.com` and `audio.qurancdn.com`) whether or not the API is used: streaming is allowed, do not rehost, downloaded files kept no longer than 1 week outside the offline-listening conditions. https://api-docs.quran.foundation/docs/tutorials/faq/ and https://api-docs.quran.com/legal/developer-terms/ | Credit **Quran Foundation and the reciter** (shown in the UI, see below) |
| `cdn.islamic.network` (Islamic Network / AlQuran Cloud) | Terms: recitations remain the reciters' copyright; you may stream, embed and download them for personal and educational use; in a commercial product reciters may ask for removal; no express written authorisation for specific use cases; they ask sites to cache audio on their side. https://alquran.cloud/terms-and-conditions | UI credits Islamic Network (AlQuran Cloud) and the reciter; this site is free/non-commercial educational use |

Attribution status in the app: every streamed-recitation player in
Faith Corner — the QuranCard readings, the timed spotlight, Ash-Sharh,
Dua Yunus, and Ism-e-Azam — shows a host-derived credit line in English
and Bangla (`src/lib/recitationCredit.ts`, exact-hostname matching):
**Quran Foundation and Mishari Alafasy** for
`download.quranicaudio.com` / `audio.qurancdn.com`, and **Islamic
Network (AlQuran Cloud) and Mishari Alafasy** for
`cdn.islamic.network`, which is never credited to Quran Foundation.
An unknown host gets no provider credit rather than a guessed one.
This closes the UI attribution gap only; it does not claim licensing
clearance for the bundled audio above, or beyond the hosts' published
terms recorded here.

CSP sync: verified 2026-12-30 — `firebase.json` `media-src` lists
exactly `'self' blob: https://translate.google.com` (companion
online voice, opt-in, see below) plus the three recitation hosts
above. Do not add a media host without recording it here, and do not
record a host here without adding it to the CSP.

## Synthesized sounds

Calm Games soundscapes are generated in code with the Web Audio API
(`src/components/CalmGames.tsx`) and the spoken exercises use the
browser's speech synthesis; no third-party recordings are involved.

## Companion fixed-line audio (Joya/Joy)

264 MP3 files under `public/companion/` (counted 2026-12-29), plus
302 other bundled synthetic MP3s elsewhere in `public/` (566 total
bundled synthetic audio files). Companion voices are Microsoft
neural voices (Aria/Andrew EN, Nabanita/Pradeep BN) generated via
the unofficial edge-tts route; a subset of EN lines used a
JennyNeural route — do not claim all files are edge-tts. Azure
Speech F0 is a planned production route only: it is **not**
licence-clean for the shipped audio and nothing is deployed.
See `ASSETS-LICENCE.md` (DRAFT, pending maintainer approval) for
the voice-route decision. The live online-voice option uses the
unofficial Google Translate TTS bridge (translate_tts), not
Google Cloud, only behind explicit user opt-in.

### What the 264 files are

Latest main has **252 line-level fixed-line MP3s** (65 script lines
with an `audioId`, mapped to the applicable persona/language
combinations: 63 files per persona/language) plus **12 legacy
top-level `public/companion/audio/{persona}-{lang}-{kind}.mp3`
files** still referenced by the older `fixedAudio` fallback. The
252 files are the scope of the regeneration pipeline below; the
12 legacy files are allowlisted in the manifest and are **not**
regenerated.

The issue text says 252. That matches the line-level pack. The
maintainer note about "24 MP3s on old copy" is not reproducible
from latest main: there is no 24-file old-copy set; the only files
outside the 252-line manifest are the 12 legacy top-level files
listed above.

### Fixed-line regeneration pipeline (dry-run by default)

The pipeline is for the maintainer **after** the Azure
account/plan and cost decision. Azure Speech S0 (Standard) is the
clean-licence route under consideration; F0 is the free-tier
alternative if the maintainer chooses it. The script supports either
but does not create an account, choose a pricing tier, request a key,
or embed a key. Dry-run and CI work with no key and no Azure network
calls. The existing licence status and voice-route decision above are
unchanged.

Files:

- `scripts/companion-audio.manifest.json` — 65 lines, 252
  outputs, approved voice, exact caption + SHA-256 per output,
  12 legacy exclusions, and size/duration budgets.
- `scripts/build-companion-audio-manifest.mjs` — regenerate the
  manifest from `scriptLibrary.ts` after script changes
  (`npm run build:companion-audio-manifest -- --write`).
- `scripts/validate-companion-audio.mjs` — parity, caption/hash,
  MP3 frame/duration, size, and precache checks.
- `scripts/regenerate-companion-audio.mjs` — dry-run default;
  `--apply` only.

Dry run (no key, no network, no files written):

```bash
npm run check:companion-audio
npm run regen:companion-audio
```

After the maintainer has chosen the Azure plan/account and accepted
the cost:

```bash
export AZURE_SPEECH_KEY="..."        # from a secret store; never commit
export AZURE_SPEECH_REGION="..."     # e.g. southeastasia
npm run regen:companion-audio -- --apply --confirm-cost \
  --out voice-samples/companion-audio-regenerated
```

The script writes 252 MP3s to the staging directory (63 per
persona/language), one Azure request per output. It prints the
request count. The maintainer owns the subscription and charges.
Review/listen to the staging files, then copy the reviewed files
into `public/companion/audio/<persona>/<lang>/` and run
`npm run check:companion-audio` plus `npm test`.

Azure settings in the manifest:

- Voices: Joya `en-US-AriaNeural`/`bn-BD-NabanitaNeural`; Joy
  `en-US-AndrewNeural`/`bn-BD-PradeepNeural`.
- Rate/pitch: `0%`/`0Hz`; change the manifest only if the approved
  settings differ.
- Output: 24 kHz, 48 kbps mono MP3
  (`audio-24khz-48kbitrate-mono-mp3`), matching the shipped pack.
- Key/region: `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` are read
  from the environment at run time; `AZURE_SPEECH_ENDPOINT` is an
  optional full endpoint override. `.env*` is gitignored; nothing
  is embedded in the repo.

Validation covers:

- 65 manifest lines ↔ 252 files; no missing, extra, duplicate or
  orphan within the manifest; 12 legacy files allowlisted.
- Each output caption equals `lineText` (EN/BN, Bangla আপনি) and
  its SHA-256 matches the manifest. The caption is the generation
  source; exact audio-to-transcript matching still needs a human
  listen or ASR, and native Bangla review remains required.
- Every MP3 is parsed frame-by-frame (no truncation/junk), with
  duration 0.2–120s and sane bitrate/sample rate.
- Total ≤16 MiB, per-file ≤160 KiB; companion audio is never
  precached (`selectPrecacheAssets` guard).
- `npm test` includes the manifest/audio test; CI runs it.

## Licence-clean replacement route (verified 2027-01-01, not yet shipped)

The shipped pack above remains **not licence-cleared**. The free,
licence-clean replacement verified for the Joy/Joya fix is:

- **Bangla:** Piper `bn_BD-google-medium` (16 speakers, 22.05 kHz).
  Current model card (downloaded 2027-01-01): fine-tuned from the
  `hifi_tts_92` base (Hi-Fi TTS, CC BY 4.0); dataset OpenSLR 37
  CC BY-SA 4.0 plus the CMU Indic licence for speaker `rm` (keep
  the CMU copyright notice; simplest is to not use speaker `rm`).
  Older copies fine-tuned from the Lessac voice do **not** qualify
  — check the `MODEL_CARD` training section before generating.
  Source: OHF-Voice Piper commercial-use list and the voice's
  `MODEL_CARD` in `rhasspy/piper-voices`.
- **English:** Kokoro-82M (Apache-2.0 weights/code, female+male EN
  voices, **no Bengali**) or Piper EN voices with clean chains
  (e.g. `en_GB-cori-medium` CC BY 4.0 female, `en_US-joe-medium`
  CC0 male).
- **Engine:** generating audio offline with Piper is fine;
  bundling the Piper/espeak-ng engine in the app needs GPL care.
  The BN model is ~74 MB before ONNX-runtime/phonemiser WASM, so
  in-browser Piper is **opt-in download only**, never auto-bundled
  or auto-downloaded on mobile data. `voice.ts` plans a
  `piper-local` route only when a synthesiser is really installed.
- **Gate before replacing the pack:** native Bangla listening
  check of the chosen male/female speakers (intelligibility,
  আপনি register, pace) plus attribution (CC BY-SA / CC BY / CMU
  notice) in this file, `ASSETS-LICENCE.md`, and in-app credits.
  Until then the edge-tts pack status above stands unchanged.
