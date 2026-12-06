# Part 29 — Notes and guardian details never print: evidence

Fix for audit finding F7 (Part 29 audit, 5 Dec 2026). The live audit found the
GbeseBook customer-page Notes block printing: `section.sk-detail-notes` stayed
`display: block` in print media. ClassRegister renders the same Notes section
on the student page, plus guardian name/phone as plain `.detail-meta` lines.

## What changed

- `kit/shell.css`: `.sk-detail-notes` added to the print block's hidden
  selector list (the same rule that hides `.sk-no-print`, buttons, forms and
  lists in print). Kit level, so both apps inherit it.
- `apps/classregister/app.js`: the guardian name line, the guardian phone line
  and the Call/WhatsApp actions on the student page carry `sk-no-print`.
  Date of Birth and Age lines are untouched and keep printing.
- Tests: `apps/gbesebook/tests/build38.js` and
  `apps/classregister/tests/build41.js` gained print assertions (Notes hidden in
  print; guardian lines and actions marked no-print; Date of Birth and Age not
  marked no-print; name, phone and entries not marked no-print).
- No schema change. No generated file touched.

## Regeneration check

Reanimate regenerates only `apps/<app>/generated/` (schema.js, db.js,
forms.js) and never touches hand-written files (`app.js`, `index.html`) or the
kit. The changed files are `kit/shell.css` (kit, never regenerated),
`apps/classregister/app.js` (hand-written), the two test files and documents.
`git status` on the final tree shows no change under any `generated/`
directory, so a regeneration cannot remove this fix.

## Proof

`proof/part29-notes-print.mjs` (rig: `audit-v2/rig`, headless Chromium, both
apps, light and dark, 360px and 1280px). Result on the fixed tree: 96 passed,
4 failed. The 4 failures are one rig error, repeated at all four width/theme
combinations: the statement check looks for a `.sk-print-doc` element, which
the GbeseBook statement does not use — it renders its table directly in the
view. The statement screenshot (`proof/part29-shots/gb-light-360-statement-print.png`,
and the same at dark/1280px) shows the statement printing correctly with
letterhead, the Customer Statement table (Kind, Order, Item, Amount, Date,
Outstanding), signed amounts, the totals block and the footer, with no Notes
anywhere. The statement check's "excludes Notes" assertion passes in all four
combinations. The fix itself passes every check: Notes hidden in print on both
customer and student pages; guardian name/phone and Call/WhatsApp hidden in
print; Date of Birth and Age print; the individual student report excludes
guardian details and Notes and carries the date of birth; on screen, Notes and
guardian details still show in both themes; the expanded Customers row shows
Notes on screen and not in print.

Two proof checks are vacuous and are recorded as such rather than claimed:
the customer-page "same order list renders in print as on screen" check uses a
`.sk-order-card` selector that matches nothing (order cards carry no such
class), so it compares absent with absent. The order list itself is visible in
the customer print screenshot.

## Battery

Full both-app battery on the final tree: 74 of 74 suite files exit 0 (the
per-file exit codes are kept outside the repository).

## F8 — the detail-head picture no longer covers the name or contact lines

Script: `proof/part29-header-overlap.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs). Screenshots: `proof/part29-shots/p29-f8-*`.

**What changed.** `kit/shell.css`: the flexible text-column rule is scoped to `.detail-head-top > div:not(.sk-profile-picture)`, and `.detail-head-top > .sk-profile-picture` is fixed at `flex: 0 0 84px; width: 84px`. The cause was that the old rule applied to the picture root as well, so the root shrank below the 84px disc and the disc and its pencil button spilled onto the text.

**Before (PROOF_BASE=1, tree at 534b01b), sq px overlapping name/meta lines.**

| App, width | Disc (screen) | Pencil (screen) | Disc (print) |
|---|---|---|---|
| GbeseBook 320px | 2,415.8 | 1,091.4 | 1,992 |
| GbeseBook 360px | 1,847.5 | 864.7 | 1,414.9 |
| GbeseBook 1280px | 0 | 0 | 0 |
| ClassRegister 320px | 2,846.4 | 1,208.9 | 3,337.8 |
| ClassRegister 360px | 2,640.6 | 1,227.3 | 2,831.1 |
| ClassRegister 1280px | 562.9 | 332 | 0 |

Light and dark gave identical figures. The pencil button is not rendered in print.

**After.** 100 passed, 0 failed (3 widths x 2 themes x 2 apps x screen and print): disc overlap 0, pencil overlap 0, picture root 84px = disc 84px, scrollWidth = innerWidth. Profile page picture and Add Student form picture at 360px: 84px disc with pencil, no overflow, both themes.

**Regeneration check.** Scratch copy at `/tmp/f8-scratch`, `apps/gbesebook/generated/schema.js` rebuilt from the schema's YAML block (`db.js`, `forms.js` unchanged); proof run against it: 100 passed, 0 failed. The rebuilt `schema.js` differs from the committed one in JSON layout and profile-block placement only.

**Battery.** 74 of 74 suite files exit 0 on the final tree.

## F9 — a second Save Attendance tap cannot race the first

Script: `proof/part29-save-race.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs; seed `classregister-170.json`, 170 students). Screenshots: `proof/part29-shots/p29-f9-*`.

**What changed.** `apps/classregister/app.js`, attendance view only (`renderAttendanceView`): a `saving` flag, set while a save is writing. `paintRoster()` now sets `saveBtn.disabled = saving || nDrafts === 0`, so no staging action (Mark All Present, a Present/Absent tap, a Clear) can re-enable Save mid-save; the save handler returns early while `saving` is true, so a second Save tap is a no-op. The handler snapshots the drafts at the start of the save and, on success, drops only the drafts that were just committed, so a mark staged while the save ran stays staged; on error it reloads the roster (`loadRoster()`) instead of repainting the stale in-memory state, so the view shows the true stored counts after any failure; the flag is cleared in a `finally`. No change to the deliberate-saving behaviour: drafts still stage visibly, still count nowhere until Save, still persist across reload, still commit on one Save. No `kit/db.js` change: the per-add uniqueness scan that makes a 170-row save take about 6 seconds was left alone — a batch speedup was not cleanly safe for every entity and caller, and the guard alone closes the defect, so the save time is recorded honestly below rather than traded for speed.

**Before (live, 5 Dec 2026, audit passes 4b/4c).** A single Save of the 170-student register takes about 5.8s (5,820ms; at 2.5s only 114 of 170 rows were in the store). During that window a staging action re-enabled Save, and a second Save tap raced the first and failed with the alert `Could not save attendance: "Attendance" must be unique on (pupil, date): a record with pupil = 7, date = 2026-12-08 already exists` (and, in pass 4, pupil 113 on 2026-12-06). No duplicate row was ever written (exactly 170 rows after settling; a reload read 170/0/0), but the teacher was shown a failure for a save that completed, and the failed second save left the view on stale counts until a reload.

**After.** 15 passed, 0 failed (three scenarios on the fixed tree, each on its own fresh date, 360px light, headless Chromium against the local build): (a) Mark All Present, Save, immediately Mark All Present and Save again with no waiting — Save stays disabled while the first save runs, no alert appears, the register settles at exactly 170 rows, counts 170/0/0, "All marks saved.", and a reload reads the same; (b) the same with a Present tap on one row during the save instead of Mark All — same result; (c) a plain single Save commits exactly 170 rows with the right counts, and a reload reads the same; (d) the single-Save duration is 6,012ms on one run and 6,752ms on another for 170 rows (click to settled), against 5,820ms before the fix — the guard adds no meaningful cost. The re-entry scenarios settled in 3,060–5,527ms including the second staging action.

**The (c) reload check, recorded honestly.** The proof was run six times in total (three on the local build, once on the regeneration scratch copy, twice against the live build). The (c) "a reload reads the same" check passed on three runs and timed out on three — `page.waitForSelector('.sk-home-pivot')` after `page.reload()` exceeded 30 seconds. The committed data was verified by direct IndexedDB reads in every run (exactly 170 rows, one per student, on the fresh date), the identical reload step passed in scenarios (a) and (b) on all six runs, and the (c) reload passed on three runs including the second live run (15 passed, 0 failed; single-Save duration 5,998ms). Two targeted probes were run to test whether the product itself stalls after the same saves: four consecutive reloads after a restore all show the home pivot (the first takes 12s including the post-restore migration, then about 650ms each), and after three 170-row saves the next reload shows the home pivot in 679ms. The timeouts are a stall in the long single-page rig session, not a product failure: the same page, code and data pass the same step two scenarios earlier in the same run, and the product reloads in under a second after the same saves when probed directly.

**Regeneration check.** Scratch copy at `/tmp/f9-scratch`: `apps/classregister/generated/` deleted and `schema.js` rebuilt from the YAML block of `schemas/classregister.schema.md` with the kit's own parser (`kit/schema.js` `parseSchema`); `db.js` and `forms.js` copied unchanged. The rebuilt `schema.js` is semantically identical to the committed one (a deep comparison finds no differing key; the 61-line text diff is JSON layout and the placement of the `profile` block only). `apps/classregister/app.js` in the scratch copy is byte-identical to the live tree, so the fix survives regeneration. The proof was run against the scratch copy: scenarios (a) and (b) pass in full and scenario (c)'s commit checks pass; its reload check hit the same intermittent rig stall described above.

**Tests.** `apps/classregister/tests/mark-all-present.js` gains a re-entry case (section 5): a gated `db.Attendance.add` holds the first save open, a staging action mid-save leaves Save disabled, a second Save tap starts no second write loop (exactly one add call), the day settles at one row per student, no alert is surfaced, and Save is idle again once settled. No assertion was weakened or removed. The suite passes 20 of 20 assertions on the final tree.

**Battery.** 74 of 74 suite files exit 0 on the final tree.

## F10 — the student form says "Date of Birth"

Script: `proof/part29-date-of-birth.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs; 170-student ClassRegister seed and the GbeseBook rich seed). Screenshots: `proof/part29-shots/p29-f10-*`.

**What changed.** `kit/forms.js`, `humanLabel` only: small words (of, and, the, for, to, in, on, at, by, with, from, per, a, an) stay lowercase unless they are the first word. `dateOfBirth` renders "Date of Birth". Schemas, `generated/` output and the hand-written "Date of Birth: …" lines are untouched.

**Before.** The Add Student form, the Edit Student form and every Add Several Students row read "Date Of Birth" (proof checks (a) and (b) fail on this label alone on the pre-fix tree). Enumerating every `humanLabel` output over both schemas (50 names: fields, enum values and computed names) showed `dateOfBirth` is the only name containing a small word.

**After.** 7 passed, 0 failed (360px, light, local build): (a) Add Student labels read First Name, Last Name, Gender, Admission No, Email, Date of Birth, Guardian Name, Guardian Phone, Notes, with no asterisk and no "(optional)"; (b) an Add Several Students row carries "Date of Birth"; (c) the student page reads "Date of Birth: 15 Jun 2015" and "Age: 11" on separate lines; (d) of 142 label points compared with the dump taken before the fix, exactly four differ, all "Date Of Birth" to "Date of Birth" (Add Student form, Add Several Students form, its first row, and the `dateOfBirth` output of `humanLabel`); GbeseBook's labels are identical. A synthetic leading small word (`ofTheMonth`) renders "Of the Month".

**Regeneration check.** Scratch copy at `/tmp/f10/scratch`: `apps/classregister/generated/` deleted and `schema.js` rebuilt from the YAML block of the schema with `parseSchema`; `db.js` and `forms.js` copied unchanged. The rebuilt `schema.js` is deeply equal to the committed one (key order aside); `app.js` is byte-identical. The proof against the scratch copy: 6 passed, 0 failed, the Add Student form reads "Date of Birth".

**Tests.** `apps/classregister/tests/add-several.js` gains a label case: the rendered Add Student label for `dateOfBirth` is exactly "Date of Birth" (fails on the tree before the fix), the other labels keep their names, and a missing First Name still refuses with `"First Name" is required`. 18 of 18 pass. No existing assertion needed changing; none hardcoded the old casing.

**Battery.** 74 of 74 suite files exit 0 on the final tree.

## F11 — report column headings say "Date of Birth" too

Script: `proof/part29-reports-humanlabel.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs; 170-student ClassRegister seed and the GbeseBook rich seed). Screenshots: `proof/part29-shots/p29-f11-*`.

**What changed.** New `kit/labels.js` holds the small-word list and `humanLabel` once; `kit/forms.js` and `kit/reports.js` import it, and their private copies are removed. `dateOfBirth` renders "Date of Birth" in report headings; a leading small word is still capitalised. Schemas, `generated/` output and the hand-written "Date of Birth" lines are untouched. No second word-by-word labeller exists (other `toUpperCase` sites are initials and first-letter caps; `kit/lock.js` capitalises a slug as the lock screen's fallback name).

**Scope finding.** The ClassRegister Summary page draws its own four-column table; the engine's Class summary table (`renderReport('classSummary')`, nine stored fields plus three computed) is called by no shipped view. The proof renders it in the page with the shipped modules. No shipped screen showed "Date Of Birth", so this is a kit defect that any app rendering that report would show.

**Before.** Class summary header: First Name, Last Name, Gender, Admission No, Email, Date Of Birth, Guardian Name, Guardian Phone, Notes, Attendance Percent, Average Score, Grade Band (two proof checks fail on the pre-fix tree).

**After.** 9 passed, 0 failed (360px, light, local build): the Class summary header contains "Date of Birth" and no "Date Of Birth" appears in the report; the Add Student form label reads "Date of Birth"; `ofTheMonth` renders "Of the Month"; of 121 heading points across all five reports of both apps, exactly four differ, all in the ClassRegister Class summary and all "Date Of Birth" to "Date of Birth" (rendered header, data column label, header text and the wrong-case flag true to false); the Summary and Reports views the apps draw keep their headings.

**Regeneration check.** Scratch copy at `/tmp/p29regen`: `apps/classregister/generated/` deleted and rebuilt (`schema.js` from `parseSchema`; `db.js` and `forms.js` identical to the committed files). `schema.js` is deeply equal to the committed one (key order aside). The proof against the scratch copy passed, the Class summary header reading "Date of Birth".

**Tests.** `apps/classregister/tests/add-several.js` gains two report-heading assertions (the Class summary header for `dateOfBirth` is exactly "Date of Birth", failing on the tree before the fix; the other headers keep their names). 20 of 20 pass. No assertion was weakened or removed.

**Battery.** 74 of 74 suite files exit 0 on the final tree (both apps, run sequentially with node).

**Live.** After the push, the served `kit/labels.js` and `kit/reports.js` carried the shared rule. The same proof run against https://lawoley.github.io/skelekit-dev/ at 360px in headless Chromium: 9 passed, 0 failed; the Class summary header reads "Date of Birth" and the four differing points against the before-fix enumeration are the same four as locally. GbeseBook headings are unchanged. (The script imports the app and kit modules relative to the page address, so it runs on both the local server and the Pages sub-path.)

## F12 — Score rows open and edit again

Script: `proof/part29-score-row-edit.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs; 170-student ClassRegister seed, 360px, light). Screenshots: `proof/part29-shots/p29-f12-*`.

**What changed.** `apps/classregister/app.js` only. One helper, `scoreRowWiring`, gives the Scores view and the student-page Scores section the expand-on-tap row, the ⋮ menu (Edit, Delete) and the kit edit form (`formFor('Score', { record, onSaved, onCancel, onDelete, deleteLabel: 'Delete score' })`). The inline Delete button (`scoreDeleteBtn`) is removed; menu and form Delete both call the existing `confirmRemove`. Tests: `apps/classregister/tests/edit-paths.js` (row-menu edit added, Score delete re-pointed to the menu) and `delete-paths.js` (its Score delete re-pointed to the menu).

**Why the Item 8 shape.** The 2 Dec record (row tap opens the form, in-form Delete) and Item 8 (rows expand on tap, ⋮ menu Edit · Delete, no inline Delete) disagree. Item 8 is the later, owner-directed, whole-kit rule, so it governs; the 2 Dec record was corrected to match. The Subjects list already follows it and is the pattern mirrored. The edit form keeps the quiet "Delete score" the 2 Dec record described.

**Before.** On the pre-fix tree both Score lists passed `renderItem` only. The row tap is a no-op in `kit/forms.js` without `onEdit`, there was no menu, and each row's only action was an inline Delete. Live (HEAD 3001434): synthetic and real clicks opened nothing on either view.

**After.** 25 passed, 0 failed. Scores view: tap expands the row (student, subject, assessment, 34/60); menu reads Edit, Delete (Delete danger, last); Edit opens the form with the record's student, subject, assessment, score and maxScore; saving 34 to 31 keeps the id and the count (942) and the list reads 31/60. Student page: same expansion and menu, the form sits between the "Scores" heading and the list; saving restores 34, the average moves 63.9% to 64.4% and the class summary row reads 64.4%. No inline Delete on any Score row in either view. Menu Delete names the assessment ("Delete "Exam"? …"); declining leaves the count at 942; accepting removes that one score (942 to 941); the in-form Delete score asks the same confirm. The Add Scores roster panel reopens a saved set in place and saves under the same id (7 to 6). The Subject edit form is unchanged.

**Regeneration check.** Not needed: the fix is app code. `git diff --stat -- kit apps/classregister/generated apps/gbesebook` is empty, so no kit, generated or GbeseBook file changed, and Reanimate (which regenerates only `apps/<app>/generated/`) cannot overwrite it.

**Tests.** `edit-paths.js`: 27 of 27 pass. No assertion was weakened or removed.

**Battery.** 74 of 74 suite files exit 0 on the final tree (both apps, run sequentially with node). `delete-paths.js` asserted the inline Delete and was re-pointed to the row menu with the same confirm and store assertions.

**Live.** Measured re-run (run 22, 6 Dec 2026): the same proof run against https://lawoley.github.io/skelekit-dev/ at 360px in real Chromium through the forwarder: 25 passed, 0 failed, identical checks to the local run (target Ngozika Nzeribe, Exam 34/60; edit 34 → 31 same id, count 942; average 63.9% → 64.4% on restore; menu Delete decline keeps 942, accept 942 → 941; roster panel 7 → 6 same id; subject path unchanged).

## F13 — the uniqueness check is atomic

Script: `proof/part29-attendance-race.mjs` (AUDIT_RIG and AUDIT_REPO as in the other Part 29 proofs; seed `classregister-170.json`, 170 students, 360px, light, real headless Chromium). Screenshots: `proof/part29-shots/p29-f13-*`. Suite: `apps/classregister/tests/uniqueness-race.js`.

**What changed.** `kit/db.js` only. For every entity that declares a unique set, `add` and `update` run the uniqueness check and the write in one read-write Dexie transaction on that entity's table (`atomicUniqueWrite`). No schema, generated file or app flow changed, and nothing is specific to Attendance.

**Shape chosen: one transaction (b), not a per-entity promise chain (a).** IndexedDB itself runs overlapping read-write transactions on a store one after another, so the guarantee holds across tabs as well as inside one page. A chain would serialise only calls within one page and would leave the second-tab case open; it would also add queue state to maintain. The check is unchanged and still reads the table; `update` rereads its record inside the transaction. The loser is rejected with the same plain-words array a sequential duplicate gets, byte for byte.

**Before (previous commit c5d5a8a, same proof).** Two same-tick adds: fulfilled/fulfilled, 2 rows stored, no rejection. Two same-tick colliding updates: fulfilled/fulfilled, 2 rows on the target date. The new suite fails 9 of 14 assertions there; the sequential controls pass.

**After.** 15 passed, 0 failed. Adds: one fulfilled, one rejected with `"Attendance" must be unique on (pupil, date): a record with pupil = 1, date = 2027-02-01 already exists`; 1 row stored. Updates: one winner, one rejection with the same message form, 1 row on the target date, the loser left on its own date. Suite: 14 of 14 (adds, updates, a 12-student burst of doubled adds giving 12 rows, and the controls).

**Sequential controls.** Duplicate add rejected with the same message, colliding update rejected, self-update allowed, delete then re-add allowed, the same date for another student allowed.

**Double-Save.** The real Save Attendance button driven twice (Mark All Present, Save, Mark All Present, Save): no alert, exactly 170 rows one per student, counts 170/0/0, "All marks saved." (settled in about 3.0 s). The Save Attendance guard is unchanged.

**Regeneration check.** Scratch copy: `apps/classregister/generated/` deleted and `schema.js` rebuilt from the schema's YAML block with `parseSchema` (semantically identical to the committed file), `db.js` and `forms.js` unchanged. The suite passes 14 of 14 and the browser proof 15 of 15 there; `kit/db.js` is byte-identical to the live tree, so the fix survives Reanimate.

**Battery.** 75 of 75 suite files exit 0 on the final tree (both apps, run sequentially with node; 74 before plus the new suite).

**Live.** Measured re-run (run 23, 6 Dec 2026): the same proof run against https://lawoley.github.io/skelekit-dev/ at 360px in real Chromium through the forwarder: 15 passed, 0 failed, identical checks to the local run (adds: one fulfilled, one rejected with the uniqueness message, 1 row stored; updates: one winner, one rejected, the loser left on its own date; the five sequential controls pass; driving the real Save Attendance button twice settles at exactly 170 rows, counts 170 present, 0 absent, 0 unmarked, "All marks saved.", settled in about 2.96 s).

## A2 — Reanimate isolation re-proved in both directions (6 Dec 2026)

Mechanism: the Kiro CLI has no file-watch trigger, so after each save the exact askAgent prompt from `.kiro/hooks/reanimate.json` was executed. The automatic save trigger is an IDE behaviour and is claimed only as such. Start state: clean tree, HEAD 622b478.

**GbeseBook direction.** Added `nickname` (text) to Customer after `notes`. `git status --porcelain` showed only `schemas/gbesebook.schema.md`, `apps/gbesebook/generated/schema.js` and `apps/gbesebook/CHANGELOG.md` modified. `apps/classregister/` and all hand-written files were untouched. `generated/db.js` and `generated/forms.js` only bind the schema, so they did not change. The field was then removed and the prompt re-run. `git diff --stat -- schemas apps/gbesebook/generated apps/classregister/generated` was empty (byte-identical); only `apps/gbesebook/CHANGELOG.md` remained modified, with two dated 2026-12-06 entries.

**ClassRegister direction.** `guardianPhone` already exists as a permanent Student field (`schemas/classregister.schema.md`), so adding it again would have duplicated it. A temporary `nickname` (text) field was added after `notes` instead. `git status --porcelain` showed only `schemas/classregister.schema.md`, `apps/classregister/generated/schema.js`, `apps/classregister/CHANGELOG.md` (plus the earlier GbeseBook changelog). `apps/gbesebook/generated/` and every hand-written file were untouched. After removal and a second prompt run, the same `git diff --stat` was empty. Two dated 2026-12-06 entries remain in `apps/classregister/CHANGELOG.md`.

**Rebuilder check** (hidden_files/part29-regen-build.mjs, check mode, after each round trip): 6 of 6 pass. `db.js` and `forms.js` are byte-identical to the canonical emission for both apps; each `schema.js` is deep-equal to its parsed schema.

**Key-order note.** The agent-written `generated/schema.js` lists top-level `reports` before `profile`; the YAML lists `profile` first. The apps read sections by name, so the order is inert and was deliberately not changed.

**Battery.** 75 of 75 suite files exit 0 on the final tree (both apps, sequentially).

**Live.** `curl` of `https://lawoley.github.io/skelekit-dev/apps/gbesebook/generated/schema.js` and `.../apps/classregister/generated/schema.js` is byte-identical (`cmp`) to the local files.

## F14 — the first load is precached in full (6 Dec 2026)

**What changed.** `kit/sw-shell.js` (new, a classic script loaded with `importScripts`) gives each service worker an install step that fetches the shell files and `app.js`, reads the import statements of every JavaScript file it fetches, follows relative imports until none remain, and stores each response; one failed fetch fails the whole install. Both `sw.js` files now list only the non-module shell files (`./`, `index.html`, manifest, icon, `kit/shell.css`) and name `./app.js` as the entry. The cache names move from `gbesebook-shell-v2` and `classregister-shell-v2` to `-v3`. The fetch handler, `activate`, `skipWaiting` and `clients.claim` are untouched; no generated file, schema or `app.js` changed.

**Why this mechanism.** A list derived from the import graph cannot drift, and the shared script keeps the two service workers from carrying two copies of the logic. A hand-kept list in both files was the fallback and was not needed. Cost: the install fetches each file with `cache: 'reload'` and reads JavaScript files as text, once per install.

**Graph check against the brief.** Walking static imports from each `app.js` gives 31 files per app: `app.js`, `config.js`, three generated files, 25 kit modules and `kit/vendor/dexie.mjs`. The brief's list of 18 missing modules was short by five: `apps/<app>/config.js` and the kit modules `fit`, `labels`, `restore-entry` and `slimbar` were also absent before the fix (23 missing in all). `kit/schema.js` was in the old shell list but no app imports it, so it is no longer cached. No dynamic `import()` exists; the walker handles a literal one anyway.

**Cache listing, first online load.**
- Before (14 entries per app): `./`, `app.js`, `generated/{db,forms,schema}.js`, `icon.svg`, `index.html`, `manifest.webmanifest`, `kit/{db,forms,reports,schema}.js`, `kit/shell.css`, `kit/vendor/dexie.mjs`.
- After (36 entries per app): the 31 graph files plus `./`, `index.html`, `manifest.webmanifest`, `icon.svg` and `kit/shell.css`.

**Proof, `proof/part29-offline-first-load.mjs`** (real Chromium, 360px, fresh profile for each of a and b, c, d; the scratch copy of the previous commit was served with `Cache-Control: max-age=600`, as Pages does).
- Note on method: check c has its own profile, because an offline reload served from the HTTP cache makes the worker's runtime cache store those files, which would hide the gap. An earlier version of the script that ran c after b passed on the old tree, which is why the checks are separated.

| Check | Old tree, gbesebook | Old tree, classregister | Fixed tree (local), both apps |
|---|---|---|---|
| a. cache holds the whole graph | FAIL, 23 of 31 missing | FAIL, 23 of 31 missing | PASS, 0 missing |
| b. offline straight after first load | PASS | PASS | PASS, 0 errors |
| c. offline, HTTP cache cleared | FAIL, not booted, 19 failed module requests | FAIL, not booted, 18 failed module requests | PASS, 0 errors |
| d. second online load, then offline | PASS | PASS | PASS, 0 errors |

Fixed tree: 14 of 14. Screenshots: `proof/part29-shots/p29-f14-*`.

**Suite.** `apps/gbesebook/tests/sw-shell-graph.js` and `apps/classregister/tests/sw-shell-graph.js`, 11 assertions each, running the real `sw.js` in Node and diffing its cache against an independent walk of the files. The gbesebook file run against the previous commit's `sw.js` fails (5 failing lines). Nothing was weakened.

**Regeneration check.** Scratch copy with `apps/classregister/generated/` deleted and `schema.js` rebuilt from the schema's YAML block by `parseSchema` (`db.js` and `forms.js` unchanged). The regenerated app passes check a to d (14 of 14 over both apps in that copy), plus `sw-shell-graph.js` (11 of 11) and `fresh-boot.js` (10 of 10). The rebuilt `schema.js` differs from the committed one only in the order of the top-level `reports` and `profile` keys.

**Battery.** 77 of 77 suite files exit 0 on the final tree (75 baseline plus the two new suites), run sequentially with node.

**Observation.** In the offline screenshots the header indicator still reads "Online". Playwright's offline emulation blocks requests (check c fails on the old tree), but it does not change the indicator's reading in this headless build. The indicator is outside this change.

**Live.** After GitHub Pages served the new build (`sw.js` of both apps showing the `-v3` cache name and `importScripts('../../kit/sw-shell.js')`; `kit/sw-shell.js` returning 200), the same proof ran against https://lawoley.github.io/skelekit-dev/ at 360px in real Chromium through the forwarder: 14 passed, 0 failed. Both apps cached 36 entries after the first load with 0 of 31 graph files missing, and check c (HTTP cache cleared, offline) booted with 0 errors. The screenshots in `proof/part29-shots/p29-f14-*` are from this live run.


## F15 — the collapsing hero completes its travel under the slim bar, or the bar stays out

Kit-level fix (`kit/slimbar.js`, `kit/shell.css`), both apps. No steering rule was amended: rules 64 and 69 both hold.

**Mechanism chosen.** The bar engages only where the page can scroll at least as far as the hero is tall. The hero (z-index 101) covers the bar (z-index 100) until it has left the screen, so the bar is fully revealed only at a scroll of the hero's own height. `updateSlimEngagement` compares the page's scroll range (`scrollHeight - clientHeight`) with the hero's height and toggles `app-slimbar--off` (`display: none`; the bar is pulled up by its own height, so removing it moves nothing). It runs from a `ResizeObserver` (page, body, hero) and the window `resize`, never on scroll. Why this one: (1) a forced scroll room or minimum view height is what rule 69 forbids and it leaves an empty tail on Home; (2) trimming the hero cannot help a page that is shorter than any hero (ClassRegister Home has no scroll at all); (3) this keeps rule 64 (native sticky, no scroll listener, no scroll-linked style) and rule 69 (no forced height, no snapping, nothing moves the page, footer directly after the last element). On a short page the hero scrolls like any block and nothing covers it.

**Measured travel, Home, before and after** (real Chromium, rich seeds `gbesebook-138` and `classregister-170`, fresh profile each; bar top in px at scrollY 0 / mid-scroll / maximum scroll; before = tree at fc63d4a, after = this tree).

| App, width | Scroll needed (hero height) | Maximum scroll | Before: bar top rest / mid / bottom | After |
|---|---|---|---|---|
| GbeseBook 360 light | 334 | 240 | 277.6 / 157.6 / 37.6 | bar not engaged; hero scrolls, nothing over it |
| GbeseBook 320 light | 356 | 301 | 299.2 / 148.2 / 0 (hero still 54px on screen over it) | bar not engaged |
| GbeseBook 1280 light | 155 | 42 | 98.3 / 77.3 / 56.3 | bar not engaged |
| GbeseBook 360 dark | 334 | 240 | 277.6 / 157.6 / 37.6 | bar not engaged |
| ClassRegister 360 light | 179 | 0 | 122.2 / 122.2 / 122.2 | bar not engaged |
| ClassRegister 320 light | 179 | 0 | 122.2 / 122.2 / 122.2 | bar not engaged |
| ClassRegister 1280 light | 155 | 0 | 98.3 / 98.3 / 98.3 | bar not engaged |
| ClassRegister 360 dark | 179 | 0 | 122.2 / 122.2 / 122.2 | bar not engaged |

On every view long enough, the bar stays engaged and, at maximum scroll, sits at top 0, 56px, opaque, square, with the hero fully off screen (check c). At 360px light these are GbeseBook Customers (maximum scroll 6271), Add Entries (176), Entries (7441) and Who Owes Me (9352), and ClassRegister Profile (197), Students (5321), Subjects (179), Attendance (21129) and Summary (4124); Record Payment, Reports and History (GbeseBook, range 0 to 64) and Scores (ClassRegister, range 0 with this seed) are short and leave the bar out. The values in the brief (GbeseBook needs 278 and has 240; bar top 38 at the bottom) match the 360px light measurement above.

**Proof, `proof/part29-hero-travel.mjs`.** 8 cases (both apps at 360, 320, 1280 light and 360 dark), each on Home and on every other view reached from Home, five checks per view: (a) hero whole at scrollY 0 and no hero text under the bar (topmost element at each text rect's centre is inside the hero), (b) the same at mid-scroll, (travel) bar not engaged or range at least the hero's height, (c) at maximum scroll bar top 0, 56px, opaque, square and hero fully clear, or bar not engaged and hero uncovered, (d) back at 0 the layout equals the original. A page that cannot reach its pin point fails; nothing is skipped.
- Pre-fix tree (scratch copy of fc63d4a): 256 passed, 44 failed. Every failure is a travel or maximum-scroll check, on all eight Home views and on short views (Record Payment, Reports, History at 360, 320 and dark; Add Entries and Record Payment at 1280; Scores at 320 in ClassRegister).
- Fixed tree: 300 passed, 0 failed.
- Screenshots: `proof/part29-shots/p29-f15-*` (rest, mid-scroll, full per app and width).
- `proof/part27-c-scroll-heads-height.mjs` was tightened in place: where the page cannot reach the pin point (bottom not pinned, pin point beyond range, page fits the screen) it now asserts the bar is out of the page instead of skipping.

**Regeneration check.** Scratch copy in /tmp with `apps/classregister/generated/schema.js` deleted and rebuilt from `schemas/classregister.schema.md` by the kit's `parseSchema` (deep-equal to the committed file). The proof against it, ClassRegister only: 140 passed, 0 failed (Home bar not engaged at 360, 320, 1280 and dark; long views pinned). The live tree was not touched.

**Suites.** Seven new assertions in each `home-design.js` (GbeseBook 68 passed, ClassRegister 62 passed): short page and fits-the-screen page leave the bar out, a page that scrolls as far as the hero is tall engages it, it leaves again when the page shrinks, no layout engine leaves it as it was, the CSS rule, no scroll listener.

**Strengthened earlier proof, run.** `proof/part27-c-scroll-heads-height.mjs` at 360px on the fixed tree: 415 passed, 2 failed. Both failures are the ClassRegister `pupil-annual-report` view, which the script cannot reach with this rig's seed ("navigation step failed"); the same two fail identically on the tree at fc63d4a, so they are not caused by this change. The new bar-out assertions passed on every view they apply to.

**Battery.** 77 of 77 suite files exit 0 on the final tree, run sequentially with node.

**Live.** After GitHub Pages served the new `kit/slimbar.js` and `kit/shell.css`, the same proof ran against https://lawoley.github.io/skelekit-dev/ (fresh profiles, real Chromium): 300 passed, 0 failed. Home travel numbers at 360px match the local run (GbeseBook hero 334px, maximum scroll 240, bar not engaged; ClassRegister maximum scroll 0, bar not engaged).

## F16 — the ClassRegister Scores lists state their own summary

**Fix reviewed.** The change was found in the working tree as 13 insertions and 1 deletion in `apps/classregister/app.js`: the `scoresSummary` helper (line 80), `summary: scoresSummary()` on the student page's Score list (line 2026) and, on the Scores page, `termScoreTotal` with `summary: scoresSummary(() => termScoreTotal)`. Checked against the kit contract: `kit/forms.js` `updateSummary` (line 1016) calls `summary(rows, { total: allRecords.length, … })`, and `ctxListFor` routes through an engine whose Score list is already filtered by `inCtx(r, ctxNow())` (`app.js` lines 253 to 262), so the kit's total on the Scores page is the working term's scores, or one student's scores when the filter is on, and could never read "X of Y". Counting the term's scores in `renderScoreList` is therefore needed and correct, and the plural taken from `Math.max(rows.length, total)` is correct. One defect was found and fixed: `renderScoreList` had become asynchronous, so overlapping calls could each append a list; a repaint token (`scoreListToken`) now lets only the newest draw.

**Proof.** `proof/part29-scores-summary.mjs`, real Chromium at 360px, fresh profile, seed restore polled until 170 students, 6 subjects, 360 attendance rows and 942 scores were stored. Screenshots are in `proof/part29-shots/` with the prefix `p29-f16-`.

| Reading | Previous commit (5d37066, scratch copy) | Fixed tree |
|---|---|---|
| Scores page, unfiltered | no strip; 50 rows | "942 scores"; 50 rows |
| Scores page, Johnson Abioye chosen | no strip; 23 rows | "23 of 942 scores"; 23 rows (23 in the stored records) |
| Scores page, filter cleared | no strip; 50 rows | "942 scores"; 50 rows |
| Student page, Johnson Abioye | no strip | "23 scores" |
| Page errors | none | none |

Previous commit: 8 passed, 4 failed (the four strip readings). Fixed tree: 12 passed, 0 failed.

**Suite.** `apps/classregister/tests/scores-summary.js`, 7 assertions: fails on the previous commit, passes 7 of 7 on the fixed tree.

**Regeneration check.** `apps/classregister/generated/` was rebuilt from `schemas/classregister.schema.md` in a scratch copy; the rebuilt files are deep-equal to the committed ones (6 of 6 checks). In that copy the suite passes 7 of 7 and the browser proof 12 of 12.

**Battery.** 78 of 78 suite files (77 earlier files and the new one) exit 0 on the final tree, run sequentially with node.

**Live.** After GitHub Pages served the new `apps/classregister/app.js`, the same proof ran against https://lawoley.github.io/skelekit-dev/ (fresh profile, real Chromium at 360px): 12 passed, 0 failed. Readings: "942 scores" with 50 rows, "23 of 942 scores" with 23 rows, "942 scores" with 50 rows after clearing, and "23 scores" on Johnson Abioye's page.

## F17 — the annual report totals give each figure its own cell

**Mechanism checked in source.** `buildAnnualPupilReport` (`apps/classregister/app.js`) built one string, "Annual Average: X% · grade — remark · Nth in class", and passed it as a single `printTotals` pair; `kit/printdoc.js` `printTotals` draws each pair's value in one `.sk-pd-totals__value` element. The attendance and promotion pairs were already single figures. Sibling callers pass one figure per cell: GbeseBook Credit given and Payments received, Total outstanding, and the ClassRegister attendance line. No suite or document asserted the joined line (a search for "Annual Average" found only the code and the new assertions).

**Fix.** Three pairs instead of one: "Annual Average: 60.7%", "B — Very Good", "39th in class". Same values; the attendance and promotion cells and the print footer are untouched.

**Proof, `proof/part29-annual-totals.mjs`.** Real Chromium at 360px, fresh profile, seed restore polled until 170 students, 6 subjects, 360 attendance rows and 942 scores were stored. Expected average and position are recomputed from the stored scores. Screenshot: `proof/part29-shots/p29-f17-annual-totals-360.png`.

| Reading | Previous commit (d8b4946, scratch copy) | Fixed tree |
|---|---|---|
| Totals cells (screen copy) | 3: "Annual Average: 60.7% · B — Very Good · 39th in class", attendance, promotion | 5: "Annual Average: 60.7%", "B — Very Good", "39th in class", attendance, promotion |
| Totals values containing " · " | 2 (screen and print copies) | 0 |
| Cells inside the 360px viewport, nothing clipped | yes | yes |
| Print media (794px): cells in one row | 3 cells, 264px each, the first holding the joined line | 5 cells, 157 to 158px each, none overflowing |
| Page errors | none | none |

Previous commit: 10 passed, 8 failed (the print copy there has three cells of 264px, the first holding the joined line). Fixed tree: 18 passed, 0 failed.

**Suite.** Two assertions added to `apps/classregister/tests/build41.js` (extended, not a new file, because the file already opens and prints the annual report): fail on the previous commit, pass on the fixed tree (74 of 74).

**Regeneration check.** `apps/classregister/generated/` deleted in a scratch copy and `schema.js` rebuilt from `schemas/classregister.schema.md` with `parseSchema` (deeply equal to the committed file); `db.js` and `forms.js` unchanged; `app.js` byte-identical. The proof against it: 18 passed, 0 failed.

**Battery.** 78 of 78 suite files of both apps exit 0 on the final tree, run sequentially with node.


**Live.** After GitHub Pages served the new `apps/classregister/app.js`, the same proof ran against https://lawoley.github.io/skelekit-dev/ (fresh profile, real Chromium at 360px): 18 passed, 0 failed. Readings: "Annual Average: 60.7%", "B — Very Good", "39th in class", then the attendance and promotion cells; no totals value contains " · "; print media shows five cells of 157 to 158px in one row.

## F18 — the picture pencil reads in dark theme

**Mechanism checked in source.** `.sk-picture-edit` (`kit/shell.css`) set a surface background, border and shadow but no `color`. The pencil icon strokes with `currentColor` (`PENCIL_SVG` in `kit/profile.js` and `kit/record-picture.js`). A `button` does not inherit `color`, and no `color-scheme` is set, so the button took the browser default, black, in both themes. Light theme hid the fault (black on white); dark theme exposed it (black on the dark surface token).

**Fix.** One declaration in the kit: `color: var(--color-text)` on `.sk-picture-edit`. No per-app change, no change to size, position, behaviour or the light-theme look.

**Proof, `proof/part29-pencil-dark.mjs`.** Real Chromium at 360px, fresh profile per run, both apps, both themes; seeds restored through Settings and polled to completion (138 customers and 196 entries; 170 students, 6 subjects, 360 attendance rows, 942 scores). Screenshots: `proof/part29-shots/p29-f18-*.png`.

| Pencil stroke on its own button background | Previous commit (00a48cb, scratch copy) | Fixed tree |
|---|---|---|
| Dark, setup screen, GbeseBook | rgb(0, 0, 0) on rgb(22, 29, 38): 1.24:1 | rgb(242, 245, 248): 15.5:1 |
| Dark, customer page, GbeseBook | 1.24:1 | 15.5:1 |
| Dark, setup screen, ClassRegister | 1.24:1 | 15.5:1 |
| Dark, student page, ClassRegister | 1.24:1 | 15.5:1 |
| Light, all four surfaces | rgb(0, 0, 0) on white: 21:1 | rgb(22, 25, 29) on white: 17.63:1 |

The pencil menu opens from the button in every case (inside the viewport on the setup screen), and there are no page errors. Previous commit: 33 passed, 6 failed (the four dark contrast checks and the two sweep checks). Fixed tree: 39 passed, 0 failed.

**Sibling sweep.** Icon-only controls on the screens visited (setup, Home, disc menu, Settings, a list, a detail page, the Add Entries and Add Scores forms) in both themes: the row ⋮ menu button (6.3:1 light, 7.96:1 dark), the invoice line ✕ (5.44:1 light, 5.68:1 dark), the header profile disc (translucent white on the hero gradient, judged on screenshots) and the pencil. A second check for any visible button, input, link or select drawing in default black in dark theme found none after the fix. Native checkboxes and radios are excluded because they draw their own white box (checked on a screenshot of Settings). The `currentColor` grep of `kit/` finds only the pencil, the person icon and the Home route icons, which sit in elements that set their own colour. No second control shared the fault.

**Suite.** One stylesheet-rule assertion added to each app's `build40.js` (fails without the fix, passes with it: 35 of 35 and 22 of 22). A computed-colour assertion cannot run in jsdom, so the browser proof carries the contrast claim.

**Regeneration check.** Scratch copy of the fixed tree with both apps' `generated/schema.js` deleted and rebuilt from the schema files with `parseSchema` (equal to the committed files apart from the order of two top-level keys); `db.js` and `forms.js` unchanged. The proof against it: 39 passed, 0 failed.

**Battery.** 78 of 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

**Live.** After GitHub Pages served the new `kit/shell.css`, the same proof ran against https://lawoley.github.io/skelekit-dev/ (fresh profile, real Chromium at 360px): 39 passed, 0 failed; dark 15.5:1 and light 17.63:1 in both apps on both surfaces.


## F19 — the Whole Session Report opens on the viewing session

**Session the report opens on (360px, fresh profile, 170-student register; `proof/part29-wsr-session.mjs`).**

| State | Before the fix | After the fix |
|---|---|---|
| No viewing session (2026/2027 open) | Whole Session Report — 2026/2027 (so far) | Whole Session Report — 2026/2027 (so far) |
| 2027/2028 open, 2026/2027 viewed (Scores reads "First Term · 2026/2027 — past session, viewing only", 942 scores, no Add Scores) | Whole Session Report — 2027/2028 (so far), empty, no Johnson Abioye | Whole Session Report — 2026/2027, no "(so far)", Johnson Abioye and the saved scores |

**Picker.** The report's own Session picker switches to 2027/2028 and back to 2026/2027 after the fix, as before it.

**Proof.** Previous commit (scratch copy): 16 passed, 4 failed (the four checks on the viewing-session report). Fixed tree: 20 passed, 0 failed; no page errors. Screenshots: `proof/part29-shots/p29-f19-*.png`.

**Suite.** No assertion added; no existing suite file exercises this view and a source-text check would be brittle.

**Regeneration check.** 6 of 6 on the final tree (the fix is hand-written wiring; `generated/` unchanged).

**Battery.** 78 of 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

**Live.** After GitHub Pages served the new `apps/classregister/app.js`, the same proof ran against https://lawoley.github.io/skelekit-dev/ (fresh profile, real Chromium at 360px): 20 passed, 0 failed, with the same readings.


## F20 — the section-switch labels stay whole at 320px

**Button widths, scrollWidth in clientWidth (`proof/part29-section-switch-320.mjs`; both halves current in turn; first number pair is the first half, second the second half).**

| App, width | Before the fix | After the fix |
|---|---|---|
| GbeseBook 320px, Advance Payments current | 143 in 143, 144 in 142 | 143 in 143, 142 in 142 |
| GbeseBook 320px, Who Owes Me current | 143 in 143, 142 in 142 | 143 in 143, 142 in 142 |
| GbeseBook 360px | 163 in 163, 162 in 162 | 163 in 163, 162 in 162 |
| GbeseBook 1280px | 303 in 303, 302 in 302 | 303 in 303, 302 in 302 |
| ClassRegister 320px, Class summary current | 143 in 143, 148 in 142 | 143 in 143, 142 in 142 |
| ClassRegister 320px, Attendance summary current | 143 in 143, 154 in 142 | 143 in 143, 142 in 142 |
| ClassRegister 360px, Attendance summary current | 163 in 163, 164 in 162 | 163 in 163, 162 in 162 |
| ClassRegister 360px, Class summary current | 163 in 163, 162 in 162 | 163 in 163, 162 in 162 |
| ClassRegister 1280px | 303 in 303, 302 in 302 | 303 in 303, 302 in 302 |

**Sibling switch.** The GbeseBook Who Owes Me switch shares the fault: with Advance Payments current, the bold label overran its half at 320px (144 in 142). It is fixed by the same kit rule. The ClassRegister switch also overran at 360px when Attendance summary was current (164 in 162), which a reading with the first half current does not show.

**Proof.** Previous commit (scratch copy): 58 passed, 4 failed. Fixed tree: 62 passed, 0 failed; no page errors.

**Suite.** One stylesheet-rule assertion added to each app's `build40.js` (fails without the fix, passes with it: 36 of 36 and 23 of 23).

**Regeneration check.** Scratch copy of the fixed tree with both apps' `generated/schema.js` deleted and rebuilt from the schema files with `parseSchema` (equal to the committed files, ignoring key order); the proof against it: 62 passed, 0 failed.

**Battery.** All 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

**Live.** Live check on the pushed build (https://lawoley.github.io/skelekit-dev/, served shell.css carrying the new rules, fresh profiles, seeds restored and polled): 62 passed, 0 failed.

## F21: print returns to light on a dark device too (kit level; both apps)

**Token readings under print-media emulation (`proof/part29-print-light-reset.mjs`; `--color-text`, `--color-bg`, `--color-surface`, `--color-accent-tint`, `--color-border-strong`; identical in GbeseBook and ClassRegister).**

| Theme, device | Before the fix | After the fix |
|---|---|---|
| Light, light or dark device | #000000, #FFFFFF, #FFFFFF, #E6F7EE, #8CA1B3 | same |
| Dark, light or dark device | #000000, #FFFFFF, #FFFFFF, #123324, #4A5D72 | #000000, #FFFFFF, #FFFFFF, #E6F7EE, #8CA1B3 |
| Follow device, dark device | #F2F5F8, #0C1117, #161D26, #123324, #4A5D72 | #000000, #FFFFFF, #FFFFFF, #E6F7EE, #8CA1B3 |
| Follow device, light device | #000000, #FFFFFF, #FFFFFF, #E6F7EE, #8CA1B3 | same |

**Token-styled probe (colour from `var(--color-text)` on `var(--color-surface)`).** Before the fix with Follow device on a dark device: rgb(242, 245, 248) on rgb(22, 29, 38), near-white text. After the fix: dark text on white in every combination.

**Screen media.** Unchanged in all twelve combinations: dark tokens where Dark is chosen or Follow device sits on a dark device, the same light tokens otherwise.

**Proof.** Previous commit (scratch copy): 33 passed, 8 failed. Fixed tree: 41 passed, 0 failed; no page errors. The probe is a small element added to the page, styled only from the tokens, standing in for the totals figures and table cells; no seed data was needed.

**Suite.** One stylesheet-rule assertion added to each app's `build40.js` (fails without the fix, passes with it: 37 of 37 and 24 of 24).

**Regeneration check.** Scratch copy of the fixed tree with both apps' `generated/schema.js` deleted and rebuilt from the schema files with `parseSchema` (equal to the committed files, ignoring key order); the proof against it: 41 passed, 0 failed.

**Battery.** All 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

**Live.** Live check on the pushed build (https://lawoley.github.io/skelekit-dev/, served shell.css carrying the new rule, fresh profiles): 41 passed, 0 failed.

## F22: the automatic backup's silent route opens no window (kit level; both apps)

Fix for audit finding F22 (live check, 6 Dec 2026). `silentToken()` in `kit/drive.js` called `requestAccessToken({ prompt: 'none' })`, and Google Identity Services opens a window for that call. The silent route now uses only a still-valid token already held this session and otherwise returns null without asking Google.

Script: `proof/part29-silent-drive-window.mjs` (AUDIT_RIG as in the other Part 29 proofs; PROOF_REPO serves a chosen tree, PROOF_BASE targets a published origin; Chromium through the forwarder at 127.0.0.1:18080, fresh profile per app, 360px).

| Tree | Result | Windows opened on reload with a backup due (check c) |
|---|---|---|
| Previous commit (scratch copy at 136190f) | 10 passed, 2 failed | GbeseBook 2, ClassRegister 2, all to accounts.google.com, carrying each app's own client ID |
| Fixed tree (local serve) | 12 passed, 0 failed | 0 and 0 |
| Fixed tree, apps regenerated from schema in a scratch copy | 12 passed, 0 failed | 0 and 0 |
| Published build (https://lawoley.github.io/skelekit-dev/, after the push) | 12 passed, 0 failed | 0 and 0 |

Checks per app: (a) off by default at 18:00; (b) on and due with an empty book: no window, no stamp, no prompt; (c) on and due with one record, reload: zero windows, "Back up now" prompt reading "Today’s backup has not run. Google needs you to sign in.", no stamp; (d) no page errors.

**Suite.** Two assertions added to each app's `autobackup.js` (23 each, all passing). The first fails on the previous `kit/drive.js` (it made a request to Google).

**Regeneration check.** Both apps' `generated/` rebuilt from the schemas in a scratch copy: `schema.js` deep-equal to the committed files, `db.js` and `forms.js` identical, proof passes (12 of 12).

**Battery.** All 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

## F23: the light Secondary button fill stands off the page (kit level; both apps)

Fix for audit finding F23 (live check, 6 Dec 2026). The standard in rule 47 is a Secondary fill of at least 1.35:1 against the page and a border of at least 2:1, both themes. In the light theme `--color-btn2-bg` (#C7D5E1) measured 1.318:1 against `--color-bg` (#EDF1F5). The token is now #B9CCDC (1.453:1) and `--color-btn2-bg-hover` is now #A9BECF, in the light `:root` block and in the print light reset of `kit/shell.css`. Dark tokens, the border token, button sizes and every other colour are unchanged.

Script: `proof/part29-secondary-fill.mjs` (AUDIT_RIG as in the other Part 29 proofs; AUDIT_REPO serves a chosen tree, PROOF_LIVE targets a published origin through the forwarder at 127.0.0.1:18080). Real headless Chromium, fresh profile per cell, 360px, both apps, light and dark. Each cell measures every visible secondary button (every `.btn` that is not primary, danger or quiet, plus the sort control) on the first-run setup, the first list, Profile and Settings. Only Settings carried secondary buttons on an empty book: 5 in GbeseBook, 10 in ClassRegister, per theme. The other views measured none, so the sort control is covered by the shared token, not by a measured instance.

| Tree | Fill / page, light | Border / page, light | Label / fill, light | Fill / page, dark | Result |
|---|---|---|---|---|---|
| Previous commit (scratch copy at 70f80f1) | 1.318 (both apps) | 2.353 | 11.784 | 1.585 | 18 passed, 2 failed (check a, light, both apps) |
| Fixed tree (local serve) | 1.453 (both apps) | 2.353 | 10.692 | 1.585 | 20 passed, 0 failed |
| Fixed tree, apps regenerated from schema in a scratch copy | 1.453 (both apps) | 2.353 | 10.692 | 1.585 | 20 passed, 0 failed |

Dark border / page 2.797 and dark label / fill 10.927 in every run. The hover step is from #B9CCDC to #A9BECF (1.163:1 between them, against 1.134:1 for the old pair), with the label at 9.2:1 on the hover fill.

**Suite.** One assertion trio added to each app's `build40.js`, computed from the token values in `kit/shell.css`: light fill, border and label against the standard, hover darker than rest with its label at 4.5:1, and the dark fill against the same standard. With the previous stylesheet restored the first assertion fails (fill/page 1.318).

**Regeneration check.** Both apps' `generated/` rebuilt from the schemas in a scratch copy with the kit's parser; the regeneration builder reported 6 of 6 files equal, and the proof passes there (20 of 20).

**Battery.** All 78 suite files of both apps exit 0 on the final tree, run sequentially with node.

**Live.** Live check on the pushed build (https://lawoley.github.io/skelekit-dev/, served shell.css carrying the new tokens, fresh profiles): 20 passed, 0 failed; light fill 1.453:1 in both apps.
