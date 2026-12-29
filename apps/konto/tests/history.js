/**
 * apps/konto/tests/history.js
 *
 * Phase 38, Item 2 — the phone's back is the app's back: browser history
 * walks in-app views one at a time (Home → Customers → customer detail),
 * back lands on the logical parent, and typed forms autosave drafts
 * instead of asking to discard. jsdom implements history traversal and fires
 * popstate, so the walk is driven with real history.back() calls.
 *
 * Run in Node:
 *   node apps/konto/tests/history.js
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  process.exit(2);
}
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  process.exit(2);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/konto/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.history = dom.window.history;

let confirmAnswer = true;
const confirmMessages = [];
globalThis.confirm = (msg) => { confirmMessages.push(msg); return confirmAnswer; };
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(25);
  }
  throw new Error('timeout waiting for: ' + what);
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

const { db } = await import('../generated/db.js');
const cust = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08030000000' });
await db.Entry.add({ customer: cust, date: '2026-12-01', kind: 'credit', item: 'Rice', amount: 5000 });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('boots to Home', true);

// Home → Customers → detail, via the app's own controls.
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();
// Wait for the list rows themselves: the summary element is appended when
// the list shell renders, before the rows are painted, so a summary wait
// raced the row lookup.
await until(() => [...view.querySelectorAll('.sk-list-row')].some(r => r.textContent.includes('Adaeze Obi')), 'customers list render');
const row = [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze Obi'));
row.querySelector('div').click();
await until(() => row.querySelector('.sk-row-open'), 'row expansion');
row.querySelector('.sk-row-open').click();
await until(() => view.querySelector('h1.detail-name'), 'customer detail');
report('walked Home → Customers → detail through the app', true);

// Browser back: detail → Customers (one view at a time, still in the app).
dom.window.history.back();
await until(() => view.querySelector('.sk-list-summary') && !view.querySelector('h1.detail-name'), 'back to customers');
report('browser back walks detail → Customers, not out of the app', true);

// Browser back: Customers → Home.
dom.window.history.back();
await until(() => view.querySelector('.sk-home'), 'back to home');
report('browser back walks Customers → Home', true);

// Typed form + browser back: the draft autosaves, back lands on the
// logical parent (Home) with no discard confirmation, and reopening
// the form restores the typing.
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'customers again');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Customer').click();
await until(() => view.querySelector('form'), 'customer form');
const nameInput = view.querySelector('form [data-field="firstName"] input');
type(nameInput, 'Unsaved Person');
await sleep(500);
confirmMessages.length = 0;
confirmAnswer = false;
dom.window.history.back();
await until(() => view.querySelector('.sk-home') && !view.querySelector('form'), 'back to parent home');
report('typed form + browser back: no discard confirmation, parent is Home',
  confirmMessages.length === 0, JSON.stringify(confirmMessages));
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'customers for draft');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Customer').click();
await until(() => view.querySelector('form [data-field="firstName"] input'), 'customer form again');
report('draft restored on reopen',
  view.querySelector('form [data-field="firstName"] input').value === 'Unsaved Person'
  && view.textContent.includes('Draft restored'));
dom.window.history.back();
await until(() => view.querySelector('.sk-home') && !view.querySelector('form'), 'back home again');

// Clean form + browser back: plain back, no confirmation.
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'customers once more');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Customer').click();
await until(() => view.querySelector('form'), 'clean form');
confirmMessages.length = 0;
dom.window.history.back();
await until(() => view.querySelector('.sk-home') && !view.querySelector('form'), 'plain back from clean form');
report('clean form + browser back is a plain back (no confirmation)', confirmMessages.length === 0);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
