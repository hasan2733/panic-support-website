# Data-saver crisis mode (#388)

A standalone text-first crisis page for weak connections:
**`/crisis.html`** (`public/crisis.html` + `public/crisis.js`).

- 999 first, then every verified helpline from `src/data/helplines.ts`
  with its honest hours/cost label (Kaan Pete Roi 09612-119911, daily
  3pm–3am, not 24/7, not described as free).
- Breathing (in 4, out 6 — same counts as the guided audio script)
  and 5–4–3–2–1 grounding as pure text.
- Complete EN and BN (real Bengali script), toggle inside the page,
  sharing the app's `psw_language` choice. With JavaScript off, both
  languages show and every `tel:` link still works.
- Clear exit back to the full app, plus a "turn off data-saver mode"
  control on the page itself.
- No images, audio, AI calls, map tiles or web fonts: the only
  subresource is the same-origin `/crisis.js` (external because the
  CSP forbids inline scripts). System fonts only.

## Opt-in and suggestion

- Settings → "Data-saver crisis mode" turns it on. While on, the
  panic/help entry points (and the `?panic=1` deep link) open
  `/crisis.html` instead of the Calm space overlay.
- On a slow connection (`navigator.connection`: `slow-2g`/`2g`,
  save-data, or very low 3g downlink) the shell suggests the mode
  once; dismissing is remembered.
- The preference (`psw_data_saver`, see `src/lib/dataSaver.ts`) is
  device-local: same for guests and signed-in users, never exported
  or synced, kept across wipe/logout.

## Budget (CI-enforced)

The whole transferred critical path is the two files above. Budget:
**< 50KB** (`crisisRoute` in `bundle-budgets.json`, gzip bytes like
the other budgets). `npm run check:bundle` runs in CI after the
build and fails above the budget; `src/lib/dataSaver.test.ts` also
asserts raw + gzip size, no external requests, 999-first ordering,
and that every verified helpline number/hours string appears.
Measured at introduction: about 17kB raw / 6kB gzip total.

## Offline

Both files are in the service-worker precache (`PUBLIC_SHELL` in
`src/pwa/precache.ts`), and navigations to `/crisis.html` serve the
cached copy with a background refresh, so the page opens offline
after the first visit and never overwrites the cached app shell.

First-hit guard (#542): a returning visitor once got the SPA shell
on the first `/crisis.html` open (no numbers; reload was fine) —
the shell had been stored under the crisis path, then background
refresh repaired it. The worker now validates the standalone
marker/`tel:` links before caching or serving the crisis page (and
the script), evicts and bypasses a poisoned entry with an
HTTP-cache-reloading fetch plus one cache-busted retry, and serves
its own emergency-numbers fallback if the standalone page cannot
be obtained — a crisis URL never renders the SPA. Install
precaches per asset with bounded retry (#516) and validates the
crisis page/script bodies before storing them for the same reason
(an SPA-shell body is never stored; a network failure is critical), the shell cache version was bumped so pre-fix caches are
dropped on activate, and hosting sends `no-store` for
`/crisis.html`/`/crisis.js`. An already-controlling pre-fix worker
cannot be retroactively changed: the guard takes effect once the new
worker activates (update prompt accepted, or all tabs closed).

## 2G test method (manual evidence)

1. Build and serve: `npm run build && npm run preview`.
2. In Chrome DevTools → Network, enable throttling "Slow 3G" or a
   custom 2G profile (50kbps down / 20kbps up, 500ms RTT), disable
   cache, and open `/crisis.html` in a fresh profile.
3. Expected network log: exactly two requests (`crisis.html`,
   `crisis.js`), total transferred well under 50KB, no image/audio/
   font/AI/map requests; 999, helplines and breathing text visible
   without waiting for anything else.
4. Reload with "Offline" throttling after one online visit: the
   page still opens from the precache.
5. Toggle বাংলা/English and confirm every section switches; use
   "Exit to full app" to return.
