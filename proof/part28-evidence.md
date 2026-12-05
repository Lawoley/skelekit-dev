# Evidence: new customer from inside the customer picker

## What changed
The GbeseBook Add Entries and Record Payment customer pickers offer "Add new customer". It opens the Customer form used by the Customers view. Saving returns with the new customer selected and the draft untouched; cancelling changes nothing. Mechanism: opt-in `createNew` option on `createRefPicker` (kit/forms.js); `renderForm` passes a `createNew` mapping to ref fields on create forms only. No app form passes one today. Files: kit/forms.js, kit/shell.css, apps/gbesebook/app.js, apps/gbesebook/tests/ref-picker.js.

## Picker list
Changed:
- GbeseBook Add Entries customer picker.
- GbeseBook Record Payment customer picker.

Examined and left:
- GbeseBook Entries filter picker: browse filter with pinned "All customers"; not a create flow.
- ClassRegister Scores filter picker: same, pinned "All students".
- Report choosers in both apps: browse-only.
- ClassRegister Add Scores: roster lists every student; no picker.
- ClassRegister attendance: roster; no picker.
- ClassRegister student and subject creation: no person is picked while creating them.
- Edit-order picker: locked to its customer by design. Edit-payment form: no picker.

## Proof: proof/part28-new-customer-in-picker.mjs
40 of 40 checks pass at 360px light, 360px dark, 1280px light and 1280px dark (160 in total). Checks: (a) Add Entries end to end (balance 7x4200 + 3x900 - 5000 = 27100; counted, in Customers, in Who Owes Me, found by search); (b) Record Payment end to end (1500, 21 Nov, under Advance Payments); (c) cancel path (draft byte-for-byte, no customer created); (d) existing customers still save correctly, edit-order picker locked ("Edit Order #2"), edit-payment form has no picker; (e) filter pickers keep pinned "All" choices with no create row, report choosers have none; (f) Add Scores holds no student picker. Screenshots: proof/part28-shots/.

## Suites
- apps/gbesebook/tests/ref-picker.js: 48 assertions, pass.
- Battery on the final tree: GbeseBook 41/41 files, ClassRegister 28/28 files (69/69).
- Flake: apps/classregister/tests/build41.js failed once with 3 failed assertions, then passed on immediate rerun (63 passed, 0 failed) and in the full run. No change here touches that test.
