# Evidence: Entries actions above the list, and separate Add Entries and Record Payment screens

Date: 2026-12-05. Base commit: 8660869. Measurements are from headless Chromium against this tree (served by the audit rig, seed gbesebook-rich.json) at 390px and 360px, light and dark. "Before" figures were measured on the base commit (identical to the live build).

## Entry points enumerated in code

| # | Entry point | Before | After |
| --- | --- | --- | --- |
| 1 | Home row Add Entries | Entries view, no form | `addEntries` screen |
| 2 | Home row Record Payment | Entries view with `openPayment`, payment form auto-opened at the bottom | `recordPayment` screen |
| 3 | Entries page, Add Entries button | Inline form below the list | `addEntries` screen |
| 4 | Entries page, Record Payment button | Inline form below the list | `recordPayment` screen |
| 5 | Customer page, Add Entries | Inline form on the page | `addEntries` screen, customer in context |
| 6 | Customer page, Record Payment | Inline form on the page | `recordPayment` screen, customer in context |
| 7 | Customers row menu, Add Entries | Customer page with `openForm: entries` | `addEntries` screen, customer in context |
| 8 | Customers row menu, Record Payment | Customer page with `openForm: payment` | `recordPayment` screen, customer in context |

No other surface offers either action (searched `app.js` and `kit/`). ClassRegister has neither action, so the pattern does not apply there.

## What changed

- `apps/gbesebook/app.js`: two new views, `addEntries` (goods form with Paid Now) and `recordPayment` (payment form), each with its own heading, a Back link to where it was opened, the customer named when one is in context, and `window.scrollTo(0, 0)` on open. The forms themselves are unchanged apart from dropping their duplicate heading on these screens. The Home `payment` to `entries` routing and `openPayment` are gone, the customer page `openForm` values `entries` and `payment` are gone, and no `scrollIntoView` remains on open. The Entries page carries both buttons directly under its heading, above the filter and the list. Home gains an Entries row so the list stays reachable now that Add Entries no longer lands on it.
- Suites re-pointed (all stricter): `batch-flow.js`, `home-design.js` (pivot order, both pivots land on their own screen with the right heading and form), `paid-now.js`, `payment-paths.js` (single heading, Entries page cancel lands on Entries), `profile-home.js`, `structured-sweep.js` (both screens audited as their own views).
- `apps/gbesebook/CHANGELOG.md` records the change.

## Before and after (390px, light; dark and 360px agree in the proof log)

| Defect | Before | After |
| --- | --- | --- |
| Button position on Entries | Add Entries top 1995, Record Payment top 2045, first list row top 477, document 2189 (live note: 2023 / 2073 / 321 / 2217) | Both tops 255, first row top 534, both bottoms 299 inside the 740px viewport at scrollY 0, document 2139 |
| Add Entries and Record Payment on one screen | Both Home rows landed on the Entries view | Two views, headings "Add Entries" and "Record Payment", each printed once; goods screen has item/qty/price and Paid Now and no Amount field; money screen has Amount and Date and no item rows or Paid Now |
| Throw-down on open | scrollIntoView, scrollY 1947 / 1700 | scrollY 0 on open and after settling, opened from scrolled positions (120, 300, 400px) |
| Entries list | 12 rows, "14 entries · ₦4,283,100 credit · ₦1,317,600 payments" | Rows, order and summary identical to the base fingerprint, and identical after visiting both screens |

## Proof

`proof/part27-b-entries-routing.mjs`: 264 passed, 0 failed, exit 0 (GbeseBook and ClassRegister, 390px and 360px, light and dark). The base-build fingerprint used for (e) was taken from `git archive 8660869` served by the same rig. Screenshots: `proof/part27-b-shots/` (36 images).

ClassRegister: no Add Entries or Record Payment action exists; the check records that its Home carries neither and that each section still opens. Its sections opening at an inherited scroll position (176 or 260px when opened from a scrolled Home) is the router behaviour left for the scroll-reset slice.

Earlier proof scripts (`proof/part15` to `part21`) describe the old inline-form behaviour and are historical records, not part of the battery.

## Battery

Every suite file of both apps run sequentially with node on the final tree: 69 of 69 exit 0 (GbeseBook 41, ClassRegister 28). An earlier run caught the batch-flow heading assertions, which were re-pointed and tightened (one heading, customer named on the screen).
