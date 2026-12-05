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
