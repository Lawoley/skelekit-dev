/**
 * apps/classregister/tests/section-switch.js
 *
 * Summary holds two sections, so it carries one section switch at the top
 * (kit/pagehead.js createSectionSwitch):
 *   - the switch sits beneath the page head and the class-summary heading, above
 *     both sections, showing Class summary and Attendance summary at once;
 *   - one tap switches; the other pane is truly hidden; the page returns to its top;
 *   - the date control sits inside the Attendance summary section, labelled
 *     "Attendance for", and changing it changes the day shown;
 *   - each section keeps its shown count across switches, and the class table keeps
 *     its order and its 50-at-a-time cap;
 *   - the default view is Class summary, unchanged;
 *   - with no students the Class summary states so plainly and Attendance summary
 *     stays one tap away;
 *   - the switch does not print, and the class-summary heading does not print while
 *     Attendance summary shows.
 *
 * Run in Node (from the repo root):
 *   node apps/classregister/tests/section-switch.js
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

// A second saved day with only three marks, so the date control visibly changes the day shown.
const dayBefore = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
for (let i = 0; i < 3; i++) await db.Attendance.add({ pupil: ids[i], date: dayBefore, status: 'present' });

let scrolls = 0;
window.scrollTo = () => { scrolls++; };
await tab('summary');
await until(() => document.querySelector('.sk-section-switch') && document.querySelector('.sk-summary-class-pane table tbody tr'), 'summary view');
const sw = () => document.querySelector('.sk-section-switch');
const opts = () => $$('.sk-section-switch__option');
const swOpt = (label) => opts().find(o => o.textContent.trim() === label);
const classPane = () => document.querySelector('.sk-summary-class-pane');
const attPane = () => document.querySelector('.sk-summary-attendance-pane');
const current = () => opts().filter(o => o.getAttribute('aria-current') === 'true').map(o => o.textContent.trim());
const classRows = () => classPane().querySelectorAll('tbody tr').length;
const attReport = () => attPane().querySelector('.report');
const attRows = () => attReport().querySelectorAll('tbody tr').length;
const kids = [...sw().parentElement.children];
const heading = kids.find(k => k.tagName === 'H2' && /Class summary — best average first/.test(k.textContent));

check('switch: one switch on the page', $$('.sk-section-switch').length === 1);
check('switch: offers exactly Class summary and Attendance summary, in that order', opts().map(o => o.textContent.trim()).join('|') === 'Class summary|Attendance summary');
check('switch: sits above both sections', kids.indexOf(sw()) < kids.indexOf(classPane()) && kids.indexOf(sw()) < kids.indexOf(attPane()));
check('switch: the class-summary heading stays above the switch', !!heading && kids.indexOf(heading) < kids.indexOf(sw()));
check('switch: the page header is still Summary', $$('h1, .sk-view-title').some(h => h.textContent.trim() === 'Summary'));
check('switch: a labelled group of two buttons', opts().every(o => o.tagName === 'BUTTON') && sw().getAttribute('role') === 'group' && !!sw().getAttribute('aria-label'));
check('switch: does not print (sk-no-print)', sw().classList.contains('sk-no-print'));
check('default: Class summary is current, its pane shows, the other is hidden', current().join() === 'Class summary' && classPane().hidden === false && attPane().hidden === true);
check('default: the hidden pane is hidden by attribute and by rule', attPane().hasAttribute('hidden') && /\.sk-section-pane\[hidden\]\s*\{\s*display:\s*none/.test(readFileSync(path.join(appDir, '../../kit/shell.css'), 'utf8')));
check('default: the class table shows 50 of 130, best average first', classRows() === 50 && countLine().includes('Showing 50 of 130'));
{
  const avgs = [...classPane().querySelectorAll('tbody tr')].map(r => parseFloat((r.lastElementChild.textContent.match(/[\d.]+/) || ['0'])[0]));
  check('default: the class table keeps its order (average never rises down the table)', avgs.every((v, i) => i === 0 || v <= avgs[i - 1] + 1e-9));
}
check('date: the date control is inside the Attendance summary section, at its top', !!attPane().querySelector('#summaryDate') && attPane().firstElementChild.contains(attPane().querySelector('#summaryDate')) && !classPane().querySelector('#summaryDate'));
check('date: the control is labelled Attendance for', attPane().querySelector('label[for="summaryDate"]').textContent.trim() === 'Attendance for');
check('date: no date control sits between or above the sections', $$('#summaryDate').length === 1 && !kids.some(k => k !== attPane() && k.contains(document.querySelector('#summaryDate'))));

// One tap on the other half.
const s0 = scrolls;
click(swOpt('Attendance summary'));
check('tap: Attendance summary becomes current', current().join() === 'Attendance summary');
check('tap: the attendance pane shows and the class pane is hidden', attPane().hidden === false && classPane().hidden === true);
check('tap: the page returns to its top', scrolls === s0 + 1);
check('tap: the class-summary heading does not print while Attendance summary shows', heading.classList.contains('sk-no-print'));
check('tap: the attendance list shows 50 of 130 for today', attRows() === 50 && countLine().includes('Showing 50 of 130'));
click(swOpt('Attendance summary'));
check('tap: tapping the current half is a no-op (no scroll)', scrolls === s0 + 1);

// The date control changes the day shown.
const dateInput = document.querySelector('#summaryDate');
const todayText = attReport().textContent;
dateInput.value = dayBefore;
dateInput.dispatchEvent(new window.Event('change', { bubbles: true }));
await until(() => attReport() && attReport().textContent !== todayText, 'attendance repaints for the other day');
check('date: changing the date repaints the attendance list for that day', attReport().textContent !== todayText);
check('date: the date control stays inside its section after repainting', attPane().contains(document.querySelector('#summaryDate')));
dateInput.value = today;
dateInput.dispatchEvent(new window.Event('change', { bubbles: true }));
await until(() => attReport().textContent === todayText && attRows() === 50, 'back to today, 50 shown');
check('date: choosing the date again returns the list to 50', attRows() === 50);

// Shown counts survive switches, per section.
click($$('.sk-list-more', attPane())[0]);
await until(() => attRows() === 100, 'attendance 100');
click(swOpt('Class summary'));
check('state: the class table is as it was (50 shown) and heading prints again', classRows() === 50 && classPane().hidden === false && !heading.classList.contains('sk-no-print'));
click($$('.sk-list-more', classPane())[0]);
await until(() => classRows() === 100, 'class 100');
click(swOpt('Attendance summary'));
check('state: the attendance list kept its 100 shown', attRows() === 100);
click(swOpt('Class summary'));
check('state: the class table kept its 100 shown', classRows() === 100);
check('state: the class figures stay whole while paged (130 counted)', countLine().filter(t => /of 130/.test(t)).length >= 1);
window.dispatchEvent(new window.Event('beforeprint'));
check('print: the class table repaints all 130 rows for print', classRows() === 130 && attRows() === 130);
window.dispatchEvent(new window.Event('afterprint'));
check('print: afterwards each list returns to the count it showed before (100)', classRows() === 100 && attRows() === 100);

// --- empty: no students -----------------------------------------------------
for (const p of await db.Pupil.list()) {
  for (const a of await db.Attendance.list({ pupil: p.id })) await db.Attendance.remove(a.id);
  for (const sc of await db.Score.list({ pupil: p.id })) await db.Score.remove(sc.id);
  await db.Pupil.remove(p.id);
}
await tab('home');
await tab('summary');
await until(() => document.querySelector('.sk-section-switch') && /No students yet/.test(document.body.textContent), 'summary view, no students');
check('empty: the switch still lists both sections', opts().map(o => o.textContent.trim()).join('|') === 'Class summary|Attendance summary');
check('empty: Class summary states so plainly', current().join() === 'Class summary' && /No students yet/.test(classPane().textContent) && !classPane().hidden);
click(swOpt('Attendance summary'));
check('empty: Attendance summary is one tap away, with its date control', attPane().hidden === false && !!attPane().querySelector('#summaryDate'));

console.log(`${assertions - failures}/${assertions} assertions passed`);
process.exit(failures ? 1 : 0);
