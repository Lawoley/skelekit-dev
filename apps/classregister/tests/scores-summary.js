/**
 * apps/classregister/tests/scores-summary.js
 *
 * The Scores lists state their own summary strip, like every other list:
 *   - the Scores view reads "N scores" for the working term, and "X of N scores"
 *     when the student filter narrows it (the total is the whole term, not the filter);
 *   - a student's page reads "X scores" for that student alone;
 *   - the label agrees with the total, not the rows in view ("1 of 6 scores");
 *   - a score from another term is not counted in the working term's strip.
 *
 * Run in Node (from the repo root):
 *   node apps/classregister/tests/scores-summary.js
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

const dom = new JSDOM(html, { url: 'https://localhost/apps/classregister/' });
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
window.scrollTo = () => {};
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
  const pivotFor = () => document.querySelector(`.sk-home-pivot[data-view-target="${view}"]`);
  const backBtn = () => [...document.querySelectorAll('button')]
    .find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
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
}
// Part 14: a score row is name, assessment and subject on separate lines; the order check reads name and assessment together.
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => {
  const next = t.nextElementSibling;
  const isScore = next && /^Test \d/.test(next.textContent.trim());
  return t.textContent.trim() + (isScore ? ' · ' + next.textContent.trim() : '');
});

// ---------------------------------------------------------------------------
// Seed: 4 students, one subject; Ada has 3 scores, Bola 2, Chi 1, Dayo 0.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const maths = await db.Subject.add({ name: 'A Maths' });
const mk = (firstName, lastName) => db.Pupil.add({ firstName, lastName, gender: 'female' });
const ada = await mk('Ada', 'Okoro');
const bola = await mk('Bola', 'Adeyemi');
const chi = await mk('Chi', 'Eze');
await mk('Dayo', 'Bello');
const give = async (pupil, n) => { for (let i = 1; i <= n; i++) await db.Score.add({ pupil, subject: maths, assessment: 'Test ' + i, score: 10 + i, maxScore: 100 }); };
await give(ada, 3); await give(bola, 2); await give(chi, 1);

await import('../app.js');
await until(() => document.querySelector('.sk-home'), 'home on boot');

const strip = () => $$('#view .sk-stats').map(s => s.textContent.replace(/\s+/g, ' ').trim());
const rows = () => $$('.sk-list-row');

// --- A: the Scores view ------------------------------------------------------
await tab('scores');
await until(() => rows().length === 6, 'six score rows');
check('scores view: exactly one strip', strip().length === 1);
check('scores view: unfiltered strip reads "6 scores"', strip()[0] === '6 scores');

// Student filter (the chooser above the list).
const filter = document.querySelector('#view .sk-ref-picker');
click(filter.querySelector('.sk-ref-picker-button'));
await until(() => $$('.sk-ref-picker-option', filter).length > 0, 'filter options');
click($$('.sk-ref-picker-option', filter).find(o => o.textContent.includes('Ada Okoro')));
await until(() => rows().length === 3, 'filtered to Ada');
check('scores view: filtering to a student reads "3 of 6 scores"', strip().length === 1 && strip()[0] === '3 of 6 scores');
click(filter.querySelector('.sk-ref-picker-button'));
click($$('.sk-ref-picker-option', filter).find(o => o.textContent.includes('Chi Eze')));
await until(() => rows().length === 1, 'filtered to Chi');
check('scores view: one score in view of six reads "1 of 6 scores", the label agreeing with the total', strip()[0] === '1 of 6 scores');
click(filter.querySelector('.sk-ref-picker-button'));
click($$('.sk-ref-picker-option', filter).find(o => o.textContent.includes('All students')));
await until(() => rows().length === 6, 'filter cleared');
check('scores view: clearing the filter restores "6 scores"', strip().length === 1 && strip()[0] === '6 scores');

// A score from another term is not counted in the working term.
await db.Score.add({ pupil: ada, subject: maths, assessment: 'Old Test', score: 5, maxScore: 100, session: '1999/2000', term: 'Term 3' });
await tab('home');
await tab('scores');
await until(() => rows().length === 6, 'six rows again');
check('scores view: another term\'s score is not counted', strip()[0] === '6 scores');

// --- B: the student page -----------------------------------------------------
await tab('home');
await tab('pupils');
await until(() => rows().length === 4, 'students');
{
  const row = rows().find(r => r.textContent.includes('Okoro'));
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'expansion');
  click(row.querySelector('.sk-row-open'));
}
await until(() => document.querySelector('.detail-name'), 'student page');
await until(() => strip().includes('3 scores'), 'student page strip');
check('student page: Ada\'s Scores section reads "3 scores" (this term only)', strip().includes('3 scores'));

console.log(`${assertions - failures}/${assertions} assertions passed`);
process.exit(failures ? 1 : 0);
