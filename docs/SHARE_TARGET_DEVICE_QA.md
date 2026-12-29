# Share target + file handler — remaining device QA (#391)

Status: **implemented; real installed-PWA verification still outstanding.**
The share-target/file-handler import shipped earlier (PR #651): the web app
manifest declares a GET `share_target` and a JSON `file_handlers` entry,
shared text lands in a staging screen and is never auto-saved, and backup
files go through the existing strict import validation (schema, size/row
caps, prototype-pollution/XSS guards, atomic rejection, idempotent merge).
Unit coverage lives in `src/lib/shareImport.test.ts` and the import suites.

Crisis facts, as everywhere: in immediate danger call **999** first. Kaan
Pete Roi 09612-119911 is open daily 3pm–3am (not 24/7; a normal call charge
may apply). Importing never hides or delays those paths.

## What automated evidence can and cannot prove

Automated checks can prove: the manifest entries exist and are well-formed,
staging renders for share parameters at phone widths in EN/BN with nothing
saved before explicit confirmation, and malicious/oversized/invalid backup
fixtures are rejected atomically with calm EN/BN errors.

Automated checks **cannot** prove the installed-PWA behaviour: Android's
share sheet listing the installed app, the OS file-handler association for
`.json` backups, or the exact system dialogs. Those need a real device with
the PWA installed from the production origin. Do not close #391 on
automated evidence alone.

## Device checklist (run on a real Android phone, then iOS if available)

Install the PWA from the production site first; use a throwaway backup file
and shared text with no personal data. Screenshot each dialog (EN and BN)
and attach them to #391.

1. Share sheet: from another app, share plain text → “Panic Support”
   appears as a target → staging screen shows the text, nothing is saved →
   confirm to quick note and to journal (one run each) → cancel path saves
   nothing.
2. Share a URL: staging shows it as text; it is never auto-opened.
3. File handler: open a valid exported backup `.json` from Files/Downloads
   → app opens to import staging → confirm imports; re-import the same
   file and confirm no duplicates.
4. Malicious fixtures via the file handler: renamed executable, huge JSON,
   invalid UTF-8, script-bearing strings, zip/nested payload → each is
   rejected calmly in EN and BN, with no partial import.
5. Guest and signed-in runs of steps 1 and 3; confirm imported data follows
   the same encryption-at-rest and wipe/export behaviour as manual import.
6. Installability unaffected: reinstall/update prompt, offline calm space,
   and the 999-first crisis paths still work after install.
7. Record device, Android/iOS version, browser version and date with the
   screenshots. Note any platform where share target or file handler is
   unsupported (expected on iOS Safari) instead of claiming it works.

## Closing rule

Close #391 only when the checklist above is done on at least one real
Android device (the platform where both APIs exist) with screenshots on the
issue, or when the maintainer explicitly accepts the automated evidence as
sufficient and records that decision on the issue.
