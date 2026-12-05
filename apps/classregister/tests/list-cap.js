/**
 * apps/classregister/tests/list-cap.js
 *
 * Every list of names shows 50 records at a time with a "Show More" control
 * (+50 per tap) until the full list shows. The cap is a display cap only:
 *   - students and subjects lists (kit list component): 50, +50 per tap,
 *     search reaches past 50, sort resets to 50, summary strip keeps the count;
 *   - Summary page: the class-summary table and the attendance list each show
 *     50, search-free but the full count and the class figures stay intact,
 *     and a print (beforeprint) repaints every row, then restores 50;
 *   - subject page: the grades table shows 50 students, the class average
 *     in its footer stays the mean over every student;
 *   - attendance roster: stays whole (it is the register being marked), so
 *     the test pins that it lists all 130 and Mark All Present stages them;
 *   - Add Scores roster: 50 shown, a draft typed on a student beyond the
 *     first 50 survives, Save commits it.
 *
 * Run in Node (from the repo root):
 *   node apps/classregister/tests/list-cap.js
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
// Seed: 130 students, one subject, a score for each, a saved attendance day.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const N = 130;
const pad = (n) => String(n).padStart(3, '0');
const today = new Date().toISOString().slice(0, 10);
const maths = await db.Subject.add({ name: 'A Maths' });
const english = await db.Subject.add({ name: 'English' });
const ids = [];
for (let i = 1; i <= N; i++) {
  const id = await db.Pupil.add({ firstName: 'Cap', lastName: pad(i), gender: i % 2 ? 'female' : 'male' });
  ids.push(id);
  await db.Score.add({ pupil: id, subject: maths, assessment: 'Test 1', score: i % 100, maxScore: 100 });
  await db.Attendance.add({ pupil: id, date: today, status: i % 4 === 0 ? 'absent' : 'present' });
}

await import('../app.js');
await until(() => document.querySelector('.sk-home'), 'home on boot');

const countLine = () => $$('.sk-list-count').map(c => c.textContent.trim());
const moreBtns = () => $$('.sk-list-more');
const rows = () => $$('.sk-list-row');

// --- A: students list -------------------------------------------------------
await tab('pupils');
await until(() => rows().length === 50, 'students render 50');
check('students: exactly 50 rows', rows().length === 50);
check('students: Showing 50 of 130', countLine().includes('Showing 50 of 130'));
check('students: the summary strip keeps the full count', /130/.test(document.querySelector('.sk-list-summary').textContent));
click(moreBtns()[0]);
await until(() => rows().length === 100, 'students 100');
check('students: Show More adds 50', rows().length === 100);
click(moreBtns()[0]);
await until(() => rows().length === 130, 'students 130');
check('students: the last tap shows the remaining 30 and the control goes', rows().length === 130 && moreBtns().length === 0);
const sortBtn = $$('.sk-sort-button')[0];
click(sortBtn);
const opts = $$('.sk-sort-option');
click(opts.find(o => !o.classList.contains('sk-sort-option--active')));
await until(() => rows().length === 50, 'students sort resets');
check('students: a sort change resets to 50', rows().length === 50);
click(moreBtns()[0]);
await until(() => rows().length === 100, 'students 100 again');
const pSearch = document.querySelector('.sk-list-search');
type(pSearch, 'Cap 127');
await until(() => rows().length === 1, 'search beyond 50');
check('students: search finds a student beyond the first 50', rows().length === 1 && rows()[0].textContent.includes('Cap 127'));
type(pSearch, '');
await until(() => rows().length === 50, 'search cleared');
check('students: clearing the search resets to 50', rows().length === 50);

// --- B: subjects list (kit list component; two subjects, so the cap is idle) --
await tab('home');
await tab('subjects');
await until(() => rows().length === 2, 'subjects');
check('subjects: both rows show, no control under the cap', rows().length === 2 && moreBtns().length === 0);
for (let i = 1; i <= 60; i++) await db.Subject.add({ name: 'Extra Subject ' + pad(i) });
await tab('home');
await tab('subjects');
await until(() => rows().length === 50, 'subjects 50');
check('subjects: 50 of 62 rows', rows().length === 50 && countLine().includes('Showing 50 of 62'));
click(moreBtns()[0]);
await until(() => rows().length === 62, 'subjects 62');
check('subjects: Show More shows the remaining 12', rows().length === 62 && moreBtns().length === 0);

// --- C: Summary page --------------------------------------------------------
await tab('home');
await tab('summary');
await until(() => document.querySelector('.report table tbody tr'), 'summary table');
const classRows = () => $$('.report')[0].querySelectorAll('tbody tr').length;
const attRows = () => $$('.report').find(r => /Attendance/i.test(r.querySelector('h2')?.textContent || '')).querySelectorAll('tbody tr').length;
await until(() => $$('.report').length >= 2, 'both reports');
check('summary: class-summary table shows exactly 50 students', classRows() === 50);
check('summary: attendance list shows exactly 50 students', attRows() === 50);
check('summary: both lists state Showing 50 of 130', countLine().filter(t => t === 'Showing 50 of 130').length === 2);
const summaryMore = () => moreBtns();
click(summaryMore()[0]);
await until(() => classRows() === 100, 'class summary 100');
check('summary: class-summary Show More adds 50', classRows() === 100 && attRows() === 50);
click(summaryMore()[0]);
await until(() => classRows() === 130, 'class summary 130');
check('summary: class-summary reaches all 130', classRows() === 130);
// The attendance list is its own section behind the switch: one tap shows it.
click(btnByText('Attendance summary'));
await until(() => !document.querySelector('.sk-summary-attendance-pane').hidden, 'attendance section shows');
const attMore = $$('.sk-list-more', document.querySelector('.sk-summary-attendance-pane'))[0];
click(attMore);
await until(() => attRows() === 100, 'attendance list 100');
click($$('.sk-list-more', document.querySelector('.sk-summary-attendance-pane'))[0]);
await until(() => attRows() === 130, 'attendance list 130');
check('summary: attendance list reaches all 130', attRows() === 130 && moreBtns().length === 0);
// A reload of the date resets the attendance list to 50.
const sDate = document.querySelector('#summaryDate');
sDate.dispatchEvent(new window.Event('change', { bubbles: true }));
await until(() => attRows() === 50, 'attendance list resets');
check('summary: choosing the date again returns the attendance list to 50', attRows() === 50);
// Print stays whole: beforeprint repaints every row, afterprint restores the cap.
window.dispatchEvent(new window.Event('beforeprint'));
check('print: the class-summary table holds all 130 rows', classRows() === 130);
check('print: the attendance list holds all 130 rows', attRows() === 130);
check('print: no Show More control while printing', moreBtns().length === 0);
window.dispatchEvent(new window.Event('afterprint'));
check('print: the cap returns after printing', attRows() === 50);

// --- D: subject page grades table ------------------------------------------
await tab('home');
await tab('subjects');
await until(() => rows().length > 0, 'subjects list');
{
  const row = rows().find(r => (r.querySelector('.sk-row-title') || r).textContent.trim().startsWith('A Maths'));
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'subject expansion');
  click(row.querySelector('.sk-row-open'));
}
await until(() => document.querySelector('table.sk-gt'), 'subject page');
const gtRows = () => document.querySelector('table.sk-gt tbody').rows.length;
check('subject page: exactly 50 students in the grades table', gtRows() === 50);
check('subject page: the count line reads Showing 50 of 130', countLine().includes('Showing 50 of 130'));
const avgCell = () => document.querySelector('table.sk-gt tfoot tr').lastElementChild && [...document.querySelector('table.sk-gt tfoot tr').children].map(c => c.textContent).join('|');
const footBefore = avgCell();
const headText = document.querySelector('.detail-head').textContent;
check('subject page: the header still counts all 130 students', /of 130 students have scores/.test(headText));
click(moreBtns()[0]);
await until(() => gtRows() === 100, 'grades 100');
click(moreBtns()[0]);
await until(() => gtRows() === 130, 'grades 130');
check('subject page: Show More reaches all 130', gtRows() === 130 && moreBtns().length === 0);
check('subject page: the class average footer is unchanged by paging', avgCell() === footBefore);

// --- E: attendance roster stays whole (the register is marked for the whole class) ---
await tab('home');
await tab('attendance');
await until(() => rows().length > 0, 'roster');
check('attendance: the marking roster lists every one of the 130 students, with no cap', rows().length === 130 && moreBtns().length === 0);
click(btnByText('Mark All Present'));
await until(() => /Not saved yet/.test(document.querySelector('.sk-attendance-saved').textContent), 'drafts staged');
check('attendance: Mark All Present stages the 32 saved-absent students over the full class', /32 changes/.test(document.querySelector('.sk-attendance-saved').textContent));

// --- F: Add Scores roster ---------------------------------------------------
await tab('home');
await tab('scores');
await until(() => btnByText('Add Scores'), 'scores view');
click(btnByText('Add Scores'));
await until(() => $$('input[aria-label^="Score for"]').length > 0, 'score roster');
const inputs = () => $$('input[aria-label^="Score for"]');
{
  // Choose English (no scores yet) so every field starts blank.
  const dd = document.querySelector('.sk-dropdown[aria-label="Subject"]');
  click(dd.querySelector('.sk-dropdown-button'));
  const opt = $$('.sk-option', dd).find(o => o.textContent.trim().startsWith('English'));
  click(opt);
}
await until(() => inputs().length > 0 && inputs()[0].value === '', 'roster after subject');
check('scores: roster shows exactly 50 fields', inputs().length === 50);
check('scores: Showing 50 of 130', countLine().includes('Showing 50 of 130'));
type(inputs()[0], '15');
click(moreBtns()[0]);
await until(() => inputs().length === 100, 'scores 100');
check('scores: a typed draft survives Show More', inputs().some(i => i.value === '15'));
click(moreBtns()[0]);
await until(() => inputs().length === 130, 'scores 130');
const last = inputs()[129];
type(last, '17');
click(btnByText('Save Scores'));
let saved = [];
await until(() => { db.Score.list().then(l => { saved = l.filter(s => s.subject === english).sort((a, b) => a.score - b.score); }); return saved.length === 2; }, 'scores saved');
check('scores: Save commits a student beyond the first 50 as well as the first', saved.length === 2 && saved[0].score === 15 && saved[1].score === 17);

console.log(`${assertions - failures}/${assertions} assertions passed`);
process.exit(failures ? 1 : 0);
