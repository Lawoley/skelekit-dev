# Subject page evidence

## What changed

- apps/classregister/app.js: the Subjects list passes `onOpen`, and a new `subject` view (`renderSubjectDetailView`) shows one subject with every student's performance in it.
- apps/classregister/tests/grades-table.js: subject-page assertions added (50 of 50 pass).
- apps/classregister/CHANGELOG.md, VERIFY.md: records. No schema, kit or steering change.

## Row-tap reading adopted

A whole-row tap expands the row (the description, as before) and the quiet Open row opens the subject page, exactly as a student row behaves (steering rule 34).

## Sweep

- Changed: ClassRegister Subjects.
- Examined and left: ClassRegister Students (Open to the student page); GbeseBook Customers (Open to the customer page); GbeseBook entries on the customer page and the Entries view (the row menu's Edit Order or Edit Entry opens the whole order, the entry's only detail); ClassRegister score rows (no detail page by design, entry lives in the class flow); attendance marks (edit form from the menu); marks-setup rows (per-row edit from the menu).

## Proof (proof/part33-subject-page.mjs): 342 passed, 0 failed

| Check | 360 light | 360 dark | 1280 light | 1280 dark |
|---|---|---|---|---|
| a row expands, Open opens the page (7 subjects) | 15/15 | 15/15 | 15/15 | 15/15 |
| b figures equal each student's own page | 8/8 | 8/8 | 8/8 | 8/8 |
| c dashes for students without scores | 7/7 | 7/7 | 7/7 | 7/7 |
| d headline count and class average | 21/21 | 21/21 | 21/21 | 21/21 |
| e Back to the same list and sort | 7/7 | 7/7 | 7/7 | 7/7 |
| f menu Edit and Delete, page Edit and Delete | 5/5 | 5/5 | 5/5 | 5/5 |
| g subject without scores, 0 of 40 | 1/1 | 1/1 | 1/1 | 1/1 |
| h order, layout, not found, delete from page | 19/19 | 18/18 | 18/18 | 18/18 |

Sweep (s), both apps and both GbeseBook seeds: 13 of 13. Screenshots: proof/part33-shots/.
Evidence correction: the subject-page screenshots were re-taken on a scored subject at 360px and 1280px, light and dark (the first run shot them on the empty subject); proof re-run after the fix: 342 passed, 0 failed; battery 69 of 69.

## Battery

All 69 suite files (GbeseBook 41, ClassRegister 28) run sequentially with node on the final tree: 69 of 69 exit 0.
