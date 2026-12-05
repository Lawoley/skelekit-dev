/**
 * apps/classregister/tests/choosers.js
 *
 * Part 26 — every chooser in ClassRegister is one control showing the current
 * choice, with its options hidden until it is tapped.
 *   - Add Scores: Subject and Assessment are one dropdown each; choosing
 *     repaints the roster for the chosen pair, and drafts staged under one
 *     pair survive a switch away and back. The empty state (no students or
 *     subjects) shows the plain "Add ... first" line and no controls.
 *   - Class Report and Whole Session Report: Subject and Order are one dropdown
 *     each; choosing re-renders the report.
 *   - Whole Session Report: the Session dropdown appears only when more than
 *     one session exists; choosing re-renders the report for that session.
 *   - Individual annual reports: one searchable picker, Last Name order, no
 *     Recent list, no create row; choosing opens the student's annual report.
 *
 * Run: node apps/classregister/tests/choosers.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
for (const k of ['Option', 'Node', 'HTMLElement', 'localStorage', 'history', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent']) globalThis[k] = dom.window[k];
globalThis.confirm = () => true; globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert; dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 10000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(40); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);
function type(elm, value) {
  elm.value = String(value);
  elm.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  elm.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) {
    const b = btn('← Home') || btn('← Back');
    if (!b) break;
    b.click(); await sleep(150);
  }
  await until(() => view().querySelector('.sk-home'), 'home');
}
async function openScores() {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Add Scores') || btn('Close') || btn('Class Report'), 'scores view');
}
async function openSessionReport() {
  await openScores();
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · ')).click();
  await until(() => btn('Whole Session Report'), 'session report door');
  btn('Whole Session Report').click();
  await until(() => view().textContent.includes('Individual annual reports'), 'session report view');
}

// One dropdown control, found by its accessible name.
const dd = (label, root = view()) => root.querySelector(`.sk-dropdown[aria-label="${label}"]`);
const ddBtn = (d) => d.querySelector('.sk-dropdown-button');
const ddPanel = (d) => d.querySelector('.sk-dropdown-panel');
const ddOpen = (d) => ddPanel(d).style.display !== 'none';
async function ddChoose(label, text, root = view()) {
  const d = dd(label, root);
  ddBtn(d).click();
  const opt = [...d.querySelectorAll('.sk-option')].find(o => o.textContent.trim() === text);
  if (!opt) throw new Error('no option ' + text + ' in ' + label);
  opt.click();
}
const optionTexts = (d) => [...d.querySelectorAll('.sk-option')].map(o => o.textContent.trim());
const tableText = () => [...view().querySelectorAll('table')].map(t => t.textContent.replace(/\s+/g, ' ')).join(' | ');
const firstBodyName = () => (view().querySelector('table tbody tr')?.textContent || '').replace(/\s+/g, ' ');

function oneControl(label, current, root = view()) {
  const d = dd(label, root);
  report(`${label}: one dropdown control`, root.querySelectorAll(`.sk-dropdown[aria-label="${label}"]`).length === 1);
  report(`${label}: shows the current choice (${current})`, !!d && ddBtn(d).textContent.trim() === current, d ? ddBtn(d).textContent : 'missing');
  report(`${label}: options hidden until tapped`, !!d && !ddOpen(d) && ddBtn(d).getAttribute('aria-expanded') === 'false');
  report(`${label}: no always-open option rows outside the control`,
    ![...root.querySelectorAll('.sk-option-list')].some(l => !l.closest('.sk-dropdown-panel') && l.querySelector('.sk-option--select')));
}

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'First',
}));
localStorage.setItem('skelekit-classregister-profile-seen', '1');
const { db } = await import('../generated/db.js');
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

// ---------------------------------------------------------------------------
// Empty states: no students, no subjects
// ---------------------------------------------------------------------------
await openScores();
btn('Add Scores').click();
await until(() => view().querySelector('.sk-form'), 'empty entry sheet');
report('empty state: Add Scores says to add a student and a subject first',
  view().textContent.includes('Add a student and a subject first'));
report('empty state: no Subject or Assessment control is drawn', !dd('Subject') && !dd('Assessment'));

await openSessionReport();
{
  const p = view().querySelector('.sk-ref-picker[aria-label="Individual annual reports"]');
  report('empty state: the annual-reports picker is one control', !!p && view().querySelectorAll('.sk-ref-picker').length === 1);
  p.querySelector('.sk-ref-picker-button').click();
  await until(() => p.querySelector('.sk-ref-picker-none'), 'empty note');
  report('empty state: the picker says "No students yet."', p.querySelector('.sk-ref-picker-none').textContent.trim() === 'No students yet.');
  report('empty state: the Session control is absent with one session', !dd('Session') && !dd('Subject') && !dd('Order'));
}

// ---------------------------------------------------------------------------
// Seed: three students, two subjects, scores in the working term, one past session
// ---------------------------------------------------------------------------
const ada = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
const bola = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
const chidi = await db.Pupil.add({ firstName: 'Chidi', lastName: 'Eze', gender: 'male' });
const maths = await db.Subject.add({ name: 'Maths' });
const english = await db.Subject.add({ name: 'English' });
const stamp = { session: '2026/2027', term: 'First' };
const put = (pupil, subject, name, id, score, max) => db.Score.add({ pupil, subject, assessment: name, score, maxScore: max, typeId: id, ...stamp });
await put(chidi, maths, 'CA 1', 'ca1', 20, 20);
await put(bola, maths, 'CA 1', 'ca1', 10, 20);
await put(ada, maths, 'CA 1', 'ca1', 15, 20);
await put(chidi, english, 'CA 1', 'ca1', 18, 20);
await put(bola, english, 'CA 1', 'ca1', 8, 20);
await put(ada, english, 'CA 1', 'ca1', 12, 20);
await db.Score.add({ pupil: ada, subject: maths, assessment: 'CA 1', score: 10, maxScore: 20, typeId: 'ca1', session: '2025/2026', term: 'First' });

// ---------------------------------------------------------------------------
// Add Scores: Subject and Assessment
// ---------------------------------------------------------------------------
await openScores();
if (btn('Add Scores')) btn('Add Scores').click();
await until(() => view().querySelector('.sk-form') && dd('Subject', view().querySelector('.sk-form')), 'entry sheet with controls');
{
  const sheet = view().querySelector('.sk-form');
  oneControl('Subject', 'English', sheet);
  oneControl('Assessment', 'CA 1', sheet);
  report('Subject lists every subject, behind the control', JSON.stringify(optionTexts(dd('Subject', sheet))) === JSON.stringify(['English', 'Maths']));
  report('Assessment reads the Settings types (single source of truth)',
    JSON.stringify(optionTexts(dd('Assessment', sheet))) === JSON.stringify(['CA 1', 'CA 2', 'Test', 'Assignment', 'Exam']));
  ddBtn(dd('Subject', sheet)).click();
  report('tapping Subject opens its options', ddOpen(dd('Subject', sheet)));
  document.body.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  report('an outside tap closes it', !ddOpen(dd('Subject', sheet)));

  const rosterNames = () => [...sheet.querySelectorAll('.sk-list-row')].map(r => r.querySelector('div')?.textContent.trim());
  const scoreInput = (name) => sheet.querySelector(`input[aria-label="Score for ${name}"]`);
  await until(() => scoreInput('Bola Ahmed'), 'English roster');
  report('the roster lists the whole class by Last Name',
    JSON.stringify(rosterNames()) === JSON.stringify(['Bola Ahmed', 'Chidi Eze', 'Adaeze Obi']), rosterNames().join(','));
  report('English / CA 1 shows the saved English scores', scoreInput('Bola Ahmed').value === '8' && scoreInput('Chidi Eze').value === '18');

  await ddChoose('Subject', 'Maths', sheet);
  await until(() => scoreInput('Bola Ahmed')?.value === '10', 'Maths roster repaints');
  report('choosing Maths repaints the roster for Maths / CA 1', scoreInput('Chidi Eze').value === '20' && scoreInput('Adaeze Obi').value === '15');
  report('choosing closes the options and the control shows the new subject',
    !ddOpen(dd('Subject', sheet)) && ddBtn(dd('Subject', sheet)).textContent.trim() === 'Maths');
  report('the panel keeps one control per chooser after the repaint', sheet.querySelectorAll('.sk-dropdown').length === 2);

  // Drafts survive a switch of pair and back.
  type(scoreInput('Bola Ahmed'), '14');
  await until(() => sheet.textContent.includes('Not saved yet'), 'draft staged');
  report('a typed score stages as a draft (Not saved yet)', true);
  await ddChoose('Assessment', 'CA 2', sheet);
  await until(() => scoreInput('Bola Ahmed')?.value === '', 'CA 2 repaints blank');
  report('choosing CA 2 repaints a blank roster (nothing saved there), and the control shows CA 2',
    ddBtn(dd('Assessment', sheet)).textContent.trim() === 'CA 2' && !sheet.textContent.includes('Not saved yet'));
  await ddChoose('Assessment', 'CA 1', sheet);
  await until(() => scoreInput('Bola Ahmed')?.value === '14', 'draft restored');
  report('back on Maths / CA 1 the staged draft is still there', scoreInput('Bola Ahmed').value === '14' && sheet.textContent.includes('Not saved yet'));
  const draftKeys = [...Array(localStorage.length).keys()].map(i => localStorage.key(i)).filter(k => k.startsWith('skelekit-classregister-scoredraft-'));
  report('the draft is keyed by subject and assessment',
    draftKeys.length === 1 && draftKeys[0].endsWith(`|${maths}|ca1`), draftKeys.join(','));
  report('the saved score was not touched by the draft', (await db.Score.list()).find(s => s.pupil === bola && s.subject === maths && s.session === '2026/2027').score === 10);
  // Leave nothing staged for later steps.
  btn('Clear All', sheet).click();
  await sleep(150);
}

// ---------------------------------------------------------------------------
// Class Report: Subject and Order
// ---------------------------------------------------------------------------
await openScores();
btn('Class Report').click();
await until(() => view().textContent.includes('Class average') && dd('Subject') && dd('Order'), 'class report with controls');
{
  oneControl('Subject', 'All subjects');
  oneControl('Order', 'By Position');
  report('Subject offers All subjects and every graded subject',
    JSON.stringify(optionTexts(dd('Subject'))) === JSON.stringify(['All subjects', 'English', 'Maths']));
  report('Order offers By Position and By Name', JSON.stringify(optionTexts(dd('Order'))) === JSON.stringify(['By Position', 'By Name']));
  report('by position the top student leads', firstBodyName().includes('Chidi Eze'), firstBodyName());
  const allText = tableText();
  await ddChoose('Order', 'By Name');
  await until(() => !firstBodyName().includes('Chidi Eze'), 'order re-renders');
  report('choosing By Name re-renders the report in name order, and the control shows it',
    ddBtn(dd('Order')).textContent.trim() === 'By Name' && !ddOpen(dd('Order')) && !firstBodyName().includes('Chidi Eze'), firstBodyName());
  await ddChoose('Subject', 'Maths');
  await until(() => tableText() !== allText, 'subject re-renders');
  report('choosing Maths re-renders the report for that subject, and the control shows it',
    ddBtn(dd('Subject')).textContent.trim() === 'Maths' && !ddOpen(dd('Subject')) && tableText() !== allText);
  report('the Order choice survives the subject change', ddBtn(dd('Order')).textContent.trim() === 'By Name');
}

// ---------------------------------------------------------------------------
// Whole Session Report: Session, Subject, Order, annual-reports picker
// ---------------------------------------------------------------------------
await openSessionReport();
{
  report('the Session control appears now that two sessions exist', !!dd('Session'));
  oneControl('Session', '2026/2027');
  report('Session lists both sessions', JSON.stringify(optionTexts(dd('Session'))) === JSON.stringify(['2025/2026', '2026/2027']));
  oneControl('Subject', 'All subjects');
  oneControl('Order', 'By Position');
  const title = () => view().querySelector('h2')?.textContent || '';
  report('the report names the shown session', title().includes('2026/2027'), title());
  const before = tableText();
  await ddChoose('Session', '2025/2026');
  await until(() => title().includes('2025/2026'), 'session switch re-renders');
  report('choosing a session re-renders the report for it, and the control shows it',
    ddBtn(dd('Session')).textContent.trim() === '2025/2026' && !ddOpen(dd('Session')) && tableText() !== before);
  await ddChoose('Session', '2026/2027');
  await until(() => title().includes('2026/2027'), 'back to the working session');

  await ddChoose('Order', 'By Name');
  await until(() => ddBtn(dd('Order')).textContent.trim() === 'By Name' && !firstBodyName().includes('Chidi Eze'), 'session report order re-renders');
  report('Order re-renders the session report and the control keeps the choice', true);
  await ddChoose('Subject', 'English');
  await until(() => ddBtn(dd('Subject')).textContent.trim() === 'English', 'session report subject re-renders');
  report('Subject re-renders the session report and the control keeps the choice', true);

  const p = view().querySelector('.sk-ref-picker[aria-label="Individual annual reports"]');
  const panel = p.querySelector('.sk-ref-picker-panel');
  report('annual reports: one searchable picker, hidden until tapped',
    view().querySelectorAll('.sk-ref-picker').length === 1 && panel.style.display === 'none');
  report('annual reports: no always-open "Annual Report" rows', ![...view().querySelectorAll('button')].some(b => b.textContent.includes('— Annual Report')));
  p.querySelector('.sk-ref-picker-button').click();
  await until(() => p.querySelectorAll('.sk-ref-picker-option').length === 3, 'annual picker options');
  const names = () => [...p.querySelectorAll('.sk-ref-picker-option')].map(o => o.textContent.trim());
  report('annual reports: students in Last Name order', JSON.stringify(names()) === JSON.stringify(['Bola Ahmed', 'Chidi Eze', 'Adaeze Obi']), names().join(','));
  report('annual reports: no Recent list and no create row', !p.querySelector('.sk-ref-picker-recent-label') && !p.querySelector('.sk-ref-picker-create'));
  type(p.querySelector('.sk-ref-picker-search'), 'obi');
  await until(() => names().length === 1, 'annual picker narrows');
  report('annual reports: search narrows by name', names()[0] === 'Adaeze Obi');
  type(p.querySelector('.sk-ref-picker-search'), 'zzzz');
  await until(() => p.querySelector('.sk-ref-picker-none'), 'annual no-match');
  report('annual reports: a plain no-match line', p.querySelector('.sk-ref-picker-none').textContent.trim().length > 0);
  type(p.querySelector('.sk-ref-picker-search'), 'obi');
  await until(() => names().length === 1, 'annual picker narrows again');
  p.querySelector('.sk-ref-picker-option').click();
  await until(() => view().textContent.includes('Annual Report') && !view().querySelector('.sk-ref-picker'), 'annual report opens');
  report('choosing a student opens that student\u2019s annual report', view().textContent.includes('Adaeze Obi') && view().textContent.includes('2026/2027'),
    view().textContent.replace(/\s+/g, ' ').slice(0, 120));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
