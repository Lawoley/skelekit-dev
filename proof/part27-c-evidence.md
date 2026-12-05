# Evidence: scrolling, page heads and page height (kit level, both apps)

Date: 2026-12-05. Base commit: 6975ac2 (byte-identical to the live build when this work began). All measurements come from headless Chromium against this tree, served by the audit rig, at 390px and 360px wide (844px tall), light and dark, with the seeds gbesebook-rich, classregister-rich and the big-figure seed gbesebook-big. "Before" figures were measured on `git archive 6975ac2` served by the same rig with the same script in measure mode.

## What changed

- `kit/shell.css`: the page no longer snaps. The `html { scroll-snap-type: y proximity; }` rule, the snap point on the hero and the zero-height snap target are gone, and so is `.view { min-height: calc(100dvh + var(--slim-h)) }`, so every page ends at its content. The slim bar has an opaque background colour (`#0D2B52`) under its gradient and a square bottom edge, so nothing shows through it and no rounded corner cuts the line beneath it. The hero is never shorter than the bar tucked under it (`.app-header { min-height: var(--slim-h) }`). New page-head rules (`.sk-view-head`, `.sk-head-row`, `.sk-detail-top`) put the back link and title on one row and the page's controls in one wrapping row; `.sk-btn-stack` becomes a wrapping row. The detail-head name block takes the space beside the picture and wraps inside it. A totals cell may shrink to its box, and a totals value wraps only at spaces.
- `kit/slimbar.js`: no longer builds the snap target.
- `kit/nav.js`: the router returns every opened view to the top, before and after the view renders (including asynchronous renders), on `go`, `backTo`, `start` and browser back.
- `kit/pagehead.js` (new): `viewHeader` and `headRow`, the one page-head pattern both apps now import instead of their own copies.
- `apps/gbesebook/app.js`: every head uses the kit pattern. Customers, Entries, Who Owes Me, Reports and History put their controls in one row; History shows its period and totals in one strip; the customer page shares its top row between the back link and Edit/Delete. The two screen-level `window.scrollTo(0, 0)` calls are gone (the router owns the reset).
- `apps/classregister/app.js`: every head uses the kit pattern. Students, Subjects, Attendance and Scores put their controls in one row; the student page shares its top row between the back link and Edit/Delete; opening the Edit Subject form no longer calls `scrollIntoView`; the Annual Report document sits in the kit's `.report` surface, so its table stacks into labelled lines below 480px.
- Suites re-pointed (stricter): `apps/*/tests/home-design.js` now require the bar token and pull-up margin and assert that no scroll snapping, no snap target and no forced view height exist. `apps/gbesebook/tests/detail-header.js` requires Back in the top row, a direct child of the view, beside the management row. `apps/classregister/tests/history.js` waits for the student row before using it; it had passed only when the row happened to render first.
- Proofs re-pointed: `proof/part20-slimbar-scroll.mjs` no longer asserts the snap resting states ("at the top or fully collapsed") or a forced scroll range; it asserts that a release never pulls the page back against the gesture, that the settled position does not drift, and that the page has no snapping. `proof/part23-slimbar-layout.mjs` replaces the snap-margin and view-minimum coupling with a no-snap, no-forced-height check, and pins the bar on Home by shortening the viewport in steps (Home now ends at its content). Both headers record the supersession.

## The two faults left by the previous run, and their fixes

1. **ClassRegister Annual Report "opened at the bottom" (scrollY 4975 at 390px, 5313 at 360px, light and dark).** The proof had never reached the page. Its recipe clicked the first button containing "Annual Report", which was Print Class Annual Report on the Whole Session Report, so the view stayed on that report at its bottom (the recorded heading was "Whole Session Report"). The recipe now clicks a student's "— Annual Report" row. Reaching the real page then showed a real fault: at phone width the Annual Report kept its eight-column table and widened the page to 543px, and its totals cells ran past their box (cells reaching 514px against a box ending at 358px). Fix: the document sits in the kit's `.report` surface (stacked below 480px), and totals cells shrink and wrap at spaces. After: scrollY 0 at 0, 500 and 2000 ms in all four width and theme combinations, page width 390 and 360, document 2469px (390px) and 2500px (360px), settles exactly at its bottom.
2. **GbeseBook customer page at 360px: the first wheel-up stopped 11px short of the top (135 > 11 > 0).** The customer's email in the head's name block (a flex item with no minimum width) widened the layout to 372px in a 360px viewport. Fix: the name block takes the space beside the picture (`flex: 1 1 auto; min-width: 0`) and wraps. After: page width 360, wheel-up 163 > 13 > 0 (150px a step, light and dark). Fixing it showed the top row wrapping (back link 66px + gap + Edit/Delete 264px against a 328px row), which made the head 442px against 414px on the base build; the row's gaps now come from the buttons' own padding, the row is 44px tall, and the head is 398px.

## Before and after, 390px

The head is the distance from the top of the view's content to where the page's content begins (list, statement section or entry form); "—" marks pages where that is not defined. The footer gap is the space from the last element to the footer. Dark theme shown; light agrees on every page except where noted under the proof result.

| App | Page | Head before | Head after | Footer gap before | Footer gap after | Document before | Document after | Settles at the bottom, before | Settles at the bottom, after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| GbeseBook | Home | — | — | 299 | 20 | 1362 | 1084 | 434 of 518 (pulled back 84) | 240 (exact) |
| GbeseBook | Customers | 195 | 136 | 20 | 20 | 1695 | 1636 | 851 (exact) | 792 (exact) |
| GbeseBook | Customer page | 414 | 398 | 252 | 20 | 1189 | 941 | 260 of 345 (pulled back 85) | 97 (exact) |
| GbeseBook | Statement | — | — | 391 | 20 | 1189 | 844 | 345 (exact) | fits the screen |
| GbeseBook | Add Entries | 75 | 46 | 160 | 20 | 1189 | 1020 | 260 of 345 (pulled back 85) | 176 (exact) |
| GbeseBook | Record Payment | 75 | 46 | 457 | 20 | 1189 | 844 | 260 of 345 (pulled back 85) | fits the screen |
| GbeseBook | Entries | 197 | 141 | 20 | 20 | 2139 | 2084 | 1295 (exact) | 1240 (exact) |
| GbeseBook | Who Owes Me | 274 | 180 | 20 | 20 | 1904 | 1810 | 1060 (exact) | 966 (exact) |
| GbeseBook | Reports | 527 | 452 | 20 | 20 | 1240 | 1165 | 260 of 396 (pulled back 136) | 321 (exact) |
| GbeseBook | History | 339 | 247 | 496 | 20 | 1189 | 844 | 260 of 345 (pulled back 85) | fits the screen |
| GbeseBook | Profile | — | — | 59 | 20 | 1189 | 1121 | 260 of 345 (pulled back 85) | 277 (exact) |
| GbeseBook | Settings | — | — | 20 | 20 | 1750 | 1665 | 906 (exact) | 821 (exact) |
| ClassRegister | Home | — | — | 488 | 20 | 1291 | 844 | 362 of 447 (pulled back 85) | fits the screen |
| ClassRegister | Students | 235 | 152 | 20 | 20 | 6843 | 6760 | 5999 (exact) | 5916 (exact) |
| ClassRegister | Student page | 414 | 352 | 20 | 20 | 5459 | 5397 | 4615 (exact) | 4553 (exact) |
| ClassRegister | Student Report | — | — | 32 | 32 | 1316 | 1280 | 260 of 472 (pulled back 212) | 436 (exact) |
| ClassRegister | Subjects | 195 | 90 | 20 | 20 | 1208 | 1103 | 260 of 364 (pulled back 104) | 259 (exact) |
| ClassRegister | Attendance | 506 | 373 | 20 | 20 | 5018 | 4886 | 4174 (exact) | 4042 (exact) |
| ClassRegister | Scores | 307 | 208 | 20 | 20 | 9764 | 9665 | 8920 (exact) | 8821 (exact) |
| ClassRegister | Class Report | — | — | 32 | 32 | 3716 | 3680 | 2872 (exact) | 2836 (exact) |
| ClassRegister | Reports (Summary) | — | — | 20 | 20 | 7071 | 7026 | 6227 (exact) | 6182 (exact) |
| ClassRegister | Whole Session Report | — | — | 32 | 32 | 5850 | 5819 | 5006 (exact) | 4975 (exact) |
| ClassRegister | Annual Report | — | — | — | 20 | — | 2469 | opened at the bottom (103) | 1625 (exact) |
| ClassRegister | Profile | — | — | 20 | 20 | 1326 | 1297 | 260 of 482 (pulled back 222) | 453 (exact) |
| ClassRegister | Settings | — | — | 20 | 20 | 3549 | 3464 | 2705 (exact) | 2620 (exact) |

Before, every short page released at its bottom was pulled back by the snap (GbeseBook Home 518 settled at 434, History 345 at 260, ClassRegister Home 447 at 362), and the forced view height left dead space below the last element (GbeseBook Home 299px, ClassRegister Home 488px, History 496px, Record Payment 457px with this seed). After, every page that scrolls settles exactly at its bottom, every footer gap is 20px or 32px (the 32px pages end in a print document whose last margin is included), and pages that fit the screen do not scroll at all. The ground-truth figures taken on the live build agree in kind (GbeseBook Home 372px of dead space, ClassRegister Home 412px; head heights History 453px, Attendance 506px, Students 235px, student page 414px, Who Owes Me 274px, Entries 141px measured before the Entries buttons moved above the list).

## Before and after, 360px

The 360px base was measured for heads and heights only, so its settling column is "not measured".

| App | Page | Head before | Head after | Footer gap before | Footer gap after | Document before | Document after | Settles at the bottom, before | Settles at the bottom, after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| GbeseBook | Home | — | — | 299 | 20 | 1362 | 1084 | not measured | 240 (exact) |
| GbeseBook | Customers | 195 | 136 | 20 | 20 | 1833 | 1774 | not measured | 930 (exact) |
| GbeseBook | Customer page | 414 | 398 | 186 | 20 | 1189 | 1007 | not measured | 163 (exact) |
| GbeseBook | Statement | — | — | 391 | 20 | 1189 | 844 | not measured | fits the screen |
| GbeseBook | Add Entries | 75 | 46 | 160 | 20 | 1189 | 1020 | not measured | 176 (exact) |
| GbeseBook | Record Payment | 75 | 46 | 457 | 20 | 1189 | 844 | not measured | fits the screen |
| GbeseBook | Entries | 197 | 141 | 20 | 20 | 2325 | 2269 | not measured | 1425 (exact) |
| GbeseBook | Who Owes Me | 274 | 227 | 20 | 20 | 1904 | 1857 | not measured | 1013 (exact) |
| GbeseBook | Reports | 554 | 525 | 20 | 20 | 1267 | 1238 | not measured | 394 (exact) |
| GbeseBook | History | 339 | 247 | 496 | 20 | 1189 | 844 | not measured | fits the screen |
| GbeseBook | Profile | — | — | 59 | 20 | 1189 | 1121 | not measured | 277 (exact) |
| GbeseBook | Settings | — | — | 20 | 20 | 1750 | 1711 | not measured | 867 (exact) |
| ClassRegister | Home | — | — | 488 | 20 | 1291 | 844 | not measured | fits the screen |
| ClassRegister | Students | 235 | 198 | 20 | 20 | 6957 | 6920 | not measured | 6076 (exact) |
| ClassRegister | Student page | 414 | 352 | 20 | 20 | 5459 | 5397 | not measured | 4553 (exact) |
| ClassRegister | Student Report | — | — | 32 | 32 | 1316 | 1280 | not measured | 436 (exact) |
| ClassRegister | Subjects | 195 | 90 | 20 | 20 | 1211 | 1107 | not measured | 263 (exact) |
| ClassRegister | Attendance | 572 | 439 | 20 | 20 | 5415 | 5283 | not measured | 4439 (exact) |
| ClassRegister | Scores | 307 | 208 | 20 | 20 | 10335 | 10236 | not measured | 9392 (exact) |
| ClassRegister | Class Report | — | — | 32 | 32 | 3716 | 3680 | not measured | 2836 (exact) |
| ClassRegister | Reports (Summary) | — | — | 20 | 20 | 7095 | 7051 | not measured | 6207 (exact) |
| ClassRegister | Whole Session Report | — | — | 32 | 32 | 6188 | 6157 | not measured | 5313 (exact) |
| ClassRegister | Annual Report | — | — | — | 20 | — | 2500 | not measured | 1656 (exact) |
| ClassRegister | Profile | — | — | 20 | 20 | 1352 | 1324 | not measured | 480 (exact) |
| ClassRegister | Settings | — | — | 20 | 20 | 3549 | 3510 | not measured | 2666 (exact) |

## Chooser blocks recorded separately

The always-open chooser blocks on the Class Report (the subject chooser) and the Whole Session Report (the chooser lists, including the student annual-report list) belong to a separate piece of work and were not changed here. The first such block measures 320px tall on both pages, at both widths and in both themes, the same as on the base build. On the Class Report it accounts for 320px of the 675px before the report document begins.

## Scrolling findings

- No page snaps or moves on its own. After a wheel to the bottom and a release, every scrolling page rests exactly at its bottom and is still there 1.1 seconds later. Wheeling up moves 150px a step until the top, with no snap to 0 or to a collapse point (for example GbeseBook Home 240 > 90 > 0, ClassRegister Students 5916 > 5766 > 5616 > 5466 > 5316). A scripted `scrollTo` lands where it is sent (700, or the page's end on short pages), where the snap had pulled `scrollTo(0, 700)` back to 434 on the live build.
- Every view opens at scrollY 0 and is still at 0 at 500 ms and 2000 ms when it is opened from a page scrolled to its bottom, including the Annual Report, Back to Home and the views reached through the Profile/Settings menu.
- Once the hero has scrolled off, the bar is pinned at the top with background rgb(13, 43, 82), alpha 1 and a 0px corner, and it is the topmost element at all 24 sampled points across its box: nothing shows through it or over it. At the pin point the page's first element starts at 120px against the bar's bottom at 100px (phone widths), so the head never sits under the bar.
- Pages that fit the screen (GbeseBook History, Statement and Record Payment; ClassRegister Home, both at 844px tall) have no scroll range and do not move.

## Proof

`proof/part27-c-scroll-heads-height.mjs` on the final tree, rig `AUDIT_RIG`, repo `AUDIT_REPO`, head baseline from the base build: **1,071 passed, 0 failed, exit 0**. Per group: kit 7; GbeseBook rich seed 102 per theme at 390px and 100 per theme at 360px; GbeseBook big-figure seed 94 per theme at 390px; ClassRegister 122 per theme at 390px and 118 per theme at 360px. By kind: (a) scrolling 324, (b) the bar 282, (c) opening at the top 134, (d) heads 76, (e) page height 124, no sideways overflow 124. In that run the ClassRegister 390px light segment restored its seed only partly (shorter documents, 114 checks, all passing), so the segment was run again on its own: 251 passed, 0 failed, exit 0, 122 checks in each theme with identical figures. Screenshots: `proof/part27-c-shots/` (74 images: tops, bottoms and mid-scroll frames).

The previous run of the same script on the tree before these fixes recorded 1,065 passed and 6 failed: the four Annual Report opening checks and the two GbeseBook 360px customer wheel-up checks described above.

Earlier proofs on the final tree:

- `proof/part20-slimbar-scroll.mjs` (touch drags, partial releases and flings at 360px, both apps): **518 passed, 0 failed, exit 0**.
- `proof/part23-slimbar-layout.mjs` (bar layout at 360px, 320px and 1280px, both apps, light and dark): **216 passed, 0 failed, exit 0**. The first run on the final tree failed 8 checks, all "bar pinned at the top after release", because Home now ends at its content and no longer scrolls the hero away on a tall screen. The method was re-pointed (the viewport is shortened in steps until Home's content can pin the bar: 740px for GbeseBook at phone widths, 640px for ClassRegister at phone widths and GbeseBook at 1280px, 560px for ClassRegister at 1280px). No assertion changed.

## Battery

Every suite file of both apps run sequentially with node on the final tree: **69 of 69 exit 0** (GbeseBook 41, ClassRegister 28).
