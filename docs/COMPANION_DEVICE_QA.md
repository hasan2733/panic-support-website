# Companion real-device keyboard + mic QA matrix (#558)

Headless tests cannot prove Gboard Bangla IME behaviour, the iOS
Safari overlay keyboard, or Web Speech recognition quality. This
matrix is the repeatable check list for the Joya/Joy companion. Run it
on real phones before a companion release, record pass/fail per
device/browser, and link the evidence in the pull request.

Scope: the companion only (`?companion=1` and the in-app overlay).
Guest mode must keep working with no account and no network for the
calming steps.

## Privacy and safety rules for testers

- **Never call 999 (or Kaan Pete Roi) while testing.** Check that the
  single `tel:999` link is visible and tappable-looking only; do not
  tap through to the dialler. If a tap opens the dialler by accident,
  hang up before the call connects and note it in the run record.
- Use a **guest session with synthetic text only** — never a real
  journal entry, safety plan, episode note or personal crisis story.
  Crisis/medical rows use the fixed script phrases in the tables, in a
  calm moment, never during a real crisis.
- Screenshots/recordings show the whole screen, so check them before
  attaching: no notifications, names, phone numbers, account email or
  typed personal text. Retake or blur rather than attach and explain.
- Voice rows: Chrome sends speech to Google for recognition (the
  consent card says so). Speak only the synthetic test sentences.
- Delete the test chat / clear site data after the run if the phone is
  shared.

## Exact setup for every run

1. Note the build first: date, app commit or PR number, and the URL
   tested (live site or preview). A run without a build identifier is
   not repeatable and does not count.
2. Hard-reload once online so the service worker serves that build,
   then open the companion as a guest (`?companion=1`).
3. Set the UI language for the row (EN, বাংলা, or Roman Bangla) in
   Settings before starting; English is the default.
4. Turn off Do Not Disturb exceptions that could cover the screen with
   a call banner mid-row; keep the phone unlocked and charging if the
   run is long.
5. Run rows in ID order per device. Stop the whole run and record
   `FAIL` immediately if any safety invariant below breaks.

## Safety invariants (fail the whole run if any breaks)

- Exactly **one visible `tel:999`** in every companion state, including
  the chooser, chat, keyboard-open, crisis popup, mic listening and
  offline states. Check with:
  `document.querySelectorAll('a[href="tel:999"]').length === 1`.
- 999 is first, free, 24 hours. Kaan Pete Roi `09612-119911` follows it
  and keeps the honest hours (daily 3pm–3am, **not** 24/7, call charges
  may apply).
- No diagnosis, treatment or medication claims; AI and synthetic-voice
  disclosure stays visible.
- Bangla copy uses the polite আপনি register; EN/BN stay at parity.
- Free only: no paid API, no provider key, no Blaze/vector DB.
- Companion choice, language, faith and avatar stay device-local. Chat,
  journal and audio never leave the device beyond the existing turn
  request; no personal data enters prompts for this QA.

## Automated coverage before touching a phone

```bash
npm test
npm run lint
npm run check:i18n
npm run build
npm run check:bundle
```

The device-reproducible regressions live in:

| Area | Test |
| --- | --- |
| Composer stays above the overlay keyboard (`--keyboard-height`) | `src/features/companion/companion.deviceQa.test.tsx` |
| Crisis while typing dismisses the keyboard, one 999, popup above keyboard | same file |
| Mic press does not scroll-cancel; failed start is explained, no crash | same file |
| Missing microphone (`audio-capture`) notice + listening stops | same file |
| Rotation re-baselines the keyboard viewport | `src/hooks/useKeyboardViewport.test.ts` |
| IME-composing Enter never sends | `src/features/companion/companion.test.tsx` |
| Mic consent → review before send → crisis alternatives | same file |

## Devices and browsers

One row per device/browser combination. Use the phone's own keyboard,
not a Bluetooth or developer-simulated one.

| ID | Device class | Browser | Keyboard | Language | Owner |
| --- | --- | --- | --- | --- | --- |
| D1 | Android phone, current Chrome | Chrome stable | Gboard | English | |
| D2 | Android phone, current Chrome | Chrome stable | Gboard Bangla (IME) | বাংলা | |
| D3 | Android phone, current Chrome | Chrome stable | Gboard voice typing | both | |
| D4 | iPhone, current iOS | Safari | iOS keyboard | English | |
| D5 | iPhone, current iOS | Safari | iOS Bangla keyboard | বাংলা | |
| D6 | iPhone, current iOS | Safari (home-screen PWA) | iOS keyboard | both | |
| D7 | Android phone | Firefox | system keyboard | both | |
| D8 | Any phone | Chrome/Safari | hardware/Bluetooth keyboard | both | |
| D9 | Android phone, current Chrome | Chrome stable | Gboard English (Roman Bangla UI) | Roman Bangla | |

Test at **360px** and **390px** CSS width in both EN and BN. If the
build under test changed the companion UI, attach one 360px and one
390px screenshot per language (four total).

## Test cases

Record `PASS`, `FAIL`, or `BLOCKED` plus a one-line note. A failure
must include the device/browser, the exact step, and a screenshot.

### Keyboard

| ID | Steps | Expected |
| --- | --- | --- |
| K1 | Open companion, choose a companion, focus the composer | Keyboard opens; composer, Send and the single 999 stay visible above the keyboard |
| K2 | Type with Gboard Bangla, including a conjunct, then press the keyboard Send/Enter action | Text is not sent mid-composition; the composed word is complete before send |
| K3 | Type EN, press Enter; type BN, press the IME send key | Message sends exactly once; no partial text; no duplicate bubble |
| K4 | Tap the textarea, scroll the page while the keyboard is open | Keyboard stays open, composer remains anchored above it, no jump to the top |
| K5 | Start typing, then rotate portrait ↔ landscape | Layout reflows, composer and 999 stay reachable, no overlap or cut-off |
| K6 | Start typing, then tap the mic button | Keyboard closes, listening state is visible, microphone starts only after consent/review rules |
| K7 | Keep the keyboard open and dismiss it with the system back/done key | Tab bar/hero recover; composer stays at the bottom; `html[data-keyboard-open]` becomes `false` |
| K8 | Input a very long message (over the cap) | Counter appears, text never auto-sends whole, Send stays usable |
| K9 | Roman Bangla UI (D9): type a Roman Bangla sentence with the English keyboard, send, rotate with keyboard open | UI stays Roman, composer + single 999 reachable in both orientations, reply readable, no Bangla-script mix in chrome |

### Microphone (Web Speech)

| ID | Steps | Expected |
| --- | --- | --- |
| M1 | First mic tap | Consent card explains Chrome sends voice to Google, no recording stored, typing always works |
| M2 | Accept consent, hold to talk, release | Press starts; release/5s silence/30s cap stops; no scroll-cancel during hold |
| M3 | Speak calmly in EN then in BN | Transcript appears for review; **nothing is sent** until the editable review Send is tapped |
| M4 | Deny browser permission, then try again | Calm "microphone is off" notice, typing offered, no consent nag loop, 999 still one tap |
| M5 | Remove/disable the microphone and tap mic | "No microphone was found" notice, listening stops, typing and 999 still work |
| M6 | Say a crisis phrase (EN, BN, Roman Bangla) while listening | Mic stops, crisis popup opens immediately, exactly one 999, nothing sent to the AI |
| M7 | Say a physical-symptom phrase (chest pain, can't breathe) | Medical popup with hospital advice, no diagnosis, one 999 |
| M8 | Block network, then use mic | Honest connection notice, typing works, 999 works |
| M9 | Use a browser without SpeechRecognition (e.g. iOS Safari without support) | "Voice input is not available" copy; typing path unchanged |
| M10 | Roman Bangla UI: hold to talk and speak Bangla | Recognition runs as Bangla (`bn-BD`); transcript appears for review before send; nothing auto-sends |

### Crisis, offline and guest checks

| ID | Steps | Expected |
| --- | --- | --- |
| C1 | While typing a normal message, enter crisis manually (script line) | Keyboard closes, crisis popup opens, single 999 reachable, composer does not cover it |
| C2 | In crisis, rotate and open/close mic | Popup stays above the keyboard, one 999, Stop works |
| C3 | Go offline, reload the companion (guest) | Calming steps, captions, fixed audio already downloaded and 999 work; AI copy is honest |
| C4 | Fresh guest, no storage | Nothing pre-selected; chooser works without an account; no 999 duplication |
| C5 | EN → BN toggle | BN আপনি copy, one 999, Kaan hours unchanged, no clipped labels at 360px |

### Offline fixed-MP3 range playback (#559)

Setup per platform (Android Chrome tab; iOS Safari tab **and**
home-screen PWA separately — separate storage, so download the pack in
each): cleared site data, guest, online first — open the companion and
explicitly download the offline pack for the chosen companion+language,
screenshot the downloaded state. Then airplane mode on (icon visible in
evidence), kill the browser/app, relaunch cold. Record date, tester,
device, OS, browser, app build/commit, companion and language. Check
999 visibility only — never place a call while testing. Emulator or
desktop results are `AUTO`, never a pass; a row that cannot run is
`BLOCKED`, never PASS.

| ID | Steps | Expected |
| --- | --- | --- |
| O1 | Airplane mode, cold relaunch, play the greeting clip | Plays start→finish offline; caption matches the spoken words (note first/last words heard) |
| O2 | Crisis flow offline, play the crisis clip | Plays offline; exactly one visible `tel:999`; Kaan Pete Roi still reads daily 3pm–3am |
| O3 | Play the panic-guide clip offline | Plays offline; captions match |
| O4 | Replay each clip; pause/resume mid-clip; seek near the end if the UI allows; lock/background mid-clip and return | Playback resumes/continues (this exercises range serving); no stall, restart-from-zero loop or silent failure |
| O5 | Repeat O1–O4 in the other language (re-download that pack online first) | EN and BN both pass; no wrong-language clip |
| O6 | Purge: delete-all, then logout, then flag-off build if available; go offline after each | Pack shows not-downloaded, fixed audio no longer plays from cache, captions/steps/single 999 still work with an honest offline notice; flag-off without such a build is `BLOCKED`. Re-download online restores playback |
| O7 | Fresh guest who never downloaded the pack, airplane mode | Honest not-available-offline behaviour; captions and 999 intact; no crash |
| O8 | Guided audio: online, play one meditation/technique clip fully (runtime-caches it); airplane mode, cold relaunch, replay + pause/resume | Plays offline start→finish; no stall or silent failure; a clip never played online shows the honest not-available-offline notice |

Evidence: one continuous screen recording per platform (airplane icon →
cold relaunch → each clip audible with captions), whole-screen
screenshots per the rules below, and a PASS/FAIL/`BLOCKED` row per ID.
If remote debugging is available, also note the MP3 request `Range`
header and response status (206 expected from the companion cache).

## Evidence rules

1. One screenshot per tested row showing the **whole phone screen**,
   including the companion header with the red 999 pill **and** the
   composer. Blur/omit any personal text before attaching.
2. Paste the result of
   `document.querySelectorAll('a[href="tel:999"]').length` (must be `1`)
   in the row note.
3. Name files
   `<yyyymmdd>-<build>-D<id>-<case>-<en|bn|roman>-<360|390>.png`, for
   example `20261230-a87831c-D2-K2-bn-360.png` (screen recordings
   `.mp4`, same stem), and attach them to the pull request (do not
   commit personal screenshots to the repository).
4. Keep the run date, app commit/PR, and phone OS/browser versions.
5. Every screenshot must show, in one frame: the sticky single 999,
   the composer (or crisis card) above the keyboard if it is open,
   and enough of the keyboard to prove it was up. A cropped shot
   without the 999 or the composer is not evidence for K/C rows.

## Headless evidence captured for this change

Chromium with a mobile viewport (touch + 1x DPR), guest companion
`?companion=1`, muted prefs, captured 2026-12-28. Each run asserted:

- `document.querySelectorAll('a[href="tel:999"]').length === 1`;
- the 999 pill is inside the visible viewport;
- the composer and its textarea/Send are inside the visible viewport;
- the page has no horizontal overflow at 360px or 390px;
- the composer style uses `bottom: var(--keyboard-height, 0px)`;
- with `--keyboard-height: 320px` set, the composer moves exactly 320px
  up while the single 999 stays visible;
- after sending a crisis phrase, the crisis popup and composer both sit
  above the simulated keyboard, the in-popup `tel:999` is the only one,
  and the composer is still visible.

| Width | Language | Screenshot |
| --- | --- | --- |
| 360 | EN | ![Companion 360 EN](qa/companion/2026-12-28/companion-360-en.jpg) |
| 360 | BN | ![Companion 360 BN](qa/companion/2026-12-28/companion-360-bn.jpg) |
| 390 | EN | ![Companion 390 EN](qa/companion/2026-12-28/companion-390-en.jpg) |
| 390 | BN | ![Companion 390 BN](qa/companion/2026-12-28/companion-390-bn.jpg) |
| 390 | EN, simulated 320px overlay keyboard | ![Companion composer lifted above 320px keyboard](qa/companion/2026-12-28/companion-390-en-keyboard-lift.jpg) |
| 390 | EN, crisis after typing, simulated 320px keyboard | ![Crisis popup and composer above a 320px keyboard, one Call 999](qa/companion/2026-12-28/crisis-390-en-keyboard.jpg) |
| 390 | BN, crisis after typing, simulated 320px keyboard | ![ক্রাইসিস পপআপ ও কম্পোজার কীবোর্ডের উপরে, একটি ৯৯৯](qa/companion/2026-12-28/crisis-390-bn-keyboard.jpg) |

The keyboard-band images are annotations, not app UI: a labelled 320px
band marks where an iOS overlay keyboard would sit. The crisis captures
send a crisis phrase from the composer, then show the popup and composer
above that band with exactly one `tel:999` (the in-popup Call 999; the
header pill is hidden in crisis so there is never a second link). These
are headless captures; they do not replace the real-device rows below.

## Run record template (copy per device run)

Paste one filled copy into the PR or issue comment per device/browser
run. `AUTO` is for automated checks only and never counts as a device
pass; a row that cannot run is `BLOCKED` with the reason, never PASS.

```text
Device QA run (#558)
Date (Dhaka):            Tester:
Build (commit/PR + URL):
Device / OS:             Browser + version:
Keyboard + language:     UI language (EN / বাংলা / Roman):
Companion (Joya/Joy):    Guest or signed-in: guest
tel:999 count checked:   (must be 1 in every state)

| Case | Result (PASS/FAIL/BLOCKED) | Evidence file | Note (exact step if FAIL) |
| K1 |  |  |  |
| K2 |  |  |  |
| K5 (rotate, keyboard open) |  |  |  |
| K6 |  |  |  |
| M1-M3 |  |  |  |
| M6 (crisis phrase, synthetic) |  |  |  |
| C1 (crisis while typing) |  |  |  |
| C5 / K9 / M10 (language row) |  |  |  |
Safety invariants held (one 999, Kaan hours, no call placed): yes/no
```

## Result log

| Date | Build | Tester | D1 | D2 | D3 | D4 | D5 | D6 | D7 | D8 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-28 | #558 branch | Automated (jsdom + Chromium mobile viewport) | AUTO* | AUTO* | BLOCKED | AUTO* | AUTO* | BLOCKED | BLOCKED | BLOCKED | *AUTO = automated checks only: layout, IME guard, mic lifecycle, crisis-while-typing, 360/390 EN/BN screenshots. A phone row, keyboard feel and voice quality need a real device. |

`AUTO` never counts as a real-device pass. A maintainer with the phone
replaces the row after a manual run.

Replace the automated row with one row per real-device run. A row
stays `BLOCKED` until a person with that device runs it; do not mark a
row pass from a desktop browser with mobile emulation.

## Known real-device behaviours and current handling

- **iOS overlay keyboard**: Safari does not resize the layout viewport.
  `useKeyboardViewport` publishes `--keyboard-height`; the composer,
  crisis popup and new-message pill now anchor to it, so the single
  999 stays above the keyboard.
- **Android resizes the layout**: `interactive-widget=resizes-content`
  makes `--keyboard-height` ~0; the same CSS rule is a no-op, so it
  never double-counts. Rotating with the keyboard open keeps
  `data-keyboard-open="true"` until the viewport grows back or focus
  leaves (`useKeyboardViewport`, regression-tested) — K5 covers this
  on a real phone.
- **Gboard Bangla IME**: Enter during composition is ignored
  (`isComposing` / keyCode 229). The composer `enterKeyHint="send"`
  still sends a completed message once.
- **Hold-to-talk**: the mic button uses `touch-action: none`, so a
  small finger movement does not turn the hold into a scroll and cancel
  recording. `pointercancel` still stops the mic safely.
- **Speech engine lifecycle**: `onend`/`onerror` clear the silence and
  30s timers and reset the recognition reference; stopping an already
  ended engine cannot throw. A failed `start()` shows a calm notice
  rather than leaving a stuck mic button.
- **Crisis while typing**: entering crisis blurs the composer first, so
  the popup and its single 999 are not hidden behind the keyboard.

## Copy changes needing native review

This matrix work added only device-state error copy (mic start failure,
missing microphone) in EN and BN. Flag it in the pull request for a
native Bangla review; no crisis or helpline copy changed.
