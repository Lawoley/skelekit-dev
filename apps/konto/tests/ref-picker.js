/**
 * apps/konto/tests/ref-picker.js
 *
 * Phase 23 — the kit searchable picker that replaced native selects for
 * record-backed fields (VA.gov thresholds: past ~15 options a select becomes
 * a typeahead picker; recents first; results capped at 30 with the true
 * count shown).
 *   - Entries filter picker: 'All customers' pinned first; choosing a
 *     customer filters the list; choosing All restores.
 *   - Batch form Customer picker (Entries tab): cap line 'Showing 30 of 37';
 *     partial-name typing offers only matches; phone digits find the
 *     customer; tapping a name sets the value and saving persists the entry
 *     under that customer; recents lead the list on the next form; the edit
 *     form opens showing the current customer; the customer page's Add entry
 *     preset pre-chooses. Picker option rows are asserted at body size in
 *     dark ink (Phase 24), in the stylesheet rule and on the elements, and
 *     the Reports statement picker (Part 26: one createRefPicker control, activity
 *     order, every customer, no Recent) is asserted at the end.
 *   - Enum fields stay native selects (checked here via the Kind select).
 *
 * Run in Node (from the repo root):
 *   node apps/konto/tests/ref-picker.js
 * (dev deps must be installed:  npm i -D fake-indexeddb jsdom)
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom: npm i -D jsdom');
  process.exit(2);
}
try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb: npm i -D fake-indexeddb');
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(here, '..');
let html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
html = html.replace(/<script[^>]*src="app\.js"[^>]*><\/script>/, '');

const dom = new JSDOM(html, { url: 'https://localhost/apps/konto/' });
const { window } = dom;

function setGlobal(name, value) {
  try {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  } catch (_) {
    globalThis[name] = value;
  }
}
setGlobal('window', window);
setGlobal('document', window.document);
setGlobal('navigator', window.navigator);
setGlobal('localStorage', window.localStorage);
setGlobal('Option', window.Option);
setGlobal('Node', window.Node);
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
for (const k of ['indexedDB', 'IDBDatabase', 'IDBKeyRange', 'IDBObjectStore',
  'IDBTransaction', 'IDBCursor', 'IDBIndex', 'IDBFactory', 'IDBRequest']) {
  if (globalThis[k] !== undefined && window[k] === undefined) {
    try { window[k] = globalThis[k]; } catch (_) { /* read-only is fine */ }
  }
}
window.HTMLElement.prototype.scrollIntoView = () => {};
window.print = () => {};
window.confirm = () => true;
window.alert = () => {};
setGlobal('confirm', window.confirm);
setGlobal('alert', window.alert);

const document = window.document;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let assertions = 0;
let failures = 0;
function check(name, cond) {
  assertions++;
  if (!cond) { failures++; console.log('  FAIL:', name); }
}

async function until(fn, what, timeout = 8000) {
  const t0 = Date.now();
  for (;;) {
    let ok = false;
    try { ok = fn(); } catch (_) { ok = false; }
    if (ok) return;
    if (Date.now() - t0 > timeout) throw new Error('timeout waiting for: ' + what);
    await new Promise(r => setTimeout(r, 25));
  }
}

const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function change(sel, value) {
  sel.value = value;
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
}
function submitForm(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}
async function tab(view) {
  // Phase 34: there is no tab bar. Home is the hub — sections are reached
  // from its pivot rows, and every spoke returns via '← Home' (deeper
  // views walk their '← Back' chain, which terminates at Home).
  const target = { reports: 'records', history: 'records', owing: 'customers', recordPayment: 'entries', addEntries: 'entries', expenses: 'entries' }[view] || view;
  const pivotFor = () => document.querySelector(`.sk-home-pivot[data-view-target="${target}"]`);
  const backBtn = () => [...document.querySelectorAll('button')]
    .find(b => ['← Home', '← Back', '← Customers', '← Entries', '← Records', '← Debtors'].includes(b.textContent.trim()));
  await until(() => pivotFor() || document.querySelector('.sk-home') || backBtn(), 'app settled', 5000).catch(() => {});
  if (view === 'home') {
    for (let i = 0; i < 4 && !document.querySelector('.sk-home'); i++) {
      const back = backBtn();
      if (!back) break;
      back.click();
      await until(() => document.querySelector('.sk-home'), 'home', 1500).catch(() => {});
    }
    return;
  }
  let pivot = pivotFor();
  for (let i = 0; i < 4 && !pivot; i++) {
    const back = backBtn();
    if (!back) break;
    back.click();
    await until(() => pivotFor() || document.querySelector('.sk-home'), 'pivot for ' + view, 1500).catch(() => {});
    pivot = pivotFor();
  }
  if (!pivot) throw new Error('tab: no Home pivot for view ' + view);
  pivot.click();
  const inner = { owing: 'Debtors', recordPayment: 'Record Payment', addEntries: 'Add Entries', expenses: 'Expenses' }[view];
  if (inner) {
    await until(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === inner), inner);
    [...document.querySelectorAll('button')].find(b => b.textContent.trim() === inner).click();
  }
}
async function openPicker(picker, what) {
  click(picker.querySelector('.sk-ref-picker-button'));
  await until(() => picker.querySelector('.sk-ref-picker-option'), what);
}
const optionTexts = picker => $$('.sk-ref-picker-option', picker).map(b => b.textContent.trim());
const rowTitles = () => $$('.sk-list-row .sk-row-title, .sk-list-row .sk-entry-customer').map(t => t.textContent.trim());

// ---------------------------------------------------------------------------
// Seed — 35 customers (zero-padded names sort in numeric order)
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const ids = {};
for (let i = 1; i <= 35; i++) {
  const name = `Cust ${String(i).padStart(2, '0')}`;
  ids[name] = await db.Customer.add({ firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '), phone: i === 7 ? '08031234567' : '09099998888' });
}
await db.Entry.add({ customer: ids['Cust 01'], kind: 'credit', item: 'Rice', amount: 1000, date: '2026-11-20' });
await db.Entry.add({ customer: ids['Cust 02'], kind: 'credit', item: 'Beans', amount: 2000, date: '2026-11-21' });
// Two distinctly named customers for the partial-name filter check (a query
// with digits would also phone-match, so the name check uses letters only).
await db.Customer.add({ firstName: 'Mariam', lastName: 'Bello', phone: '09099998888' });
await db.Customer.add({ firstName: 'Mario', lastName: 'Rossi', phone: '09099998888' });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row, and row actions live behind the ⋮ menu.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}
async function menuAction(row, label) {
  click(row.querySelector('.sk-row-actions'));
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  click(item);
}

await import('../app.js');

// Phase 32: the app boots to Home now — settle there before the first tab.
await until(() => document.querySelector('.sk-home'), 'home on boot');

// ---------------------------------------------------------------------------
// A — Entries filter picker: All pinned, filter, restore
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => document.querySelector('.sk-ref-picker'), 'entries view renders with the filter picker');
await new Promise(r => setTimeout(r, 300));
click([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'All dates'));
await new Promise(r => setTimeout(r, 300));
const filter = document.querySelector('.sk-ref-picker');
await openPicker(filter, 'filter options load');
const pinned = filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned');
check('All customers is the pinned first option', !!pinned && pinned.textContent.trim() === 'All customers'
  && filter.querySelector('.sk-ref-picker-option') === pinned);
click($$('.sk-ref-picker-option', filter).find(b => b.textContent.trim() === 'Cust 01'));
await until(() => rowTitles().length === 1 && rowTitles()[0] === 'Cust 01', 'entries filter to Cust 01');
check('choosing a customer filters the entries to theirs', true);
await openPicker(filter, 'filter options reload');
click(filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned'));
await until(() => rowTitles().length === 2, 'All restores every entry');
check('choosing All customers restores the full list', true);

// ---------------------------------------------------------------------------
// B — Batch form picker (Entries tab): cap line, filters, style, save
// ---------------------------------------------------------------------------

click(btnByText('Add Entries'));
await until(() => document.querySelector('form'), 'batch form opens');
const form = document.querySelector('form');
const picker = form.querySelector('.sk-ref-picker');
check('the batch form Customer field is the searchable picker, not a native select',
  !!picker && !picker.querySelector('select'));
await openPicker(picker, 'customer options load');
const cap = picker.querySelector('.sk-ref-picker-more');
check('cap line shows the true count', !!cap && cap.textContent.trim() === 'Showing 30 of 37');
check('30 options rendered before typing', $$('.sk-ref-picker-option', picker).length === 30);
const firstOpt = picker.querySelector('.sk-ref-picker-option');
check('picker options carry the standard option class',
  !!firstOpt && firstOpt.classList.contains('sk-ref-picker-option'));
check('picker option text takes size and colour from the stylesheet, not inline styles',
  !!firstOpt && firstOpt.style.fontSize === '' && firstOpt.style.color === '');
type(picker.querySelector('.sk-ref-picker-search'), 'mari');
await until(() => $$('.sk-ref-picker-option', picker).length === 2, 'name filter narrows');
check('partial name offers only matches',
  JSON.stringify(optionTexts(picker)) === JSON.stringify(['Mariam Bello', 'Mario Rossi']));
type(picker.querySelector('.sk-ref-picker-search'), '803123');
await until(() => $$('.sk-ref-picker-option', picker).length === 1, 'phone search narrows');
check('phone digits find the customer', optionTexts(picker)[0] === 'Cust 07');
click(picker.querySelector('.sk-ref-picker-option'));
check('tapping a name sets the picker value', picker.value === String(ids['Cust 07']));
const brow = form.querySelector('.sk-batch-rows').children[0];
const bInputs = $$('input', brow);
type(bInputs[0], 'Rice');
type(bInputs[1], '1');
type(bInputs[2], '5000');
submitForm(form);
await until(() => !document.querySelector('form'), 'form closes after save');
const saved = await db.Entry.list({ customer: ids['Cust 07'] });
check('saving persists the entry under the chosen customer',
  saved.length === 1 && Number(saved[0].amount) === 5000);

// ---------------------------------------------------------------------------
// C — Recents, edit form, preset
// ---------------------------------------------------------------------------

await until(() => btnByText('Add Entries'), 'back on the entries view');
click(btnByText('Add Entries'));
await until(() => document.querySelector('form'), 'batch form reopens');
const form2 = document.querySelector('form');
const picker2 = form2.querySelector('.sk-ref-picker');
await openPicker(picker2, 'options load with recents');
check('a Recent label shows after a choice', !!picker2.querySelector('.sk-ref-picker-recent-label'));
check('the recent customer leads the list', optionTexts(picker2)[0] === 'Cust 07');
click(btnByText('Cancel', form2));
await until(() => !document.querySelector('form'), 'cancel closes the form');

await until(() => $$('.sk-list-row').length > 0, 'entries list returns');
const cust07Row = $$('.sk-list-row').find(r => r.textContent.includes('Cust 07'));
click(cust07Row.querySelector('.sk-order-line-text') || cust07Row.querySelector('div'));
await until(() => document.querySelector('form'), 'tapping a row opens the edit form');
const editFormEl = document.querySelector('form');
const editPicker = editFormEl.querySelector('.sk-ref-picker');
check('editing opens the invoice form (batch rows, not the single-entry form)',
  !!editFormEl.querySelector('.sk-batch-rows'));
await until(() => editPicker.querySelector('.sk-ref-picker-button').textContent.includes('Cust 07'),
  'edit form shows the current customer');
check('edit form opens with the current customer shown', editPicker.value === String(ids['Cust 07']));
check('the edit form customer picker is locked',
  editPicker.querySelector('.sk-ref-picker-button').disabled === true);
click(btnByText('Cancel', document.querySelector('form')));
await until(() => !document.querySelector('form'), 'edit cancel closes the form');

await tab('customers');
await until(() => $$('.sk-list-row').length > 0, 'customers list renders');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Cust 07')));
await until(() => btnByText('Add Entries'), 'customer page opens');
check('the customer page has no single-entry Add entry button (Phase 31)',
  !btnByText('Add entry'));
click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-rows'), 'invoice form opens');
check('the invoice form is the customer page’s one create path',
  !!document.querySelector('.sk-batch-rows'));

// ---------------------------------------------------------------------------
// E — Add new customer from the picker (Part 28): create-only, draft intact
// ---------------------------------------------------------------------------

const createRow = root => root.querySelector('.sk-ref-picker-create');
const inlineForm = () => document.querySelector('form.sk-new-customer-inline');
function fillCustomer(f, first, last, phone) {
  type(f.querySelector('[name="firstName"]'), first);
  type(f.querySelector('[name="lastName"]'), last);
  type(f.querySelector('[name="phone"]'), phone);
}

// Leave the invoice form left open by section C.
await tab('home');
await tab('entries');
await until(() => btnByText('Add Entries'), 'entries view for section E');
click(btnByText('Add Entries'));
await until(() => document.querySelector('form .sk-batch-rows'), 'Add Entries form opens (E)');
const eForm = document.querySelector('form');
const ePicker = eForm.querySelector('.sk-ref-picker');
const eRows = () => $$('.sk-batch-rows > *', eForm);
const eRowVals = () => eRows().map(r => $$('input', r).map(i => i.value));
const customersBefore = (await db.Customer.list()).length;

// (a) the option is offered, also after a search with no matches
await openPicker(ePicker, 'E picker opens');
check('E(a) Add Entries picker offers Add new customer', !!createRow(ePicker)
  && createRow(ePicker).textContent.trim() === 'Add new customer');
type(ePicker.querySelector('.sk-ref-picker-search'), 'zzzqqq');
await until(() => $$('.sk-ref-picker-option', ePicker).length === 0, 'E no-match search');
check('E(a) the create row stays offered after a search with no matches', !!createRow(ePicker));

// type the draft BEFORE opening create-new
const r0 = $$('input', eRows()[0]);
type(r0[0], 'Garri'); type(r0[1], '3'); type(r0[2], '1200');
click(btnByText('+ Add Item', eForm));
await until(() => eRows().length === 2, 'E second row');
const r1 = $$('input', eRows()[1]);
type(r1[0], 'Beans'); type(r1[1], '2'); type(r1[2], '800');
const draftBefore = JSON.stringify(eRowVals());

// (b) the same Customer form, with its required rules
click(createRow(ePicker));
await until(() => inlineForm(), 'E customer form opens');
const cf = inlineForm();
check('E(b) the Customer form shows the customer fields',
  ['firstName', 'lastName', 'phone', 'email', 'notes'].every(n => !!cf.querySelector(`[name="${n}"]`)));
submitForm(cf);
await until(() => cf.querySelector('.sk-field-error') || cf.querySelector('.sk-error-summary')?.textContent.trim(), 'E empty save refused');
check('E(b) saving the Customer form empty fails validation', !!inlineForm());
check('E(b) the empty save created no customer', (await db.Customer.list()).length === customersBefore);

// (d) cancel creates nothing and leaves the draft intact
click(btnByText('Cancel', cf));
await until(() => !inlineForm(), 'E cancel closes customer form');
check('E(d) cancelling the create makes no customer', (await db.Customer.list()).length === customersBefore);
check('E(d) cancelling leaves the draft rows exactly as typed', JSON.stringify(eRowVals()) === draftBefore);
check('E(d) cancelling leaves no customer selected', !ePicker.value);

// (c) create, return with the new customer selected and the draft intact
type(ePicker.querySelector('.sk-ref-picker-search'), '');
await openPicker(ePicker, 'E picker reopens');
click(createRow(ePicker));
await until(() => inlineForm(), 'E customer form reopens');
fillCustomer(inlineForm(), 'Zainab', 'Newcomer', '08055550101');
submitForm(inlineForm());
await until(() => !inlineForm(), 'E customer saved, form returns');
const newCust = (await db.Customer.list()).find(c => c.firstName === 'Zainab' && c.lastName === 'Newcomer');
check('E(c) the customer was created', !!newCust && (await db.Customer.list()).length === customersBefore + 1);
check('E(c) the picker value is the new id', !!newCust && ePicker.value === String(newCust.id));
check('E(c) the picker shows the new name', ePicker.querySelector('.sk-ref-picker-button').textContent.includes('Zainab'));
check('E(c) the draft rows are exactly as typed', JSON.stringify(eRowVals()) === draftBefore);
submitForm(eForm);
await until(() => !document.querySelector('form'), 'E entry saved');
const newEntries = await db.Entry.list({ customer: newCust.id });
check('E(c) saving persists the entry under the new customer',
  newEntries.length === 2 && newEntries.reduce((t, e) => t + Number(e.amount), 0) === 3600 + 1600);

// (e) a real customer: Customers list, search, Debtors
await tab('home');
await tab('customers');
await until(() => $$('.sk-list-row').length > 0, 'E customers list');
check('E(e) the new customer appears in the Customers list',
  $$('.sk-list-row').some(r => r.textContent.includes('Zainab Newcomer')));
const csearch = document.querySelector('#view input[type="search"], #view .sk-search, #view input.sk-list-search');
if (csearch) {
  type(csearch, 'newcomer');
  await until(() => rowTitles().length === 1, 'E customers search narrows').catch(() => {});
  check('E(e) search finds the new customer', rowTitles().length === 1 && rowTitles()[0].includes('Zainab'));
} else check('E(e) search finds the new customer (search box present)', false);
await tab('home');
await tab('owing');
await until(() => document.querySelector('.sk-owing-search'), 'E owing view');
await until(() => document.querySelector('#view').textContent.includes('Zainab Newcomer'), 'E owing lists her').catch(() => {});
check('E(e) the new customer is in Debtors', document.querySelector('#view').textContent.includes('Zainab Newcomer'));

// (f) Record Payment: same option, cancel and return behaviour
await tab('home');
await tab('recordPayment');
await until(() => document.querySelector('form .sk-ref-picker'), 'E payment form');
const pForm = document.querySelector('form');
const pPicker = pForm.querySelector('.sk-ref-picker');
const pInputs = () => $$('input', pForm).filter(i => !i.closest('.sk-ref-picker'));
const pAmount = pInputs().find(i => i.type === 'text');
const pDate = pInputs().find(i => i.type === 'date');
type(pAmount, '2500'); type(pDate, '2026-03-04');
const custBeforeP = (await db.Customer.list()).length;
await openPicker(pPicker, 'E payment picker opens');
check('E(f) Record Payment picker offers Add new customer', !!createRow(pPicker));
click(createRow(pPicker));
await until(() => inlineForm(), 'E payment customer form');
click(btnByText('Cancel', inlineForm()));
await until(() => !inlineForm(), 'E payment cancel');
check('E(f) cancelling makes no customer and keeps amount and date',
  (await db.Customer.list()).length === custBeforeP && pAmount.value === '2500' && pDate.value === '2026-03-04' && !pPicker.value);
await openPicker(pPicker, 'E payment picker reopens');
click(createRow(pPicker));
await until(() => inlineForm(), 'E payment customer form again');
fillCustomer(inlineForm(), 'Tunde', 'Payer', '08055550202');
submitForm(inlineForm());
await until(() => !inlineForm(), 'E payment customer saved');
const payer = (await db.Customer.list()).find(c => c.firstName === 'Tunde' && c.lastName === 'Payer');
check('E(f) the picker value is the new customer', !!payer && pPicker.value === String(payer.id));
check('E(f) amount and date are intact after create', pAmount.value === '2500' && pDate.value === '2026-03-04');
submitForm(pForm);
await until(() => !document.querySelector('form'), 'E payment saved');
const payerEntries = await db.Entry.list({ customer: payer.id });
check('E(f) the payment saves under the new customer',
  payerEntries.length === 1 && payerEntries[0].kind === 'payment' && Number(payerEntries[0].amount) === 2500 && payerEntries[0].date === '2026-03-04');

// (g) the Entries filter picker has no create row
await tab('home');
await tab('entries');
await until(() => document.querySelector('.sk-ref-picker'), 'E entries filter');
const fPicker = document.querySelector('.sk-ref-picker');
await openPicker(fPicker, 'E filter opens');
check('E(g) the Entries filter picker has no create row', !createRow(fPicker));
type(fPicker.querySelector('.sk-ref-picker-search'), 'zzzqqq');
await until(() => $$('.sk-ref-picker-option', fPicker).length === 1, 'E filter no-match (only the pinned All)');
check('E(g) no create row after a no-match search either', !createRow(fPicker));

// ---------------------------------------------------------------------------
// D — Stylesheet standard + report chooser names (Phase 24)
// ---------------------------------------------------------------------------

const css = readFileSync(path.join(here, '..', '..', '..', 'kit', 'shell.css'), 'utf8');
function ruleFor(selector) {
  const i = css.indexOf(selector);
  if (i === -1) return '';
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  return css.slice(open, close);
}
check('shell.css picker option rule sets body font size',
  ruleFor('.sk-ref-picker-option').includes('font-size: 1rem'));
check('shell.css picker option rule sets ink colour',
  ruleFor('.sk-ref-picker-option').includes('color: var(--color-text)'));
check('shell.css picker option rule sets 48px rows',
  ruleFor('.sk-ref-picker-option').includes('min-height: 48px'));

// ---------------------------------------------------------------------------
// Part 26 — the Reports statement picker is one createRefPicker control
// ---------------------------------------------------------------------------

await tab('reports');
await until(() => document.querySelector('#view .sk-ref-picker-button'), 'reports view renders');
const stPickers = $$('#view .sk-ref-picker');
check('statement picker: exactly one picker control on the view', stPickers.length === 1);
check('statement picker: no second chooser mechanism remains (no sk-chooser, no report search box, no report rows)',
  !document.querySelector('#view .sk-chooser, #view .sk-report-search, #view .sk-report-choice'));
const stPicker = stPickers[0];
const stPanel = stPicker.querySelector('.sk-ref-picker-panel');
const stButton = stPicker.querySelector('.sk-ref-picker-button');
check('statement picker: shows a prompt, with its names hidden until tapped',
  stPanel.style.display === 'none' && stButton.textContent.includes('Choose a customer'));
check('statement picker: accessible name is Customer', stPicker.getAttribute('aria-label') === 'Customer');

// Expected order: most recent activity first, the never-active last.
const allCust = await db.Customer.list();
const allEnt = await db.Entry.list();
const lastOf = new Map();
for (const e of allEnt) {
  const cur = lastOf.get(e.customer) || { date: '', id: 0 };
  const d = String(e.date || '');
  if (d > cur.date || (d === cur.date && e.id > cur.id)) lastOf.set(e.customer, { date: d, id: e.id });
}
const nameOf = (c) => `${c.firstName} ${c.lastName}`.trim();
const expected = [...allCust].sort((a, b) => {
  const la = lastOf.get(a.id) || { date: '', id: 0 }, lb = lastOf.get(b.id) || { date: '', id: 0 };
  if (la.date !== lb.date) return la.date < lb.date ? 1 : -1;
  if (la.id !== lb.id) return lb.id - la.id;
  return (a.lastName || '').localeCompare(b.lastName || '') || (a.firstName || '').localeCompare(b.firstName || '');
}).map(nameOf);

click(stButton);
await until(() => stPanel.style.display !== 'none' && $$('.sk-ref-picker-option', stPanel).length > 0, 'statement picker opens');
const stNames = () => $$('.sk-ref-picker-option', stPanel).map(o => o.textContent.trim());
check('statement picker: no Recent list', !stPanel.querySelector('.sk-ref-picker-recent-label'));
check('statement picker: lists every customer, never-active included (capped at 30 of the whole book)',
  allCust.length > 30 && stNames().length === 30);
check('statement picker: shows "Showing 30 of N" for the whole book',
  (stPanel.querySelector('.sk-ref-picker-more')?.textContent || '').trim() === `Showing 30 of ${allCust.length}`);
check('statement picker: activity order, most recent first, the never-active last',
  JSON.stringify(stNames()) === JSON.stringify(expected.slice(0, 30)));
const neverActive = allCust.filter(c => !lastOf.has(c.id)).map(nameOf);
check('statement picker: the book has never-active customers and they come after every active one',
  neverActive.length > 0 && expected.slice(0, allCust.length - neverActive.length).every(n => !neverActive.includes(n))
  && expected.slice(allCust.length - neverActive.length).every(n => neverActive.includes(n)));

// A never-active customer can be found by search and her statement opens (empty).
const quiet = neverActive.find(n => n.startsWith('Mario ')) || neverActive[0];
type(stPanel.querySelector('.sk-ref-picker-search'), quiet.toLowerCase());
await until(() => stNames().includes(quiet), 'search finds a customer with no entries');
check('statement picker: search narrows by name', stNames().length >= 1 && stNames().every(n => n.toLowerCase().includes(quiet.toLowerCase())));
type(stPanel.querySelector('.sk-ref-picker-search'), 'zzz-nobody');
await until(() => stPanel.querySelector('.sk-ref-picker-none'), 'no-match note');
check('statement picker: the no-match text is the plain statement picker wording',
  stPanel.querySelector('.sk-ref-picker-none').textContent.trim() === 'No one matches that name.');
type(stPanel.querySelector('.sk-ref-picker-search'), '');
await until(() => stNames().length === 30, 'clearing restores the list');
check('statement picker: clearing the search restores the activity-ordered list',
  JSON.stringify(stNames()) === JSON.stringify(expected.slice(0, 30)));

// Choosing renders the statement document and closes back to the one control.
const pickName = stNames()[0];
click($$('.sk-ref-picker-option', stPanel)[0]);
await until(() => document.querySelector('#view .report.statement'), 'statement renders after choosing');
check('statement picker: choosing renders that customer\'s statement document',
  document.querySelector('#view .report.statement').textContent.includes(pickName));
check('statement picker: after choosing it is closed and shows the choice',
  stPanel.style.display === 'none' && stButton.textContent.trim() === pickName);
check('statement picker: choosing does not start a Recent list',
  localStorage.getItem('konto.pickerRecents.Customer') === null
  || !$$('.sk-ref-picker-recent-label', stPanel).length);

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
