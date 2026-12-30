/**
 * apps/konto/tests/section-switch.js
 *
 * Debtors holds two sections, so it carries one section switch at the top
 * (kit/pagehead.js createSectionSwitch):
 *   - the switch sits beneath the page head and the headline totals, above both
 *     sections, and shows both section names at once, the current one marked;
 *   - one tap switches; the other pane is truly hidden (the hidden attribute),
 *     and the page is returned to its top;
 *   - "Total owed" and "Total advances" stay above the switch on either view;
 *   - each section keeps its own search text, sort choice and shown count
 *     across switches, and switching never resets the other section;
 *   - the advances search finds a name beyond the first 50;
 *   - the default view is Debtors, unchanged;
 *   - an empty section states so plainly and the other stays one tap away,
 *     and a section with nobody in it reads a zero total, not a missing one;
 *   - the switch does not print.
 *
 * Run in Node (from the repo root):
 *   node apps/konto/tests/section-switch.js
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

// --- B: the switch on Debtors -------------------------------------------
let scrolls = 0;
window.scrollTo = () => { scrolls++; };
await tab('owing');
await until(() => document.querySelector('.sk-section-switch'), 'section switch');
const sw = () => document.querySelector('.sk-section-switch');
const opts = () => $$('.sk-section-switch__option');
const owingPane = () => document.querySelector('.sk-owing-pane');
const advPane = () => document.querySelector('.sk-advance-pane');
const owingCards = () => $$('.balance-card', owingPane()).filter(c => !c.classList.contains('sk-advance-card'));
const advCards = () => $$('.sk-advance-card', advPane());
const current = () => opts().filter(o => o.getAttribute('aria-current') === 'true').map(o => o.textContent.trim());
const totalsText = () => $$('.sk-section-totals .sk-stat').map(s => s.textContent);
const swOpt = (label) => opts().find(o => o.textContent.trim() === label);

const kids = [...sw().parentElement.children];
check('switch: one switch on the page', $$('.sk-section-switch').length === 1);
check('switch: offers exactly Debtors and Advances, in that order', opts().map(o => o.textContent.trim()).join('|') === 'Debtors|Advances');
check('switch: sits above both sections, below the totals', kids.indexOf(sw()) < kids.indexOf(owingPane()) && kids.indexOf(sw()) < kids.indexOf(advPane()) && sw().previousElementSibling.classList.contains('sk-section-totals'));
check('switch: the page header is still Debtors', /Debtors/.test(document.querySelector('h1, .sk-view-title')?.textContent || ''));
check('switch: nothing else precedes it but the page head and totals', kids.indexOf(sw()) <= 2);
check('switch: the options are buttons, 2 in one group with a label', opts().every(o => o.tagName === 'BUTTON') && sw().getAttribute('role') === 'group' && !!sw().getAttribute('aria-label'));
check('switch: does not print (sk-no-print)', sw().classList.contains('sk-no-print'));
check('default: Debtors is the current section', current().join() === 'Debtors');
check('default: the debts pane shows, the advances pane is hidden', owingPane().hidden === false && advPane().hidden === true);
check('default: the hidden pane is hidden by attribute and by rule', advPane().hasAttribute('hidden') && /\.sk-section-pane\[hidden\]\s*\{\s*display:\s*none/.test(readFileSync(path.join(appDir, '../../kit/shell.css'), 'utf8')));
check('default: 50 debts of 60 show, as before', owingCards().length === 50 && $$('.sk-owing-count').map(c => c.textContent.trim()).join() === 'Showing 50 of 60');
check('default: the debts search keeps its placeholder', document.querySelector('.sk-owing-search').placeholder === 'Search debtors…');
check('totals: both headline totals show above the switch', totalsText().length === 2 && totalsText()[0].includes(moneyText(owedTotal)) && totalsText()[1].includes('Total advances') && totalsText()[1].includes(moneyText(advTotal)));
check('totals: neither total sits inside a section pane', $$('.sk-section-totals').every(t => !t.closest('.sk-section-pane')));

// One tap on the other half switches.
const scrollsBefore = scrolls;
click(swOpt('Advances'));
check('tap: Advances becomes current', current().join() === 'Advances');
check('tap: the advances pane shows and the debts pane is hidden', advPane().hidden === false && owingPane().hidden === true);
check('tap: the page returns to its top', scrolls === scrollsBefore + 1);
check('tap: 50 advances of 60 show, with their own count', advCards().length === 50 && $$('.sk-advance-count').map(c => c.textContent.trim()).join() === 'Showing 50 of 60');
check('tap: both totals still read in full on the advances view', totalsText()[0].includes(moneyText(owedTotal)) && totalsText()[1].includes(moneyText(advTotal)));
click(swOpt('Advances'));
check('tap: tapping the current half is a no-op (no scroll)', scrolls === scrollsBefore + 1);
check('tap: the advances search has its own placeholder', document.querySelector('.sk-advance-search').placeholder === 'Search advances…');
check('tap: the two sections carry the same tools (search, sort, list)', !!advPane().querySelector('.sk-advance-search') && !!advPane().querySelector('.sk-sort-control') && !!owingPane().querySelector('.sk-owing-search') && !!owingPane().querySelector('.sk-sort-control'));

// The advances search reaches past the first 50 (advances are Cap 061..120).
const aSearch = document.querySelector('.sk-advance-search');
const oSearch = document.querySelector('.sk-owing-search');
type(aSearch, 'Cap 117');
await until(() => advCards().length === 1, 'advances search');
check('advances search: finds a name beyond the first 50', advCards().length === 1 && advCards()[0].textContent.includes('Cap 117'));
check('advances search: totals still the full sums', totalsText()[1].includes(moneyText(advTotal)));
check('advances search: does not narrow Debtors', owingCards().length === 50 && oSearch.value === '');
type(aSearch, '');
await until(() => advCards().length === 50, 'advances search cleared');

// Each section keeps its own state across switches.
click($$('.sk-advance-more')[0]);
await until(() => advCards().length === 60, 'advances shown 60');
const advSort = $$('.sk-sort-control', advPane())[0];
click($$('.sk-sort-button', advSort)[0]);
click($$('.sk-sort-option', advSort).find(o => /Name/.test(o.textContent)));
await until(() => advCards().length === 50, 'advances sort reset');
click($$('.sk-advance-more')[0]);
await until(() => advCards().length === 60, 'advances 60 again');
type(aSearch, 'Cap 07');
await until(() => advCards().length === 10, 'advances search Cap 07');
const advSortLabel = $$('.sk-sort-button', advPane())[0].textContent;
click(swOpt('Debtors'));
check('state: back on Debtors, its list is as it was (50 shown, no search)', owingCards().length === 50 && oSearch.value === '' && owingPane().hidden === false);
type(oSearch, 'Cap 059');
await until(() => owingCards().length === 1, 'owing search');
const owSort = $$('.sk-sort-control', owingPane())[0];
click($$('.sk-sort-button', owSort)[0]);
click($$('.sk-sort-option', owSort).find(o => /Name/.test(o.textContent)));
const owSortLabel = $$('.sk-sort-button', owingPane())[0].textContent;
click(swOpt('Advances'));
check('state: the advances section kept its search text', aSearch.value === 'Cap 07' && advCards().length === 10);
check('state: the advances section kept its sort choice', $$('.sk-sort-button', advPane())[0].textContent === advSortLabel && /Name/.test(advSortLabel));
check('state: switching did not touch the debts search', oSearch.value === 'Cap 059');
type(aSearch, '');
await until(() => advCards().length === 50, 'advances search cleared returns that section to 50');
click($$('.sk-advance-more')[0]);
await until(() => advCards().length === 60, 'advances shown 60 before leaving');
click(swOpt('Debtors'));
check('state: the debts section kept its search text and sort', oSearch.value === 'Cap 059' && owingCards().length === 1 && $$('.sk-sort-button', owingPane())[0].textContent === owSortLabel);
type(oSearch, '');
await until(() => owingCards().length === 50, 'debts search cleared');
click($$('.sk-owing-more')[0]);
await until(() => owingCards().length === 60, 'debts shown 60');
click(swOpt('Advances'));
check('state: the advances shown count (60) survived the round trip', advCards().length === 60);
click(swOpt('Debtors'));
check('state: the debts shown count (60) survived the round trip', owingCards().length === 60);

// --- C: empty sections ------------------------------------------------------
// Settle every debt: the debts section says so, the advances stay one tap away.
const allEntries = await db.Entry.list();
for (const e of allEntries.filter(e => e.kind === 'credit')) await db.Entry.remove(e.id);
await tab('home');
await tab('owing');
await until(() => document.querySelector('.sk-section-switch') && advCards().length > 0, 'owing view, no debts');
check('empty debts: the switch still lists both sections', opts().map(o => o.textContent.trim()).join('|') === 'Debtors|Advances');
check('empty debts: Debtors states so plainly', current().join() === 'Debtors' && !owingPane().hidden && /No debtors\./.test(owingPane().textContent));
check('empty debts: the total reads zero, not missing', /Total owed/.test(totalsText()[0]) && /0/.test(totalsText()[0]) && totalsText()[1].includes(moneyText(advTotal)));
click(swOpt('Advances'));
check('empty debts: Advances is one tap away and lists the advances', advCards().length === 50 && advPane().hidden === false);
// Remove the advances too: the advances section states so plainly.
for (const e of (await db.Entry.list()).filter(e => e.kind === 'payment')) await db.Entry.remove(e.id);
await tab('home');
await tab('owing');
await until(() => document.querySelector('.sk-section-switch') && /No debtors/.test(document.body.textContent), 'owing view, nobody');
click(swOpt('Advances'));
check('empty advances: the section states so plainly', /No advances\./.test(advPane().textContent) && advCards().length === 0);
check('empty advances: the total reads zero', /Total advances/.test(totalsText()[1]) && /0/.test(totalsText()[1]));
check('empty advances: the switch still lists both sections', opts().length === 2 && !!swOpt('Debtors'));
check('empty: no leftover heading from the old stacked layout', !document.querySelector('.sk-advance-heading'));

console.log(`${assertions - failures}/${assertions} assertions passed`);
process.exit(failures ? 1 : 0);
