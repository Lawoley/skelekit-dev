/**
 * apps/classregister/tests/home-design.js
 *
 * Phase 34 — Home and navigation design repair (ClassRegister side):
 *   - There is NO tab bar. Home is the hub; Pupils, Subjects,
 *     Attendance, Scores and Reports (Summary) are spokes reached
 *     from its pivot rows, each returning via '← Home'. Subjects —
 *     a tab until now — is a Home pivot and its view is unchanged.
 *   - The stats live in ONE panel; pivots are navigation rows with
 *     marker, label and chevron.
 *   - Phase 35: the header is the hero — the greeting carries the
 *     identity (hidden when unset, with the setup prompt offered), and
 *     today's attendance state lives in the hero as the headline; the
 *     panel holds the remaining stats.
 *   - The header disc owns the top right: neutral mark unset, the
 *     teacher's initials when set, opening a Profile view that leads
 *     with a proper profile header.
 *
 * Run in Node:
 *   node apps/classregister/tests/home-design.js
 * (needs jsdom and fake-indexeddb:  npm i -D jsdom fake-indexeddb)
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
globalThis.confirm = () => true;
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
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) { elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); }
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
const view = document.getElementById('view');

const { db } = await import('../generated/db.js');
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await db.Pupil.add({ firstName: 'Bala', lastName: 'Musa', gender: 'male' });
await db.Subject.add({ name: 'Mathematics' });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- No tab bar ------------------------------------------------------------------
report('there is no tab bar in the document', !document.querySelector('.tabbar'));
report('and no tab buttons', document.querySelectorAll('.tabbar__btn').length === 0);

// --- Header disc, unset --------------------------------------------------------------
const disc = () => document.querySelector('.app-header__disc');
report('the header carries a profile disc at the top right', !!disc());
report('with no profile set it shows the neutral mark',
  disc().classList.contains('app-header__disc--empty') && !!disc().querySelector('svg'));
report('and its accessible label is "Profile"', disc().getAttribute('aria-label') === 'Profile');

// --- Heading + setup prompt --------------------------------------------------------------
report('Home carries no identity heading — the identity lives in the hero, hidden when unset',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none');
const setupRow = view.querySelector('.sk-home-setup');
report('the setup prompt row offers the school profile',
  !!setupRow && setupRow.querySelector('.sk-home-pivot__label').textContent === 'Set up your school profile');
report('the app name is never printed twice on Home', !view.textContent.includes('ClassRegister'));

// --- One panel, three stats ------------------------------------------------------------------
const panels = view.querySelectorAll('.sk-home-panel');
report('the stats live in exactly ONE panel', panels.length === 1);
report('the panel holds the two remaining stats (attendance lives in the hero)', $$('.sk-home-stat', panels[0]).length === 2);
report('the hero headline carries today’s attendance state',
  document.querySelector('.app-hero__headline-label').textContent === "Today's Attendance"
  && document.querySelector('.app-hero__headline-value').textContent === 'Not marked yet');

// --- Pivot rows ----------------------------------------------------------------------------------
const pivots = $$('.sk-home-pivot', view).filter(p => !p.classList.contains('sk-home-setup'));
report('every pivot row carries a marker, a label and a chevron',
  pivots.every(p => p.querySelector('.sk-home-pivot__mark')
    && p.querySelector('.sk-home-pivot__label')
    && p.querySelector('.sk-home-pivot__chev').textContent === '›'));
report('the pivots are the work sections, in order (Subjects among them, Profile not)',
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent))
    === JSON.stringify(['Students', 'Subjects', 'Attendance', 'Scores', 'Reports']),
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent)));
report('there is NO Profile pivot', !pivots.some(p => p.dataset.viewTarget === 'profile'));

// --- Every spoke reachable, every spoke returns ------------------------------------------------------
for (const [label, view_, marker] of [
  ['Students', 'pupils', 'Adaeze Obi'],
  ['Subjects', 'subjects', 'Mathematics'],
  ['Attendance', 'attendance', 'Mark All Present'],
  ['Scores', 'scores', ''],
  ['Reports', 'summary', 'Summary'],
]) {
  click(pivots.find(p => p.dataset.viewTarget === view_));
  await until(() => btnByText('← Home') && (marker === '' || view.textContent.includes(marker)),
    label + ' view');
  report(`${label} is reachable from its Home pivot and exposes a '← Home' return`, true);
  click(btnByText('← Home'));
  await until(() => view.querySelector('.sk-home'), 'home again');
}
report('every section returns to Home', true);

// --- Profile: set it, from a deep view ------------------------------------------------------------
click(pivots.find(p => p.dataset.viewTarget === 'pupils'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')), 'pupil row');
click(disc());
await until(() => { const m = document.querySelector('.sk-disc-menu'); return m && !m.hidden; }, 'disc menu from the pupils list');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile view from the pupils list');
report('the header disc’s menu on a deep view opens the Profile view', true);
report('with nothing set, the Profile view opens on the form with an empty picture control and no name lines',
  !!view.querySelector('.sk-profile-head .sk-picture-edit') && !view.querySelector('.sk-profile-head img')
  && !view.querySelector('.sk-profile-person, .sk-profile-display, .sk-profile-subline'));
const form = view.querySelector('.sk-profile-form');
type(form.querySelector('[data-field="teacherName"] input'), 'Mrs Bello');
type(form.querySelector('[data-field="schoolName"] input'), 'Sunrise Academy');
click([...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile'));
await until(() => disc().getAttribute('aria-label') === 'Mrs Bello', 'disc updated');
report('the disc now carries the teacher’s initials', disc().textContent.trim() === 'MB');
report('and its accessible label is the teacher’s name', disc().getAttribute('aria-label') === 'Mrs Bello');
await until(() => view.querySelector('.sk-profile-head'), 'profile header after save');
const head = view.querySelector('.sk-profile-head');
report('the Profile view leads with a proper profile header: big disc, teacher name, school name',
  head.querySelector('.sk-profile-disc').textContent.trim() === 'MB'
  && head.querySelector('.sk-profile-person').textContent === 'Mrs Bello'
  && head.querySelector('.sk-profile-display').textContent === 'Sunrise Academy');
report('with Edit (the form) below it', !!view.querySelector('.sk-profile-form'));

click(btnByText('← Home'));
await until(() => view.querySelector('.sk-home'), 'home with profile');
report('the hero greeting now carries the school name',
  document.querySelector('.app-header__profile').textContent === 'Sunrise Academy');
report('and the setup prompt is gone', !view.querySelector('.sk-home-setup'));

// --- Hero band and the native sticky slim bar (Part 1) --------------------------
// Part 1 replaced the Stage K scripted collapse (kit/hero.js, a transform
// written from a scroll handler) with a native pattern: the hero scrolls away
// in normal flow and a slim bar placed right after it is position: sticky;
// top: 0. The assertions below pin the new mechanism: the bar's structure and
// content, that scrolling writes nothing to the header, and that the
// stylesheet carries the sticky rule and no scroll-linked transform.
{
  const fs = await import('node:fs');
  const hdr = document.querySelector('.app-header');
  const bar = document.querySelector('.app-slimbar');
  report('the slim bar is built once, directly after the hero in document flow', !!bar && hdr.nextElementSibling === bar && document.querySelectorAll('.app-slimbar').length === 1);
  report('the slim bar carries identity line, headline figure, online dot and its own profile disc',
    !!bar.querySelector('.app-slimbar__name') && !!bar.querySelector('.app-slimbar__figures') && !!bar.querySelector('.app-slimbar__dot') && !!bar.querySelector('.app-header__disc'));
  report('the slim bar is a visual duplicate: hidden from assistive technology, its disc out of the tab order',
    bar.getAttribute('aria-hidden') === 'true' && bar.querySelector('.app-header__disc').tabIndex === -1);
  report('the slim bar names the same identity as the hero', bar.querySelector('.app-slimbar__name').textContent === document.querySelector('.app-header__profile').textContent && bar.querySelector('.app-slimbar__name').textContent !== '');
  const heroFig = document.querySelector('.app-hero__headline-value');
  const barFig = bar.querySelector('.app-slimbar__figure');
  const barVal = barFig.querySelector('.app-slimbar__value').textContent;
  // Part 16: each figure is one block, figure over its name; a glance wording is a shortened form of the hero value (Part 17).
  // Part 20: the bar carries two blocks, Attendance first and Students second (the student count, never shortened).
  const barFigs = [...bar.querySelectorAll('.app-slimbar__figure')];
  report('the slim bar carries the attendance figure first, with its name beneath it',
    !heroFig || ((barVal === heroFig.textContent || (heroFig.textContent.startsWith(barVal) && barVal !== ''))
      && barFig.querySelector('.app-slimbar__label').textContent === document.querySelector('.app-hero__headline-label').textContent
      && barFigs[0] === barFig));
  const stuFig = barFigs[1];
  report('the slim bar carries Students second: the exact student count over its name, and exactly two blocks',
    barFigs.length === 2 && !!stuFig && stuFig.querySelector('.app-slimbar__label').textContent === 'Students'
      && /^\d+$/.test(stuFig.querySelector('.app-slimbar__value').textContent));
  report('the slim bar holds no second figure, label or sub-line', !bar.querySelector('.app-hero__second, .app-hero__headline-label, .app-hero__headline-sub'));
  // Nothing the header does depends on scrolling: scroll events write no style.
  const snap = () => (hdr.getAttribute('style') || '') + '|' + (bar.getAttribute('style') || '') + '|' + hdr.className + '|' + bar.className
    + '|' + [...hdr.querySelectorAll('*')].map((n) => n.getAttribute('style') || '').join(',') + '|' + [...bar.querySelectorAll('*')].map((n) => n.getAttribute('style') || '').join(',');
  const before = snap();
  for (const y of [0, 40, 120, 260, 600, 120, 0]) {
    Object.defineProperty(dom.window, 'scrollY', { configurable: true, value: y });
    dom.window.dispatchEvent(new dom.window.Event('scroll'));
    await new Promise((r) => setTimeout(r, 30));
  }
  report('a stepped scroll leaves every inline style and class on the hero and slim bar unchanged', snap() === before);
  const css = fs.readFileSync(new URL('../../../kit/shell.css', import.meta.url), 'utf8');
  report('the slim bar is sticky at the top of the viewport and the hero is not sticky',
    /\.app-slimbar \{[^}]*position: sticky;[^}]*top: 0;/.test(css) && /\.app-header \{[^}]*position: relative;/.test(css) && !/\.app-header \{[^}]*position: sticky/.test(css));
  report('the stylesheet carries the wide-screen band and the slim-bar rules',
    /@media \(min-width: 601px\)[\s\S]*\.app-header \{[\s\S]*grid-template-columns/.test(css) && /\.app-slimbar__figure \{/.test(css));
  report('the stylesheet has no scroll-linked header transform, will-change or collapse state',
    !/is-collapsing|is-collapsed|is-slim|--hero-p|--hero-range/.test(css));
  report('the stylesheet turns header transitions and animations off under reduced motion',
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.app-header, \.app-header \*, \.app-slimbar, \.app-slimbar \* \{ transition: none !important; animation: none !important; \}/.test(css));
  const kitDir = new URL('../../../kit/', import.meta.url);
  const kitFiles = fs.readdirSync(kitDir).filter((f) => f.endsWith('.js'));
  const scrollListeners = kitFiles.filter((f) => /addEventListener\(\s*['"]scroll['"]|onscroll|IntersectionObserver/.test(fs.readFileSync(new URL(f, kitDir), 'utf8')));
  report('no kit module listens to scroll, and kit/hero.js is gone', scrollListeners.length === 0 && !kitFiles.includes('hero.js'), scrollListeners.join(','));
  const slimSrc = fs.readFileSync(new URL('slimbar.js', kitDir), 'utf8');
  report('kit/slimbar.js writes no height, margin or transform', !/style\.(height|marginBottom|marginTop|transform)\s*=/.test(slimSrc));
  // The collapse needs the hero to clear the bar: the bar engages only where the page can scroll as far as the hero is tall.
  // jsdom has no layout, so the page and hero sizes are stubbed; the decision itself is the kit's.
  {
    const { updateSlimEngagement } = await import('../../../kit/slimbar.js');
    const doc = document.documentElement;
    const setSizes = (heroH, scrollH, clientH) => {
      Object.defineProperty(hdr, 'offsetHeight', { configurable: true, value: heroH });
      Object.defineProperty(doc, 'scrollHeight', { configurable: true, value: scrollH });
      Object.defineProperty(doc, 'clientHeight', { configurable: true, value: clientH });
    };
    const off = () => bar.classList.contains('app-slimbar--off');
    setSizes(334, 1084, 844); updateSlimEngagement(); // range 240 < hero 334: a short page
    report('a page too short for the hero to clear the bar leaves the bar out (it would rest half-way under the hero)', off());
    setSizes(178, 844, 844); updateSlimEngagement(); // range 0: the page fits the screen
    report('a page that fits the screen leaves the bar out', off());
    setSizes(334, 1178, 844); updateSlimEngagement(); // range 334 = hero 334: the travel completes
    report('a page that scrolls at least as far as the hero is tall engages the bar', !off());
    setSizes(334, 1000, 844); updateSlimEngagement();
    report('the bar leaves again when the page shrinks below the hero travel', off());
    setSizes(0, 0, 0); updateSlimEngagement();
    report('with no layout engine the decision is left as it was', off());
    report('the stylesheet takes the left-out bar out of the page without taking up room', /\.app-slimbar\.app-slimbar--off \{ display: none; \}/.test(css));
    report('the engagement check is driven by size changes, not by scrolling', /ResizeObserver/.test(slimSrc) && !/addEventListener\(\s*['"]scroll['"]/.test(slimSrc));
    setSizes(334, 1084, 844); updateSlimEngagement(); setSizes(0, 0, 0); // leave neutral stubs
  }
  // Part 17: the bar's content row is a flex row in which the name takes the remaining width and the figure keeps its natural width (capped), so a long status never squeezes the name to a stub.
  // Part 19: the bar's sections are direct flex items (the figures wrapper is display: contents) separated by the one --slim-gap; the name sizes to its text and shrinks, the figure blocks keep their whole width.
  // The slim bar is one row at every width, scale the only change: name at the left, bordered figure blocks side by side, dot and picture at the right end.
  report('the slim bar is one flex row at every width, joined by the one gap: name takes the remaining space, figure blocks keep their whole width',
    /\.app-slimbar \{[^}]*display: flex;/.test(css) && /\.app-slimbar \{[^}]*gap: var\(--slim-gap\);/.test(css) && /\.app-slimbar \{[^}]*--slim-gap: 8px;/.test(css) && !/\.app-slimbar \{[^}]*(display: grid|justify-content: flex-end)/.test(css)
    && /\.app-slimbar__name \{[^}]*flex: 1 1 auto;[^}]*text-align: left;/.test(css) && /\.app-slimbar__figures \{ display: contents/.test(css)
    && /\.app-slimbar__figure \{[^}]*flex: 0 0 auto;/.test(css) && !/\.app-slimbar__figure \{[^}]*max-width/.test(css));
  report('the bar has no second row, no centred name and no badge at any width',
    !/slim-side|app-slimbar__badge/.test(css) && !/\.app-slimbar(__[a-z]+)? \{[^}]*grid-template-/.test(css) && !/\.app-slimbar__name \{[^}]*text-align: center/.test(css));
  report('each figure block is a bordered cell with its title centred under its figure',
    /\.app-slimbar__figure \{[^}]*align-items: center;[^}]*border: 1px solid[^}]*text-align: center;/.test(css) && /\.app-slimbar__label \{[^}]*text-align: center;/.test(css));
  report('the bar height is one token, --slim-h (56px at every width), and the pull-up margin follows it; no scroll snapping, no snap target, no forced view height',
    /:root \{ --slim-h: 56px; \}/.test(css) && !/--slim-h: 100px/.test(css) && /\.app-slimbar \{[^}]*height: var\(--slim-h\);[^}]*margin-top: calc\(-1 \* var\(--slim-h\)\);/.test(css)
    && !/scroll-snap-(type|align)\s*:/.test(css) && !/app-slimbar-snap/.test(css) && !/\.view \{[^}]*min-height: calc/.test(css)
    && !/margin-top: -56px|scroll-margin-top|100dvh \+ 56px/.test(css));
  const kitSrc = (f) => fs.readFileSync(new URL(f, new URL('../../../kit/', import.meta.url)), 'utf8');
  report('the status dot sits directly in the bar, the picture is mounted into the bar and its menu opens from the right',
    !/badge/.test(kitSrc('slimbar.js')) && /mountDisc\(slimParts\.bar, slimParts\.bar, true/.test(kitSrc('profile.js')) && /\.app-slimbar \.sk-disc-menu \{ right: 16px; \}/.test(css));
  report('setHeroHeadline accepts a glance wording for the slim bar only, and the hero keeps the exact value',
    /glance/.test(fs.readFileSync(new URL('home.js', kitDir), 'utf8')));
  // KPI units: each figure is one defined block (label, figure, own sub-line), units divided, no empty cell.
  const units = [...document.querySelectorAll('.app-hero__headline .app-hero__unit')];
  report('every hero figure is one unit holding its label and figure', units.length >= 1 && units.every(u => u.querySelector('[class$="-label"]') && u.querySelector('[class$="-value"]')));
  report('a hero sub-line sits inside the unit of its own figure', [...document.querySelectorAll('.app-hero__headline-sub')].every(s => s.closest('.app-hero__unit') && s.closest('.app-hero__unit').querySelector('.app-hero__headline-value')));
  report('the slim bar gives the name its share on a narrow phone: tighter side padding at 400px and under (only the sides, so the rows keep their height), the one gap unchanged at every width, figures untouched at 400px',
    /@media \(max-width: 400px\) \{[^}]*\.app-slimbar \{ padding-left: 12px; padding-right: 12px; \}/.test(css) && !/@media \(max-width: (400|340)px\) \{[^}]*\.app-slimbar \{[^}]*(?<!-)(?<!column-)(?<!row-)gap:/.test(css) && !/@media \(max-width: 400px\) \{[^@]*\.app-slimbar__figure \{[^}]*font-size/.test(css) && !/@media \(max-width: (400|340)px\) \{[^}]*\.app-slimbar \{[^}]*padding: 0/.test(css));
  report('the slim bar name steps its type down (never below 0.8) and breaks a too-long word rather than clipping it',
    /NAME_STEPS = \[1, 0\.95, 0\.9, 0\.85, 0\.8\]/.test(slimSrc) && /overflowWrap = 'anywhere'/.test(slimSrc) && !/addEventListener\(\s*['"]scroll/.test(slimSrc));
  report('the stylesheet gives hero units tight spacing and a divider between them',
    /\.app-hero__unit \{[^}]*gap:2px/.test(css) && /\.app-hero__second \{[^}]*border-top:1px/.test(css)
    && /\.app-header \.app-hero__second \{[^}]*border-left: 1px/.test(css));
  const kpiPanel = document.querySelector('.sk-home-panel');
  const kpiTiles = kpiPanel ? [...kpiPanel.querySelectorAll('.sk-home-stat')] : [];
  report('each summary figure is a tile with label, figure and its own sub-line together', kpiTiles.length > 0 && kpiTiles.every(t => t.querySelector('.sk-home-stat__label') && t.querySelector('.sk-home-stat__value')));
  report('three tiles share one row of equal tracks, any other odd count makes the first tile span the row (no empty cell); an even count does neither',
    (kpiTiles.length % 2 === 1 && kpiTiles.length !== 3) === kpiPanel.classList.contains('sk-home-panel--lead')
    && (kpiTiles.length === 3) === kpiPanel.classList.contains('sk-home-panel--trio')
    && /\.sk-home-panel--trio \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/.test(css)
    && /\.sk-home-panel--lead > \.sk-home-stat:first-child \{ grid-column: 1 \/ -1; \}/.test(css) && !/\.sk-home-panel:has\(/.test(css));
}

console.log(`\nhome-design (classregister): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
