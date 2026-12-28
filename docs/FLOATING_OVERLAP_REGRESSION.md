# Floating / tab-bar overlap regression checklist (#139)

Run this whenever the app shell, bottom navigation, chat composer, sticky
header/footer, or any floating action changes. The goal: floating or fixed
chrome never covers a textarea, send/save/delete button, or other primary
control, safe-area insets are respected, and panic help stays one tap away.

## What the code does today (verified against main)

- There is no separate floating "Need help" button in the current shell.
  Help entry points are the sticky header (`src/components/AppHeader.tsx`,
  top safe-area padding), the desktop sidebar / mobile bottom bar
  (`src/components/TabBar.tsx`), and the chat panic shortcut bar
  (`PanicShortcutBar` in `src/components/AIChat.tsx`).
- Mobile tab bar (`TabBar.tsx`): `fixed inset-x-3 z-40 lg:hidden`, inline
  `paddingBottom: env(safe-area-inset-bottom)`. On the chat screen it is
  `compact` (`bottom-2`) and hides at viewport height <= 600px
  (`[@media(max-height:600px)]:hidden`) so the keyboard/composer keep room.
- More sheet (`TabBar.tsx`): sits above the bar at
  `bottom-[calc(5.5rem+env(safe-area-inset-bottom))]`
  (`4.1rem` in compact/chat mode).
- Page content reserves room for the fixed bar via `.tabbar-pad`
  (`src/index.css`, applied by the page wrapper in `src/components/ui.tsx`):
  `padding-bottom: calc(6.5rem + env(safe-area-inset-bottom))`,
  `7rem` at <= 380px wide, `3rem` at >= 1024px (sidebar instead of tab bar).
- Chat shell (`src/App.tsx`): `h-dvh` flex column, bottom padding
  `calc(3.25rem + env(safe-area-inset-bottom))` below `lg`, `lg:pb-0`;
  header hides at height <= 600px. No footer on the chat screen.
- Chat composer (`AIChat.tsx`): in-flow (not fixed) row with prompts / mic /
  textarea / voice-replies / send, wrapper bottom padding
  `pb-[max(0.25rem,env(safe-area-inset-bottom))]`. The panic shortcut bar
  sits directly above it with a one-tap `tel:999` "Call 999" link.
- Routine reminder banner (`src/App.tsx`): fixed above the tab bar at
  `bottom-[calc(5.5rem+env(safe-area-inset-bottom))]` on mobile
  (`lg:bottom-6 lg:right-6` desktop card).
- SW update prompt (`src/pwa/registerServiceWorker.ts`): base
  `bottom: calc(env(safe-area-inset-bottom) + 96px)`; when the chat
  composer is on screen it anchors 224px up (above composer + panic bar
  + compact tab bar), and it hides entirely while any textarea/input is
  focused (keyboard open), returning on blur.
- Footer (`src/components/AppFooter.tsx`): bottom padding
  `calc(7rem + env(safe-area-inset-bottom))` below `lg` so footer links
  clear the tab bar and home indicator; `lg:pb-10` on desktop.
- Keyboard focus stays clear of sticky/fixed chrome: `src/index.css` gives
  focusable elements `scroll-margin-top: 4.5rem` and
  `scroll-margin-bottom: 7rem`.
- Automated guards: `src/components/TabBar.test.tsx` (mobile nav fixed +
  safe-area style, compact hide rule, More-sheet offset) and
  `src/components/AIChat.ui.test.tsx` (composer safe-area class, textarea +
  send in one row, panic bar Call 999 `tel:999`).

## Viewport matrix

Check every screen below at each width. Heights matter too: repeat the
360px column at a short height (<= 600px, e.g. keyboard open / landscape).

| Width | Represents | Chrome expected |
| --- | --- | --- |
| 360px | small phone | bottom tab bar (compact on Chat), no sidebar |
| 768px | tablet | bottom tab bar (still below `lg`), wider content |
| 1280px | desktop | left sidebar, no bottom tab bar, `.tabbar-pad` 3rem |

Desktop audit at 1920px passed on 2026-12-28 (sidebar layout, controls
reachable, 999 reachable). Mobile/tablet widths could not be resized in
the audit browser, so the 360px and 768px columns still need a manual
device / device-emulation check — do not mark them passed from desktop
evidence alone. Record date, device/browser, and EN/BN for each pass.

## Screens (all 7, every width)

- [ ] Dashboard (Home) — scroll to the very bottom: last card/action fully
      above the tab bar; nothing hidden behind it; footer links tappable.
- [ ] Notes (Journal) — textarea and save/delete controls reachable;
      with the keyboard open the focused field and its actions are not
      covered by the tab bar.
- [ ] Practice — primary start/pause/stop controls tappable at the bottom
      of the scroll; audio controls not covered.
- [ ] Learn — lesson list end and any sticky reader controls clear of the
      tab bar; MCQ answer/next buttons tappable.
- [ ] Chat — composer textarea + send visible and tappable; panic bar
      "Call 999" visible without scrolling and one tap dials (`tel:999`);
      keyboard open (height <= 600px): compact tab bar hides, composer and
      panic bar stay visible, transcript still scrolls.
- [ ] Faith Corner (More > Faith) — last reading/action controls clear of
      the tab bar at scroll end.
- [ ] Settings (More > Settings) — save/delete/sign-out controls at the
      bottom reachable; trusted-contact add/remove buttons not covered.

## Cross-cutting checks (every width)

- [ ] Floating/fixed chrome (tab bar, More sheet, sticky header, update
      prompt) never covers textarea, send, save, delete, or primary
      action controls; the covered-control test is a real tap/click, not
      just visual clearance.
- [ ] Safe area: on a notched phone (or emulation with non-zero insets),
      tab bar, More sheet, chat composer, and header respect
      `env(safe-area-inset-bottom/top)` — no control sits in the home-
      indicator / notch zone.
- [ ] Panic help one tap: from every screen, Calm space / emergency /
      Call 999 is reachable in one tap without scrolling (header on
      mobile, sidebar on desktop, panic bar in Chat). Do not actually
      place a 999 call while testing — verify the link target only.
- [ ] Routine reminder banner (when due) sits above the tab bar, its
      Taken/Done, Snooze and Dismiss buttons tappable, safe-area clear.
- [ ] SW update prompt never covers the chat composer or panic bar:
      on Chat it anchors above both; focusing the composer (keyboard
      open) hides it; blur brings it back. Refresh/Later still tappable
      on non-chat screens.
- [ ] Footer links (About/GitHub/Portfolio/credit) fully tappable at
      scroll end, clear of tab bar + home indicator.
- [ ] More sheet opens above the tab bar, all items tappable, Escape /
      backdrop / select closes it and focus returns to More.
- [ ] Keyboard-only: Tab through each screen; focused control is never
      hidden under the sticky header or fixed bottom bar
      (scroll-margin rules above).
- [ ] EN and BN, light and night: labels do not wrap into taller chrome
      that starts covering controls at 360px.
- [ ] No horizontal scroll at any matrix width.
