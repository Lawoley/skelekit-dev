/**
 * apps/konto/tests/list-cap.js
 *
 * Every list of names shows 50 records at a time with a "Show More" control
 * (+50 per tap) until the full list shows. The cap is a display cap only:
 *   - customers list: 50 rows, +50 per tap, search reaches past the first 50,
 *     sort resets to 50, the summary strip keeps the full count;
 *   - Debtors: the debts and the Advances each show 50 with their
 *     own control, "Total owed" and "Total advances" stay the full sums,
 *     search reaches past 50 in both, each sort resets its own section to 50;
 *   - History: the period's rows show 50, the totals stay the full sums, a
 *     new period resets to 50;
 *   - Entries (global): 50 orders/entries, +50 per tap.
 *
 * Run in Node (from the repo root):
 *   node apps/konto/tests/list-cap.js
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
function openSortMenu(root = document) {
  click($$('.sk-sort-button', root)[0]);
  return $$('.sk-sort-option', root);
}
function chooseSort(label, root = document) {
  const opt = openSortMenu(root).find(o => o.textContent.replace(/^✓ /, '').trim() === label);
  if (!opt) throw new Error('no sort option: ' + label);
  click(opt);
}
function sortButtonText(root = document) {
  return $$('.sk-sort-button', root)[0].textContent;
}
function menuIsOpen(root = document) {
  return $$('.sk-sort-menu', root).some(m => m.style.display !== 'none');
}
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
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
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
// Phase 39: entry dates now render in human form ("1 Dec 2026") — text-matching
// checks use the display form; stored/seeded dates stay ISO.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const daysAgoDisplay = (n) => { const d = new Date(Date.now() - n * 864e5); return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => t.textContent.trim());

// ---------------------------------------------------------------------------
// Seed: 130 customers. 60 owe, 60 are ahead (advance), 10 are settled.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const today = new Date().toISOString().slice(0, 10);
const N = 130, OWE = 60, AHEAD = 60;
const pad = (n) => String(n).padStart(3, '0');
for (let i = 1; i <= N; i++) {
  const id = await db.Customer.add({ firstName: 'Cap', lastName: pad(i), phone: '0800 000 ' + pad(i) });
  if (i <= OWE) await db.Entry.add({ customer: id, kind: 'credit', item: 'Rice', amount: 1000 + i, date: today });
  else if (i <= OWE + AHEAD) await db.Entry.add({ customer: id, kind: 'payment', amount: 2000 + i, date: today });
}
const owedTotal = Array.from({ length: OWE }, (_, k) => 1000 + k + 1).reduce((a, b) => a + b, 0);
const advTotal = Array.from({ length: AHEAD }, (_, k) => 2000 + OWE + k + 1).reduce((a, b) => a + b, 0);
const moneyText = (n) => n.toLocaleString('en-US');

await import('../app.js');
await until(() => document.querySelector('.sk-home'), 'home on boot');

const countLine = (root = document) => $$('.sk-list-count', root).map(c => c.textContent.trim());
const moreBtns = () => $$('.sk-list-more');

// --- A: customers list ------------------------------------------------------
await tab('customers');
await until(() => $$('.sk-list-row').length === 50, 'customers render 50');
check('customers: exactly 50 rows', $$('.sk-list-row').length === 50);
check('customers: Showing 50 of 130', countLine().includes('Showing 50 of 130'));
check('customers: the summary strip keeps the full count', /130/.test(document.querySelector('.sk-list-summary').textContent));
click(moreBtns()[0]);
await until(() => $$('.sk-list-row').length === 100, 'customers 100');
check('customers: Show More adds 50', $$('.sk-list-row').length === 100 && countLine().includes('Showing 100 of 130'));
click(moreBtns()[0]);
await until(() => $$('.sk-list-row').length === 130, 'customers 130');
check('customers: last tap shows the remaining 30 and the control goes', $$('.sk-list-row').length === 130 && moreBtns().length === 0);
check('customers: the summary strip still says 130', /130/.test(document.querySelector('.sk-list-summary').textContent));
chooseSort('Name');
await until(() => $$('.sk-list-row').length === 50, 'customers sort resets to 50');
check('customers: a sort change resets to 50', $$('.sk-list-row').length === 50);
click(moreBtns()[0]);
await until(() => $$('.sk-list-row').length === 100, 'customers 100 again');
const cSearch = document.querySelector('.sk-list-search');
type(cSearch, 'Cap 128');
await until(() => $$('.sk-list-row').length === 1, 'search reaches record 128');
check('customers: search finds a person beyond the first 50', $$('.sk-list-row').length === 1 && $$('.sk-list-row')[0].textContent.includes('Cap 128'));
type(cSearch, '');
await until(() => $$('.sk-list-row').length === 50, 'clearing search resets to 50');
check('customers: clearing the search resets to 50', $$('.sk-list-row').length === 50);

// --- B: Debtors ---------------------------------------------------------
await tab('owing');
await until(() => $$('.sk-advance-card').length > 0, 'owing view');
const owingCards = () => $$('.balance-card').filter(c => !c.classList.contains('sk-advance-card'));
const advCards = () => $$('.sk-advance-card');
const strips = () => $$('.sk-section-totals .sk-stat').map(s => s.textContent);
check('owing: exactly 50 debts rendered of 60', owingCards().length === 50);
check('advance: exactly 50 advances rendered of 60', advCards().length === 50);
check('owing: Showing 50 of 60 on both sections', $$('.sk-owing-count').map(c => c.textContent.trim()).join() === 'Showing 50 of 60' && $$('.sk-advance-count').map(c => c.textContent.trim()).join() === 'Showing 50 of 60');
check('owing: the advance control is the shared Show More control', !!document.querySelector('.sk-advance-more.sk-list-more') && document.querySelector('.sk-advance-more').textContent === 'Show More');
check('owing: "Total owed" is the full sum', strips()[0].includes(moneyText(owedTotal)));
check('advance: "Total advances" is the full sum', strips()[1].includes(moneyText(advTotal)));
click(document.querySelector('.sk-advance-more'));
await until(() => advCards().length === 60, 'advance 60');
check('advance: Show More adds the rest', advCards().length === 60 && !document.querySelector('.sk-advance-more'));
check('advance: the debts section is untouched by the advance control', owingCards().length === 50);
click(document.querySelector('.sk-owing-more'));
await until(() => owingCards().length === 60, 'owing 60');
check('owing: Show More adds the rest', owingCards().length === 60 && !document.querySelector('.sk-owing-more'));
check('advance: totals unchanged after paging', strips()[0].includes(moneyText(owedTotal)) && strips()[1].includes(moneyText(advTotal)));
// A sort change on the advance section resets that section only.
const advSort = $$('.sk-sort-control')[1];
click($$('.sk-sort-button', advSort)[0]);
click($$('.sk-sort-option', advSort).find(o => /Name/.test(o.textContent)));
await until(() => advCards().length === 50, 'advance sort resets to 50');
check('advance: a sort change resets the section to 50', advCards().length === 50 && owingCards().length === 60);
// A sort change on the debts section resets the debts.
const owSort = $$('.sk-sort-control')[0];
click($$('.sk-sort-button', owSort)[0]);
click($$('.sk-sort-option', owSort).find(o => /Name/.test(o.textContent)));
await until(() => owingCards().length === 50, 'owing sort resets to 50');
check('owing: a sort change resets the section to 50', owingCards().length === 50);
// Search runs over everyone: an advance beyond the first 50 and a debt beyond the first 50.
// Each section has its own search (the switch keeps both built): the advances search is
// .sk-advance-search, the debts search is .sk-owing-search.
const oSearch = document.querySelector('.sk-owing-search');
const aSearch = document.querySelector('.sk-advance-search');
type(aSearch, 'Cap 117');
await until(() => advCards().length === 1, 'advance search');
check('advance: search finds a person beyond the first 50', advCards().length === 1 && advCards()[0].textContent.includes('Cap 117'));
type(oSearch, 'Cap 059');
await until(() => owingCards().length === 1, 'owing search');
check('owing: search finds a person beyond the first 50 (by name order)', owingCards().length === 1 && owingCards()[0].textContent.includes('Cap 059'));
check('totals still full while a search narrows the view', strips()[0].includes(moneyText(owedTotal)) && strips()[1].includes(moneyText(advTotal)));
type(oSearch, ''); type(aSearch, '');
await until(() => advCards().length === 50 && owingCards().length === 50, 'search cleared');
check('clearing the search returns both sections to 50', advCards().length === 50 && owingCards().length === 50);

// --- C: History -------------------------------------------------------------
await tab('home');
await tab('history');
await until(() => $$('.balance-card').length > 0, 'history rows');
const histRows = () => $$('.balance-card');
check('history: exactly 50 of 120 rows', histRows().length === 50 && countLine().includes('Showing 50 of 120'));
const stripText = document.querySelector('.sk-list-summary').textContent;
check('history: totals are the full sums', stripText.includes(moneyText(owedTotal)) && stripText.includes(moneyText(advTotal)));
click(moreBtns()[0]);
await until(() => histRows().length === 100, 'history 100');
check('history: Show More adds 50', histRows().length === 100);
const hDate = document.querySelector('input[type="date"]');
hDate.dispatchEvent(new window.Event('change', { bubbles: true }));
await until(() => histRows().length === 50, 'history reset on new period');
check('history: a new period resets to 50', histRows().length === 50);
click(moreBtns()[0]); click(moreBtns()[0]);
await until(() => histRows().length === 120, 'history 120');
check('history: the full period can be shown', histRows().length === 120 && moreBtns().length === 0);

// --- D: Entries (global) ----------------------------------------------------
await tab('home');
await tab('entries');
await until(() => $$('.sk-list-row').length > 0, 'entries rows');
check('entries: 50 rows of 120 orders/entries', $$('.sk-list-row').length === 50 && countLine().includes('Showing 50 of 120'));
click(moreBtns()[0]);
await until(() => $$('.sk-list-row').length === 100, 'entries 100');
check('entries: Show More adds 50', $$('.sk-list-row').length === 100);

console.log(`${assertions - failures}/${assertions} assertions passed`);
process.exit(failures ? 1 : 0);
