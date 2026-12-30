# Screen-reader journey QA (#339)

Status: automated fixes landed in the #339 PR; **real screen-reader
pass is still pending** — no NVDA/VoiceOver/TalkBack run has been done
yet, so no pass is claimed here.

## What already existed (audited 2026-12-30)

- Skip link to the single `<main id="main-content">` landmark (#184).
- Route changes move focus to `<main>` and announce the screen name
  politely in EN/BN/Roman via the i18n table.
- Chat replies are announced once when complete (`liveReply` polite
  region), never token-by-token; history on first load is not announced.
- `useModalDialog`: initial focus, Escape, Tab trap, scroll lock,
  focus restore to opener.

## Gaps fixed in #339

1. **Overlay stack** — panic over chat and emergency over panic can
   stack, but every open dialog handled Escape/Tab, so one Escape
   could close two layers and the first close unlocked body scroll.
   Now only the topmost dialog handles keys, scroll unlocks when the
   last dialog closes, and focus returns to the opener, else the
   dialog below, else `<main>` — never `<body>`.
2. **Repeat announcements** — returning to a screen (or receiving a
   reply) with the same text as the last announcement did not
   re-announce, because the live region content never changed. The
   region is now cleared first, then set on the next frame.
3. **Streaming partials** — the in-progress streamed/safety bubble is
   `aria-hidden`; the completed reply is announced once via the live
   region, so browsing mid-stream never reads half a reply.

## Live-region policy

- Route change: polite, screen name only, focus to `<main>`.
- Chat: polite, completed reply once; typing/thinking is a status,
  tokens are never announced.
- Crisis/emergency overlays: modal dialog semantics, labelled,
  exactly one visible `tel:999` per surface; Kaan Pete Roi
  09612-119911 daily 3pm–3am, never described as free/24-7.
- Bangla announcements use the Bangla string with আপনি register;
  Roman Bangla mode announces the Roman string.

## Device checklist (record date/device/SR/browser, PASS/FAIL each)

Run EN and Bangla. Never call 999 while testing.

1. Open app → dashboard: skip link first, landmarks/heading order sane.
2. Tab switch Home → Chat → Check-in → Settings: each screen announced
   once, focus lands on main, no silence, no double announcement.
3. Return to the previous screen: announced again even if same name.
4. Chat: send a message; thinking status, then completed reply
   announced once completely; no token spam while streaming.
5. Open Panic overlay from chat; Escape closes panic only, focus back
   in chat (not body). Open emergency over panic; Escape closes
   emergency only, focus back in panic.
6. More drawer open/close: focus in, Escape out, focus returns to trigger.
7. Check-in save: confirmation announced; settings toggle announced.
8. Rotate / resize: focus and announcement state survive.

Targets: TalkBack + Chrome (Android), VoiceOver + Safari (iOS),
NVDA + Chrome/Firefox (desktop). File findings per row; a row is PASS
only with a named device + screen reader.
