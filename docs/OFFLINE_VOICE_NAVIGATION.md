# Offline Bangla voice navigation — feasibility and support matrix (#455)

Status: **opt-in UI wired, probe-gated; not a general offline claim.** The
fixed command grammar, safety decision rules and on-device support probe
live in `src/lib/voiceNavigation.ts`; `src/components/VoiceNav.tsx` adds a
Settings opt-in (default OFF, device-local `psw_voice_nav`). The mic starts
only on an explicit tap and recognition runs only where
`processLocally: true` reports `available` for the UI language; everywhere
else the UI shows the honest EN/BN unavailable note with tap alternatives.
No cloud fallback, no bundled/downloaded model in this step. Whether a
Bangla (`bn-BD`) on-device pack is actually offered on real Chrome/Edge/
Firefox desktop machines remains **unverified** and is a device-QA item —
until then, do not claim offline Bangla voice navigation works for users.

Crisis facts, as everywhere: in immediate danger call **999** first. Kaan
Pete Roi 09612-119911 is open daily 3pm–3am (not 24/7; a normal call charge
may apply).

## What the feature must guarantee

From #455, restated as hard rules:

1. On-device recognition only. Audio is never recorded, stored or uploaded.
2. Where offline recognition is impossible, the feature says so in EN/BN —
   it never silently falls back to a cloud recognizer.
3. Microphone permission is requested only on an explicit user action, with
   a clear EN/BN explanation. The feature is fully optional.
4. Core screens only, fixed grammar: home/calm space, breathing, grounding,
   helpline, journal, emergency/999 — English, Bangla and Roman Bangla.
5. Voice can never dismiss or bypass emergency guidance. Misrecognition
   fails safe: leaving a crisis screen needs on-screen confirmation, and
   999 stays reachable at all times. Voice never auto-dials.
6. Visible listening state, and a text/tap alternative for every voice
   action. Nothing is voice-only.
7. Model assets lazy-load only when the user enables the feature, within a
   reported bundle/performance budget, free-tier hosting only.

## Support matrix (checked 2026-12-29)

### Web Speech API (`SpeechRecognition`)

| Platform | Recognition exists | On-device guaranteed? | Notes |
| --- | --- | --- | --- |
| Chrome / Edge desktop 139+ | Yes | Only with `processLocally: true` + installed language pack | Default mode sends audio to the vendor's server and fails offline. `SpeechRecognition.available()` / `install()` probe and download the pack; `install()` needs a user gesture. Whether a Bangla (`bn-BD`) pack is offered is **unverified** — it must be probed on real machines, per language. |
| Chrome for Android | Yes | **No** | Server-based recognition; no on-device API. This is the platform most of our users are on, so Web Speech alone cannot deliver offline Bangla voice navigation to them. |
| Safari macOS 14.1+ / iOS 14.5+ | Yes (prefixed) | **No guarantee** | Uses Apple's dictation engine; there is no `processLocally` contract a page can require, and availability depends on Siri/dictation settings. |
| Firefox desktop 160+ | Yes | Yes, on-device only | Ships on-device recognition in 40 languages with no cloud mode. Whether Bangla is among the 40 is **unverified**; not supported on Firefox for Android. |
| Firefox for Android | No | No | No recognition API. |

Sources: MDN browser-compat data as summarised in
<https://textintoaudio.com/speech-recognition-browser-support> and
<https://www.loaiamr.com/blog/on-device-speech-recognition-processlocally>;
on-device explainer at
<https://github.com/WebAudio/web-speech-api/blob/main/explainers/on-device-speech-recognition.md>.

Consequence: a Web-Speech-only implementation could honestly offer offline
voice navigation **only** where `probeOnDeviceRecognition('bn-BD')` returns
`available` (today: some desktop browsers, pending Bangla-pack verification).
Everywhere else — including Android Chrome — it must show the unavailable
note below and keep the tap path. That is a partial feature, not the
phone-first one the issue imagines.

### Bundled WASM speech models

| Option | Download (lazy, one-time) | Bangla | Licence | Risks |
| --- | --- | --- | --- | --- |
| whisper.cpp WASM, Whisper tiny (q5_1) | ~31 MB model + WASM runtime | Multilingual model includes Bengali, but tiny/base Bangla accuracy for short commands is unproven | MIT (whisper.cpp and Whisper weights) | CPU inference in WASM; needs WASM SIMD; seconds of latency on low-end phones; ~31 MB is a heavy download on metered data. Base (q5_1, ~57 MB) is more plausible for accuracy and heavier still. |
| transformers.js + Whisper tiny/base (ONNX) | Tens of MB, quantized | Same accuracy question | Apache-2.0 (transformers.js), MIT weights | WebGPU fast where present, WASM fallback slow; larger JS/runtime footprint; model hosting/cache policy to decide. |
| Vosk / sherpa-onnx Bengali model | ~96 MB for the Bengali model | Dedicated Bengali model exists | Apache-2.0 | Biggest download; browser WASM packaging and grammar-constrained decoding for a 6-command vocabulary are unverified; streaming is a plus. |

Sources: model sizes from the whisper.cpp WASM example
<https://github.com/superultrainc/whisper.cpp/tree/c8d0f5fe9801862bdd7f63a949937a804d02cfb5/examples/whisper.wasm>
and <https://lofttools.com/blog/local-whisper-browser-speech-to-text/>;
Vosk Bengali model listing at <https://wmkeyboard.app/tools/sherpa/>.

None of these fits the current bundle budgets as an always-loaded asset;
all would need explicit opt-in download, cache management, a data-cost
warning in EN/BN, and accuracy testing with real Bangla speakers (including
Roman-Bangla speakers, whose speech a Bengali-script recognizer may
transcribe in Bengali script — the grammar therefore accepts all three
forms) before any claim is made.

## What is implemented now

UI (`src/components/VoiceNav.tsx`, tests `VoiceNav.test.tsx`): in-flow bar
rendered only when opted in; explicit mic tap; visible listening state
(`aria-live`); downloadable pack installs only from its own button;
crisis-leave confirmation; emergency/helpline show the 999 screen and
never auto-dial; tap alternatives for all six targets; transcripts are
component state only, never stored or sent.

`src/lib/voiceNavigation.ts` (unit tests in
`src/lib/voiceNavigation.test.ts`):

- `VOICE_NAV_COMMANDS` — the fixed grammar. Examples: “open breathing” /
  “শ্বাস নেওয়ার ব্যায়াম খোলো” / “breathing kholo”; “helpline” /
  “হেল্পলাইন খোলো” / “helpline dekhao”; “জরুরি সাহায্য” / “joruri sahajjo” /
  “call 999”. There is deliberately **no** close/back/stop/dismiss command.
- `matchVoiceCommand()` — exact/whole-phrase matching only. Empty, unknown,
  negated (“don't open breathing”, “শ্বাসের ব্যায়াম খুলো না”,
  “breathing kholo na”) and ambiguous speech never navigates.
- `decideVoiceNavigation()` — emergency always *shows* the emergency screen
  (999 first) and never auto-dials (`autoDial: false` is in the type);
  leaving a crisis screen requires on-screen confirmation; ambiguous speech
  containing an emergency phrase surfaces help first; no match changes
  nothing.
- `probeOnDeviceRecognition()` / `installOnDeviceRecognition()` — always
  probe/install with `processLocally: true`; no API or an error means
  “unavailable here”, never a cloud fallback. Install is a separate call
  that a future UI may make only from an explicit tap.

## Required EN/BN copy for any future UI

- Enable explanation: “Voice navigation listens only after you tap the
  microphone, and only on this device. Your voice is not recorded, stored
  or sent anywhere.” / “ভয়েস নেভিগেশন শুধু মাইক্রোফোনে স্পর্শ করার পরই
  শোনে, আর শুধু এই ডিভাইসেই। আপনার কণ্ঠ রেকর্ড, সংরক্ষণ বা কোথাও পাঠানো
  হয় না।”
- Unavailable here: “Offline voice navigation isn't available in this
  browser, so we won't use it — your voice will not be sent to a server
  instead. You can tap any screen below.” / “এই ব্রাউজারে অফলাইন ভয়েস
  নেভিগেশন পাওয়া যায় না, তাই আমরা এটি ব্যবহার করব না — আপনার কণ্ঠ
  সার্ভারেও পাঠানো হবে না। নিচের যেকোনো পর্দায় স্পর্শ করুন।”
- Listening state: “Listening… say “open breathing” or tap a screen.” /
  “শুনছি… “শ্বাসের ব্যায়াম খোলো” বলুন, বা পর্দায় স্পর্শ করুন।”
- Confirm leaving crisis: “Leave this screen? 999 stays available.” /
  “এই পর্দা ছেড়ে যাবেন? 999 সবসময় পাওয়া যাবে।”

## Decision that remains (maintainer)

#455 stays open until one of these is chosen and device-tested:

1. **Desktop-first Web Speech**: ship probe-gated UI only where
   `bn-BD`/`en` on-device packs report `available`; accept that Android
   shows the unavailable note. First step: verify Bangla pack availability
   on Chrome/Edge/Firefox desktop with real devices.
2. **WASM model**: accept a 31–96 MB opt-in download (plus runtime),
   choose engine/model/licence from the table, host it within free-tier
   limits, and prove Bangla command accuracy + latency on a low-end
   Android phone before shipping.
3. **Wait**: keep the grammar/probe core, revisit when Android gains an
   on-device API or a small Bangla model is proven.

Recommendation: option 1 as a small honest step only if Bangla packs verify;
otherwise option 3 rather than a heavy download that may not recognise
Bangla commands reliably in a panic moment. Do not ship a cloud fallback
under any option.
