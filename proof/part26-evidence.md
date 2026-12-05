# Evidence: every chooser is one control

## What changed
Choosers that showed their options as always-open rows now rest as one closed control showing the current choice, and open their options only when tapped. Settings Theme is a native select in both apps. The kit's `createOptionList` is now the one dropdown (a button showing the current choice, a hidden panel of full-width rows, closed by choosing or by a tap elsewhere); `createOptionRows` holds the plain rows that an opened menu and action lists use. `createRefPicker` gained `sortRows`, `recents`, `emptyText` and `noMatchText` so the report pickers can keep their own order and wording without a second picker.

## Chooser list
Changed (always-open rows or a row-per-item list became one control):
- Settings Theme (both apps): three always-open rows (Light, Dark, Follow device) became one native select showing the current theme, directly beneath Currency in GbeseBook.
- GbeseBook Reports, Customer statement picker: a search box above always-open customer rows became the kit's searchable picker (one closed control, opening on a search box), listing every customer in activity order (latest first, never-active last) with no Recent list; "No customers yet." and "No one matches that name." state the whole book.
- ClassRegister setup and Profile session chooser: always-open session rows became the one kit dropdown.
- ClassRegister Whole Session Report, Session (drawn only when more than one session exists): always-open rows became the dropdown.
- ClassRegister Whole Session Report, individual annual reports: one row per student became the searchable picker in Last Name order, with no Recent list and no create row.
- ClassRegister Class Report and Whole Session Report, Subject and Order: always-open rows became two dropdowns.
- ClassRegister Add Scores, Subject and Assessment: always-open rows became two dropdowns; choosing repaints the roster and keeps the staged drafts.

Examined and left (already one control, or not a chooser):
- GbeseBook History Period and Reports Period: one button with a hidden menu.
- GbeseBook Who Owes Me and Advance Payments sort controls, and every list's Sort by: one button with a hidden menu.
- GbeseBook Entries customer filter, Add Entries and Record Payment customer pickers: the searchable picker.
- Settings Currency, form enum fields and the profile select fields: native selects.
- ClassRegister Scores filter picker (searchable picker); Promotion select on the annual report (native select); term banner (one button with a hidden panel whose rows are the term options and the Whole Session Report action).
- Not choosers: the Customers, Students, Subjects, Entries and Scores lists, the attendance roster (Present and Absent are two-state toggles), the marks-setup rows and their row menus, the Home pivot rows, the header disc menu, and action menus (createMenuButton, showActionMenu, createOptionRows without a current choice).

## Proof: proof/part26-theme-dropdown.mjs
Headless Chromium through the audit rig, serving this repository, at 360px and 1280px in light and dark, both apps. Result: 430 passed, 0 failed, exit 0 (full output kept with the build record; screenshots in proof/part26-shots/, 70 files).

| Combination | Passed | Failed |
|---|---|---|
| Static sweep of the source (s) | 6 | 0 |
| GbeseBook 360px light | 37 | 0 |
| GbeseBook 360px dark | 45 | 0 |
| GbeseBook 1280px light | 31 | 0 |
| GbeseBook 1280px dark | 39 | 0 |
| GbeseBook fresh book, 360px and 1280px | 1 + 1 | 0 |
| ClassRegister 360px light | 62 | 0 |
| ClassRegister 360px dark | 79 | 0 |
| ClassRegister 1280px light | 51 | 0 |
| ClassRegister 1280px dark | 68 | 0 |
| ClassRegister one session / no subjects / fresh install, 360px | 1 + 1 + 3 | 0 |
| ClassRegister one session / no subjects / fresh install, 1280px | 1 + 1 + 3 | 0 |

Checks by letter:
- (a) every chooser on the list is one control showing its current choice with no option rows visible (for example Add Scores Subject: 1 control, 0 visible rows of 6, panel hidden; History Period: 1 control, 0 of 3).
- (b) tapping opens the options, with a search box where the set is searchable; rows measure at least 48px tall at the app body size (17px), with the current row marked and the panel inside the viewport.
- (c) choosing applies as before: the theme re-applies after a reload and "Follow device" removes the forced theme; History Month totals credit 898,000 and payments 1,000,000 (Day 742,000 and 100,000; Week 1,245,500); Reports Monthly re-renders the summary; the statement picker renders the chosen customer's statement (outstanding 1,550,000, then a second customer's advance 244,000 replacing it); the Class Report and Whole Session Report re-render for Subject and Order; Add Scores repaints all 40 student rows for each subject and assessment and keeps the staged draft; the session switch re-renders the report; the setup session choice switches the context; the annual-reports picker opens the chosen student's annual report.
- (d) the three owner-confirmed screens: Settings Theme in both apps, History Period, the Customer statement picker.
- (e) statement picker search: a first name narrows to one customer, part of a last name matches either part, the never-active customer is found by name, no match says "No one matches that name." and is true of the whole book, clearing restores the activity-ordered list of 8.
- (f) empty states: "No customers yet.", "Add a subject first", "Add a student and a subject first"; the last assessment type cannot be removed (refused in plain words), so an empty assessment chooser cannot occur.
- (g) dark mode: opened panels and rows are dark surfaces (for example panel rgb(22,29,38) with text contrast 15.5; Theme select contrast 13.95); the focused search box stays dark.
- (h) the compliant controls still behave: Currency persists across a reload, Sort by, the Entries filter with its pinned "All customers", Record Payment picker, Who Owes Me sort, Scores filter, Promotion select, term banner.
- (o) no sideways scroll at 360px with any control open.

## Suites
- Battery on the final tree, run sequentially with node: GbeseBook 41 of 41 files and ClassRegister 29 of 29 files exit 0 (70 of 70). Per-file exit codes were recorded in the build log.
- New: apps/classregister/tests/choosers.js (66 assertions). Extended: apps/gbesebook/tests/ref-picker.js (statement picker order and search). Rewritten for the select: both settings-theme.js files. Updated for the one-control form: sessions-chooser.js, build41.js, adversarial.js, balance-words.js, build38.js, currency-settings.js, list-order.js, statement-layout.js. No assertion was weakened or removed to make a suite pass.

## Notes
- An earlier proof run, made against a tree that was still being edited, reported failures in the Add Scores and Class Report checks. On the final tree the same checks pass; the script itself gained only a PROOF_APPS filter for running one app at a time.
- Browser console lines for a failed Google sign-in script request appear in the run output: the optional Drive backup loads it from Google, the rig has no route out, and the apps are unaffected.

## Live build
After the push, GitHub Pages served the new kit/forms.js and kit/settings.js. The same script, run against https://lawoley.github.io/skelekit-dev at 360px in light and dark through a local CONNECT forwarder (PROOF_BASE and PROOF_PROXY), passed 213 of 213 checks: GbeseBook 32 light and 40 dark, ClassRegister 62 light and 79 dark. That covers Settings Theme in both apps, History Period, the customer statement picker rendering the chosen statement, and the Whole Session Report session and annual-reports pickers, Class Report Subject and Order, and Add Scores Subject and Assessment.
