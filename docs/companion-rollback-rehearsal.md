# Companion rollback rehearsal — local checklist

Level 1 (flag flip, preferred): set `COMPANION_ENABLED = false` in
`src/App.tsx`, build, deploy. Verify: Chat/Calm/Settings entries gone,
`?companion=1` deep link safe (no panel, no crash), crisis surfaces
unchanged (999/Kaan), companion caches purged
(`purgeCompanionCaches` on flag-off), help chunk unreachable.
Re-enable: flip back to `true`, rebuild, chooser/panel return,
choice/prefs still local-only.

Level 2 (full revert): revert companion commits + remove
`public/companion/` assets + ASSETS-LICENCE.md; rebuild; precache
grep zero companion assets; bundle budgets back to pre-companion.

Level 3 (data incident): flag off first, purge caches, rotate any
exposed credential, honest user notice EN/BN (আপনি), helplines
999 first + Kaan Pete Roi 09612-119911 daily 3pm–3am.

Rehearsal log: record date, flag values, build/bundle numbers,
screenshots (entries absent/present, deep link, crisis pill),
who authorised the flip. Abid pre-authorisation: PENDING decision.
