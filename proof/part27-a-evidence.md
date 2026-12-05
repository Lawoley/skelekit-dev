# Evidence: dark-mode fields, strip figures, History chooser and print (kit level, both apps)

Date: 2026-12-05. Base commit: 8653b10. All measurements are from headless Chromium against this tree, served by the audit rig, at 390px and 360px, light and dark. The "before" figures were measured on the live build, which was byte-identical to the base commit.

## What changed

- `kit/shell.css`: every field rule that set `background: #fff` on focus (`.sk-field` inputs, selects and textareas; `.sk-control`; `.sk-input`; `.sk-compact-input`; the list and picker search inputs) now uses the theme surface and text colour, so the focus state stays visible and readable in both themes. The Automatic backup time field is styled with the theme fill, border and colour scheme. The summary-strip cell sizes to its figure (`min-width: min-content`) and the figure does not wrap (`white-space: nowrap`), so a long figure moves its cell onto its own row instead of breaking.
- `apps/gbesebook/app.js`: the History Period chooser is one control (`Period: Day ▾`) with its options hidden until tapped. Print History is built by `createPreparedPrint` while the list is painted, and the tap only calls `window.print()`. Print Summary moved above the summary document.
- `apps/classregister/app.js`: Print Report, Print Annual Report, Print Class Report and Print Class Annual Report moved above the document they print.
- `apps/classregister/tests/sessions-chooser.js`: the suite pinned the calendar date 2026-12-04 for the day session A's register was saved (the default day, today). It failed on any later day, on the base commit as well. It now reads that day from the saved record. No assertion was weakened.

## Before and after

| Defect | Before (live build) | After (this tree) |
| --- | --- | --- |
| Dark-mode focus | Focus background rgb(255,255,255) with text rgb(242,245,248), about 1.1:1 | Every audited field is on the theme surface at rest and on focus (luminance under 0.1 in dark), text at 4.5:1 or better, focus ring kept. 1,266 field and screen checks pass across 8 app, width and theme combinations |
| Time field in Settings | Light at rest in dark mode (rgba(239,239,239,0.3), text rgb(84,84,84)) | On the theme fill at rest and on focus in both themes |
| Strip figures | ₦266,183,100 and ₦1,317,600 each wrapped to 2 lines in 89px cells at 390px | Each on one line: the ₦266,183,100 cell is 177px wide and the ₦1,317,600 cell 353px at 390px (162px and 323px at 360px). The History month total ₦264,415,100 and ₦117,600 are whole in both widths and themes |
| History Period chooser | Day, Week and Month always visible as a 147px block of rows | One control reading "Period: Day"; 3 options in the DOM, 0 visible until tapped; choosing applies at once and closes the menu |
| Print History | Document built inside the tap handler | Document present before the tap; one tap calls `window.print()` exactly once with the document in place (stubbed counter: 1) |
| Print actions below documents | Print Report below an 817px document; Print Class Report at top 3556; the others below their documents | Every button sits above its document (positions in the proof log, for example Print Class Report 367 against document 892, Print Class Annual Report 364 against 889) |

## Print History position

The ground-truth note listed Print History as "below the list". The rendered position is above it: at 390px the button's top is 519px and the first entry card's top is 559px, in both themes and at both widths. The code already placed it before the list, so it was left as it was and the note was wrong.

## Proof

`proof/part27-a-dark-and-print.mjs` (rig `AUDIT_RIG`, repo `AUDIT_REPO`): 1,338 passed, 0 failed, exit 0. Groups (a) fields, (b) strips and the History chooser and Print History, (d) ClassRegister print positions, each at 390px and 360px in light and dark for both apps. Screenshots are in `proof/part27-a-shots/` (42 images), including the typed item-name field in dark mode, whose pixels were read back (dark field, light glyphs).

Proof corrections made while running it (all in the script, none in the product): the Entries customer filter's search box is opened before it is audited; the Settings time field is enabled by switching Automatic backup on before it is focused (it is disabled by default); the item-name field is chosen as the first text input (the first compact input is the date); the History totals check names the month's credit total, ₦264,415,100; the ClassRegister student row is expanded and Opened before View Report; the Whole Session Report is reached from the term banner panel and the annual report from its option row.

## Battery

Every suite file of both apps run sequentially with node. First run: 68 of 69 exit 0; `apps/classregister/tests/sessions-chooser.js` failed on a hard-coded date (it fails the same way on the base commit), fixed as above. Second run, after that fix and with all code in its final state (only documentation changed afterwards): 69 of 69 exit 0 (GbeseBook 41, ClassRegister 28).
