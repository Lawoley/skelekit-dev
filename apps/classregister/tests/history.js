/**
 * apps/classregister/tests/history.js
 *
 * Phase 38, Item 2 — the phone's back is the app's back: browser history
 * walks in-app views one at a time (Home → Customers → customer detail),
 * and the discard guard binds browser back exactly as it binds the
 * in-app back control. jsdom implements history traversal and fires
 * popstate, so the walk is driven with real history.back() calls.
 *
 * Run in Node:
 *   node apps/classregister/tests/history.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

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
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('boots to Home', true);

// Home → Customers → detail, via the app's own controls.
document.querySelector('.sk-home-pivot[data-view-target="pupils"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'pupils list');
const findRow = () => [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze Obi'));
await until(findRow, 'the Adaeze Obi row');
const row = findRow();
row.querySelector('div').click();
await until(() => row.querySelector('.sk-row-open'), 'row expansion');
row.querySelector('.sk-row-open').click();
await until(() => view.querySelector('h1.detail-name'), 'pupil detail');
report('walked Home → Pupils → detail through the app', true);

// Browser back: detail → Customers (one view at a time, still in the app).
dom.window.history.back();
await until(() => view.querySelector('.sk-list-summary') && !view.querySelector('h1.detail-name'), 'back to pupils');
report('browser back walks detail → Pupils, not out of the app', true);

// Browser back: Customers → Home.
dom.window.history.back();
await until(() => view.querySelector('.sk-home'), 'back to home');
report('browser back walks Pupils → Home', true);

// Dirty form + browser back: drafts autosave, so back leaves with no
// discard confirmation and the typing is restored on return.
document.querySelector('.sk-home-pivot[data-view-target="pupils"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'pupils again');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Student').click();
await until(() => view.querySelector('form'), 'pupil form');
const nameInput = view.querySelector('form [data-field="firstName"] input');
type(nameInput, 'Unsaved Person');
await sleep(450); // draft autosave debounce
confirmMessages.length = 0;
dom.window.history.back();
await until(() => !view.querySelector('form'), 'back leaves dirty form');
report('dirty form + browser back asks no discard confirmation',
  confirmMessages.length === 0, JSON.stringify(confirmMessages));
document.querySelector('.sk-home-pivot[data-view-target="pupils"]').click();
await until(() => view.querySelector('.sk-list-summary'), 'pupils for draft');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Student').click();
await until(() => view.querySelector('form'), 'pupil form again');
report('draft restored after back',
  view.querySelector('form [data-field="firstName"] input').value === 'Unsaved Person'
  && view.textContent.includes('Draft restored'));
confirmMessages.length = 0;
dom.window.history.back();
await until(() => !view.querySelector('form'), 'plain back from form');
report('form + browser back is a plain back (no confirmation)', confirmMessages.length === 0);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
