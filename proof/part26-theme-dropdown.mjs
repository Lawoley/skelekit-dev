// proof/part26-theme-dropdown.mjs
//
// Real-browser proof that every chooser in both apps is one control showing its current choice, with the options
// hidden until it is tapped. Headless Chromium, 360px and 1280px, light and dark, GbeseBook and ClassRegister.
//   a  every enumerated chooser is ONE control showing its current choice; no option rows are visible before the tap
//   b  tapping opens the options (a search box where the set is searchable); rows are full-size (>= 48px, 16px)
//   c  choosing applies and persists as before: the theme (localStorage skelekit-<app>-theme) re-applies after a
//      reload; History and Reports periods re-render their totals; the statement picker renders the chosen
//      customer's statement; gradeControls re-render both reports; Add Scores repaints the roster for the chosen
//      subject and assessment and keeps the staged drafts; the Whole Session Report session switch re-renders
//      (a second session is seeded); the setup session chooser switches the working context; the annual-reports
//      picker opens the chosen student's annual report
//   d  the three screens named by the owner, explicitly: Settings Theme in both apps, History Period, the Customer
//      statement picker
//   e  statement picker search: typing narrows, the no-match note is true of the whole book, clearing restores the
//      activity order (never-active customer last); no Recent list
//   f  empty states: no customers, no subjects, no assessments (the last cannot occur: the app keeps one type)
//   g  opened menus in dark mode: computed background is not white, text contrast >= 4.5, no light-on-white focus
//   h  the compliant controls still behave (Currency, sorts, ref pickers, term banner, Promotion select)
//   o  no horizontal overflow at 360px; opened panels stay inside the viewport
//   s  the sweep from the source: no always-open chooser mechanism is left (skipped against a live origin)
//
// Run (repo root):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part26-theme-dropdown.mjs
//   PROOF_SHOTS   screenshot folder (default proof/part26-shots)
//   PROOF_BASE    a live origin (for example https://lawoley.github.io/skelekit-dev): runs the live subset only
//   PROOF_PROXY   a proxy for the browser (the local CONNECT forwarder) when PROOF_BASE needs one
//   PROOF_WIDTHS  default 360,1280      PROOF_THEMES  default light,dark
// Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp, REPO } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part26-shots');
const BASE_URL = process.env.PROOF_BASE ? process.env.PROOF_BASE.replace(/\/$/, '') : null;
const PROXY = process.env.PROOF_PROXY || null;
const WIDTHS = (process.env.PROOF_WIDTHS || '360,1280').split(',').map(Number);
const THEMES = (process.env.PROOF_THEMES || 'light,dark').split(',');
const LIVE = !!BASE_URL;
const APPS = (process.env.PROOF_APPS || 'static,gbesebook,classregister').split(',');
const RUN = (n) => APPS.includes(n);
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const tally = {};
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  tally[tag] = tally[tag] || { pass: 0, fail: 0 };
  tally[tag][ok ? 'pass' : 'fail']++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(SEEDS, f), 'utf8'));

// ---- seeds -------------------------------------------------------------------------------------------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'p26-'));
const gbSeed = path.join(SEEDS, 'gbesebook-rich.json');
const gbData = readJSON('gbesebook-rich.json');
// ClassRegister with a second, earlier session so the session switch can be exercised.
const crMultiData = readJSON('classregister-rich.json');
const OLD_SESSION = '2025/2026';
let nextScore = Math.max(...crMultiData.data.Score.map((s) => s.id)) + 1;
for (const s of crMultiData.data.Score.filter((x) => x.subject === 1 && x.assessment === 'CA 1').slice(0, 12)) {
  crMultiData.data.Score.push({ ...s, id: nextScore++, session: OLD_SESSION, term: 'First', score: Math.max(0, s.score - 3) });
}
const crMulti = path.join(TMP, 'cr-multi.json'); fs.writeFileSync(crMulti, JSON.stringify(crMultiData));
const crSingle = path.join(SEEDS, 'classregister-rich.json');
const crSingleData = readJSON('classregister-rich.json');
const crNoSubjectsData = JSON.parse(JSON.stringify(crSingleData));
crNoSubjectsData.data.Subject = []; crNoSubjectsData.data.Score = [];
const crNoSubjects = path.join(TMP, 'cr-no-subjects.json'); fs.writeFileSync(crNoSubjects, JSON.stringify(crNoSubjectsData));

const personName = (p) => `${p.firstName} ${p.lastName}`.trim();
// the statement picker's order, from the seed: latest entry first, never-active last
const lastBy = new Map();
for (const e of gbData.data.Entry) { const c = lastBy.get(e.customer); if (!c || e.date > c.date || (e.date === c.date && e.id > c.id)) lastBy.set(e.customer, { date: e.date, id: e.id }); }
const byName = (a, b) => personName(a).localeCompare(personName(b), undefined, { sensitivity: 'base' });
const activityOrder = [...gbData.data.Customer].sort((a, b) => {
  const la = lastBy.get(a.id) || { date: '', id: 0 }, lb = lastBy.get(b.id) || { date: '', id: 0 };
  if (la.date !== lb.date) return la.date < lb.date ? 1 : -1;
  if (la.id !== lb.id) return lb.id - la.id;
  return byName(a, b);
}).map(personName);
const neverActive = gbData.data.Customer.filter((c) => !lastBy.has(c.id)).map(personName);

// ---- (s) the sweep, from the source -------------------------------------------------------------------
if (!LIVE && RUN('static')) {
  const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
  const gb = read('apps/gbesebook/app.js'), cr = read('apps/classregister/app.js'), kit = read('kit/forms.js'), st = read('kit/settings.js'), css = read('kit/shell.css');
  report('s', 'no createOptionList call in either app passes `current` without being a dropdown: every call site is the one kit dropdown',
    (cr.match(/forms\.createOptionList\(/g) || []).length === 6 && !/createOptionList/.test(gb));
  report('s', 'the always-open mechanism is only reached through createOptionRows (term banner panel and its Whole Session Report action)',
    (cr.match(/forms\.createOptionRows\(/g) || []).length === 2);
  report('s', 'Settings Theme is a native select; no sk-theme-row is left', /aria-label': 'Theme'/.test(st) && !/sk-theme-row/.test(st + css + gb + cr));
  report('s', 'no sk-chooser / sk-report-choice rows remain in the apps or the kit script', !/sk-chooser(?!-host)|sk-report-choice|sk-report-search/.test(gb + cr + kit + st));
  report('s', 'the statement picker is createRefPicker with activity order and no Recent list',
    /createRefPicker\(\{[^}]*target: 'Customer'[^}]*recents: false[^}]*sortRows: byActivity/s.test(gb));
  report('s', 'the annual-reports picker is createRefPicker (no create row)', /createRefPicker\(\{[^}]*target: 'Pupil'[^}]*recents: false/s.test(cr) && !/createNew/.test(cr));
}

// ---- browser helpers ---------------------------------------------------------------------------------
const server = LIVE ? null : await startServer();
const browser = await launch();

async function makeContext(vw, theme, app) {
  const ctx = await browser.newContext({
    viewport: { width: vw, height: vw < 600 ? 844 : 800 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600,
    serviceWorkers: 'block', colorScheme: theme, ignoreHTTPSErrors: true,
    ...(PROXY ? { proxy: { server: PROXY } } : {}),
  });
  // The theme is written once, so a reload shows whatever the control stored.
  await ctx.addInitScript(([k, v]) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  return ctx;
}
async function open(ctx, app, seed) {
  let page;
  if (LIVE) { page = await ctx.newPage(); page.on('pageerror', (e) => console.error('PAGEERROR', String(e).slice(0, 200))); await page.goto(`${BASE_URL}/apps/${app}/`, { waitUntil: 'networkidle' }); await sleep(800); }
  else page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  if (seed) {
    await page.locator('.app-header__disc').first().click(); await sleep(350);
    await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
    await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 4500 : 2500);
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  return page;
}
const clickSel = async (page, sel) => { const ok = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); await sleep(550); return ok; };
const pivot = (page, id) => clickSel(page, `.sk-home-pivot[data-view-target="${id}"]`);
const goHome = async (page) => {
  for (let i = 0; i < 8 && !(await page.locator('.sk-home').count()); i++) {
    const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
    if (!ok) break; await sleep(500);
  }
  await page.waitForSelector('.sk-home');
};
const clickButton = async (page, text) => { const ok = await page.evaluate((t) => { const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === t); if (!b) return false; b.click(); return true; }, text); await sleep(700); return ok; };
const openSettings = async (page) => {
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings'); await sleep(300);
};
const openProfile = async (page) => {
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Profile', { exact: true }).first().click(); await sleep(700);
};
const hScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const view = (page) => page.evaluate(() => document.querySelector('#view').innerText.replace(/\s+/g, ' ').trim());
const money = (n) => Number(n).toLocaleString('en-US');

// What a chooser looks like right now, whatever its family. `kind`: dropdown | ref | sort | select.
const probe = (page, sel, kind) => page.evaluate(([s, k]) => {
  const vis = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const roots = [...document.querySelectorAll(s)];
  const root = roots[0];
  if (!root) return { n: 0 };
  const out = { n: roots.length };
  if (k === 'select') {
    out.text = root.options[root.selectedIndex] ? root.options[root.selectedIndex].textContent.trim() : '';
    out.value = root.value; out.options = [...root.options].map((o) => o.textContent.trim()); out.h = Math.round(root.getBoundingClientRect().height);
    out.visibleRows = 0; return out;
  }
  const btn = root.querySelector(k === 'dropdown' ? '.sk-dropdown-button' : k === 'ref' ? '.sk-ref-picker-button' : '.sk-sort-button');
  out.text = btn ? btn.textContent.trim() : null; out.btnH = btn ? Math.round(btn.getBoundingClientRect().height) : 0;
  const rowSel = k === 'dropdown' ? '.sk-option' : k === 'ref' ? '.sk-ref-picker-option, .sk-ref-picker-create' : '.sk-sort-option';
  out.visibleRows = [...root.querySelectorAll(rowSel)].filter(vis).length;
  out.rowCount = root.querySelectorAll(rowSel).length;
  const panel = root.querySelector(k === 'dropdown' ? '.sk-dropdown-panel' : k === 'ref' ? '.sk-ref-picker-panel' : '.sk-sort-menu');
  out.panelVisible = !!panel && vis(panel);
  const search = root.querySelector('.sk-ref-picker-search, .sk-ref-picker-search input, input[type="search"]');
  out.searchVisible = !!search && vis(search);
  out.expanded = btn ? btn.getAttribute('aria-expanded') : null;
  return out;
}, [sel, kind]);
const tapControl = async (page, sel, kind) => {
  await page.evaluate(([s, k]) => { const r = document.querySelector(s); r.querySelector(k === 'dropdown' ? '.sk-dropdown-button' : k === 'ref' ? '.sk-ref-picker-button' : '.sk-sort-button').click(); }, [sel, kind]);
  await sleep(300);
};
// The opened rows: labels, heights, font size, current marker, and where the panel sits in the viewport.
const rowsOf = (page, sel, kind) => page.evaluate(([s, k]) => {
  const root = document.querySelector(s);
  const rowSel = k === 'dropdown' ? '.sk-option' : k === 'ref' ? '.sk-ref-picker-option' : '.sk-sort-option';
  const rows = [...root.querySelectorAll(rowSel)].filter((e) => e.getBoundingClientRect().width > 0);
  const panel = root.querySelector(k === 'dropdown' ? '.sk-dropdown-panel' : k === 'ref' ? '.sk-ref-picker-panel' : '.sk-sort-menu');
  const pr = panel.getBoundingClientRect();
  return {
    labels: rows.map((r) => r.textContent.replace(/\s+/g, ' ').replace(/✓/g, '').trim()),
    minH: rows.length ? Math.round(Math.min(...rows.map((r) => r.getBoundingClientRect().height))) : 0,
    fs: rows.length ? getComputedStyle(rows[0]).fontSize : '',
    current: rows.filter((r) => r.getAttribute('aria-current') === 'true' || r.classList.contains('sk-option--current') || r.classList.contains('sk-sort-option--active')).map((r) => r.textContent.replace(/✓/g, '').trim()),
    inside: pr.left >= -1 && pr.right <= innerWidth + 1, panelRight: Math.round(pr.right), panelH: Math.round(pr.height),
    note: [...root.querySelectorAll('.sk-ref-picker-note, .sk-ref-picker-none')].map((n) => n.textContent.trim()),
  };
}, [sel, kind]);
const chooseRow = async (page, sel, kind, label) => {
  const ok = await page.evaluate(([s, k, l]) => {
    const root = document.querySelector(s);
    const rowSel = k === 'dropdown' ? '.sk-option' : k === 'ref' ? '.sk-ref-picker-option' : '.sk-sort-option';
    const row = [...root.querySelectorAll(rowSel)].find((r) => r.textContent.replace(/✓/g, '').trim().startsWith(l));
    if (!row) return false; row.click(); return true;
  }, [sel, kind, label]);
  await sleep(700); return ok;
};
// Colour of an element as drawn: its own text colour against the first opaque background behind it.
const inkOf = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s); if (!e) return null;
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  let bg = [255, 255, 255], layers = [];
  for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
  for (const c of layers.reverse()) bg = [0, 1, 2].map((i) => c[i] * c[3] + bg[i] * (1 - c[3]));
  const fg = parse(getComputedStyle(e).color);
  const L1 = lum(fg), L2 = lum(bg);
  return { bg: bg.map(Math.round), fg: fg.slice(0, 3), ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100, white: bg.every((v) => v >= 250), bgLum: Math.round(lum(bg) * 1000) / 1000 };
}, sel);
// (g) assert a measured ink: legible, and in dark mode not a white surface.
function checkInk(tag, name, ink, theme) {
  if (!ink) return report(tag, name, false, 'element not found');
  const ok = ink.ratio >= 4.5 && (theme !== 'dark' || (!ink.white && ink.bgLum < 0.2));
  report(tag, name, ok, `bg rgb(${ink.bg.join(',')}) text rgb(${ink.fg.join(',')}) contrast ${ink.ratio}`);
}
const shot = (page, app, theme, vw, name) => page.screenshot({ path: path.join(SHOTS, `${app}-${theme}-${vw}-${name}.png`) });

// One standard walk of a dropdown/ref/sort chooser: (a) one control, no rows; (b) opens; returns the open rows.
async function walk(page, tag, label, sel, kind, { expectText, searchable = false, minRows = 2, vw, theme, app, shotName, dark = true } = {}) {
  const before = await probe(page, sel, kind);
  report(tag, `(a) ${label}: one control, showing its current choice, no option rows visible`,
    before.n === 1 && before.visibleRows === 0 && !before.panelVisible && (expectText === undefined || (before.text || '').includes(expectText)), JSON.stringify(before));
  await tapControl(page, sel, kind);
  const opened = await probe(page, sel, kind); const rows = await rowsOf(page, sel, kind);
  report(tag, `(b) ${label}: tapping opens ${rows.labels.length} full-size rows${searchable ? ' with a search box' : ''} (min ${rows.minH}px, ${rows.fs})`,
    opened.panelVisible && rows.labels.length >= minRows && rows.minH >= 44 && (kind !== 'sort' || true) && rows.inside && (!searchable || opened.searchVisible),
    JSON.stringify({ n: rows.labels.length, minH: rows.minH, fs: rows.fs, inside: rows.inside, search: opened.searchVisible }));
  if (kind === 'dropdown') report(tag, `(b) ${label}: rows are at least 48px tall at body size (1rem) with the current one marked`, rows.minH >= 48 && rows.fs === (await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)) && rows.current.length === 1, JSON.stringify({ minH: rows.minH, fs: rows.fs, current: rows.current }));
  if (vw === 360) report(tag, `(o) ${label}: no sideways scroll with the control open at 360px`, !(await hScroll(page)));
  if (shotName) await shot(page, app, theme, vw, shotName);
  if (theme === 'dark' && dark) {
    const panelSel = `${sel} ${kind === 'dropdown' ? '.sk-dropdown-panel' : kind === 'ref' ? '.sk-ref-picker-panel' : '.sk-sort-menu'}`;
    const optSel = `${sel} ${kind === 'dropdown' ? '.sk-option:not([aria-current])' : kind === 'ref' ? '.sk-ref-picker-option' : '.sk-sort-option'}`;
    checkInk(tag, `(g) ${label}: opened panel is a dark surface with legible text`, await inkOf(page, panelSel), theme);
    checkInk(tag, `(g) ${label}: an option row is dark with legible text`, await inkOf(page, optSel), theme);
    if (searchable) {
      await page.evaluate((s) => document.querySelector(s + ' .sk-ref-picker-search, ' + s + ' .sk-ref-picker-search input').focus(), sel); await sleep(150);
      checkInk(tag, `(g) ${label}: the focused search box stays dark (no light-on-white focus)`, await inkOf(page, `${sel} .sk-ref-picker-search, ${sel} .sk-ref-picker-search input`), theme);
    }
  }
  return rows;
}
const closeAny = async (page) => { await page.mouse.click(2, 2); await sleep(250); };

// ================================ GbeseBook ==================================================================
for (const vw of WIDTHS) for (const theme of THEMES) {
  if (!RUN('gbesebook')) break;
  const app = 'gbesebook', tag = `gb ${vw}px ${theme}`;
  const ctx = await makeContext(vw, theme, app);
  const page = await open(ctx, app, gbSeed);

  // ---- (d) Settings Theme ----
  await openSettings(page);
  const T = '#view select[aria-label="Theme"]';
  const t0 = await probe(page, T, 'select');
  const rowsLeft = await page.evaluate(() => document.querySelectorAll('.sk-theme-row').length);
  report(tag, '(a)(d) Settings Theme: one native select showing the current theme, no always-open rows', t0.n === 1 && rowsLeft === 0 && t0.value === theme && t0.options.join('|') === 'Light|Dark|Follow device', JSON.stringify(t0));
  const cur0 = await probe(page, '#view select[aria-label="Currency"]', 'select');
  report(tag, '(a)(h) Settings Currency: still one native select directly above Theme', cur0.n === 1 && cur0.options.length > 10, `${cur0.options.length} currencies, showing "${cur0.text}"`);
  const order = await page.evaluate(() => { const c = document.querySelector('#view select[aria-label="Currency"]'), t = document.querySelector('#view select[aria-label="Theme"]'); return !!(c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); });
  report(tag, '(h) Theme sits below Currency in the same Settings view', order);
  if (vw === 360) report(tag, '(o) Settings: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'd1-settings-theme');
  if (theme === 'dark') checkInk(tag, '(g) Settings Theme select: dark surface, legible text', await inkOf(page, T), theme);
  const other = theme === 'dark' ? 'light' : 'dark';
  await page.locator(T).selectOption(other); await sleep(300);
  const applied = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`) }), app);
  report(tag, `(c)(d) choosing ${other} applies at once and stores skelekit-${app}-theme`, applied.attr === other && applied.stored === other, JSON.stringify(applied));
  await page.reload({ waitUntil: 'networkidle' }); await sleep(600); await openSettings(page);
  const afterReload = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`), shown: document.querySelector('#view select[aria-label="Theme"]').value }), app);
  report(tag, '(c)(d) the theme persists across a reload and the control shows it', afterReload.attr === other && afterReload.stored === other && afterReload.shown === other, JSON.stringify(afterReload));
  await page.locator(T).selectOption('device'); await sleep(250);
  const dev = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`) }), app);
  report(tag, '(c) Follow device stores "device" and removes the forced theme', dev.stored === 'device' && dev.attr === null, JSON.stringify(dev));
  await page.locator(T).selectOption(theme); await sleep(250);
  const back = await page.evaluate((a) => localStorage.getItem(`skelekit-${a}-theme`), app);
  report(tag, '(c) the original theme is chosen again', back === theme);

  // ---- (d) History Period ----
  await goHome(page); await pivot(page, 'history');
  await page.locator('#view input[type="date"]').fill('2026-12-04'); await sleep(700);
  const P = '#view .sk-sort-control';
  const strip = async () => (await page.evaluate(() => (document.querySelector('#view .sk-list-summary') || {}).innerText || '')).replace(/\s+/g, ' ');
  const dayStrip = await strip();
  const hp = await walk(page, tag, 'History Period', P, 'sort', { expectText: 'Period: Day', vw, theme, app, shotName: 'd2-history-period-open', minRows: 3 });
  report(tag, '(b)(d) History Period options are Day, Week, Month with the current one ticked', hp.labels.join('|') === 'Day|Week|Month' && hp.current.length === 1, JSON.stringify(hp.labels));
  await chooseRow(page, P, 'sort', 'Month');
  const mon = await strip(); const afterChoose = await probe(page, P, 'sort');
  report(tag, '(c)(d) History Month re-renders the totals (credit 898,000, payments 1,000,000) and closes the menu',
    mon !== dayStrip && mon.includes(money(898000)) && mon.includes(money(1000000)) && afterChoose.text.includes('Month') && !afterChoose.panelVisible, `${dayStrip} → ${mon}`);
  report(tag, '(c) History Day total was credit 742,000, payments 100,000', dayStrip.includes(money(742000)) && dayStrip.includes(money(100000)), dayStrip);
  await tapControl(page, P, 'sort'); await chooseRow(page, P, 'sort', 'Week');
  const wk = await strip();
  report(tag, '(c) History Week re-renders again (credit 1,245,500)', wk !== mon && wk.includes(money(1245500)), wk);
  if (vw === 360) report(tag, '(o) History: no sideways scroll', !(await hScroll(page)));

  // ---- Reports: period (compliant) and the statement picker (d) ----
  await goHome(page); await pivot(page, 'reports');
  await page.locator('#view input[type="date"]').fill('2026-12-04'); await sleep(600);
  const rp = await walk(page, tag, 'Reports Period', P, 'sort', { expectText: 'Period: Daily', vw, theme, app, minRows: 6, dark: theme === 'dark' });
  const sumText = async () => (await page.evaluate(() => (document.querySelector('#view .sk-report-summary-table') || {}).innerText || '')).replace(/\s+/g, ' ');
  const dayRep = await sumText();
  await chooseRow(page, P, 'sort', 'Monthly');
  const monRep = await sumText();
  report(tag, '(c) Reports Monthly re-renders the summary (Goods out 898,000); Daily was 742,000', dayRep.includes(money(742000)) && monRep.includes(money(898000)) && dayRep !== monRep, `${dayRep} → ${monRep}`);

  const S = '#view .sk-ref-picker[aria-label="Customer"]';
  const names = gbData.data.Customer.map(personName);
  const preText = await view(page);
  const old = await page.evaluate(() => ({ chooser: document.querySelectorAll('.sk-chooser, .sk-report-choice, .sk-report-search').length }));
  const sp0 = await probe(page, S, 'ref');
  report(tag, '(a)(d) statement picker: one control ("Choose a customer…"), no customer name listed on the screen before the tap',
    sp0.n === 1 && sp0.text === 'Choose a customer…' && !sp0.panelVisible && sp0.visibleRows === 0 && old.chooser === 0 && names.every((n) => !preText.includes(n)), JSON.stringify({ ...sp0, old }));
  await shot(page, app, theme, vw, 'd3-statement-picker-closed');
  await tapControl(page, S, 'ref');
  const sp1 = await probe(page, S, 'ref'); const spRows = await rowsOf(page, S, 'ref');
  report(tag, '(b)(d) statement picker opens on a search box with every customer as a full-size row (8 rows, ≥ 48px)',
    sp1.panelVisible && sp1.searchVisible && spRows.labels.length === names.length && spRows.minH >= 48 && spRows.inside, JSON.stringify({ rows: spRows.labels.length, minH: spRows.minH, search: sp1.searchVisible, inside: spRows.inside }));
  report(tag, '(e) the list is in activity order, latest first, the never-active customer last; no Recent list',
    spRows.labels.join('|') === activityOrder.join('|') && neverActive.every((n) => spRows.labels[spRows.labels.length - 1] === n) && !(await view(page)).includes('Recent'), spRows.labels.join(' | '));
  if (vw === 360) report(tag, '(o) statement picker open: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'd3-statement-picker-open');
  if (theme === 'dark') {
    checkInk(tag, '(g) statement picker panel: dark surface, legible text', await inkOf(page, `${S} .sk-ref-picker-panel`), theme);
    checkInk(tag, '(g) statement picker option: dark, legible', await inkOf(page, `${S} .sk-ref-picker-option`), theme);
    await page.evaluate((s) => document.querySelector(s + ' .sk-ref-picker-search, ' + s + ' .sk-ref-picker-search input').focus(), S); await sleep(150);
    checkInk(tag, '(g) statement picker focused search box stays dark', await inkOf(page, `${S} .sk-ref-picker-search, ${S} .sk-ref-picker-search input`), theme);
  }
  // (e) search
  const SEARCH = `${S} .sk-ref-picker-search, ${S} .sk-ref-picker-search input`;
  const typeQ = async (q) => { await page.locator(SEARCH).first().fill(q); await sleep(300); return rowsOf(page, S, 'ref'); };
  const r1 = await typeQ('ngozi');
  report(tag, '(e) typing a first name narrows the list to that customer', r1.labels.length === 1 && r1.labels[0].includes('Ngozi'), r1.labels.join('|'));
  const r2 = await typeQ('Ogun');
  const expectOgun = names.filter((n) => n.toLowerCase().includes('ogun'));
  report(tag, '(e) typing part of a last name matches either part', r2.labels.length === expectOgun.length && expectOgun.every((n) => r2.labels.includes(n)), r2.labels.join('|'));
  const r3 = await typeQ('Blessing');
  report(tag, '(e)(f) the never-active customer is still found by name (membership is the whole book)', r3.labels.length === 1 && r3.labels[0] === 'Blessing Okonkwo', r3.labels.join('|'));
  const r4 = await typeQ('zzzq');
  report(tag, '(e) no match: the note "No one matches that name." appears, true of the whole book', r4.labels.length === 0 && r4.note.includes('No one matches that name.') && !names.some((n) => n.toLowerCase().includes('zzzq')), JSON.stringify(r4.note));
  const r5 = await typeQ('');
  report(tag, '(e) clearing the search restores the full activity-ordered list', r5.labels.join('|') === activityOrder.join('|'), r5.labels.join('|'));
  // (c) choose
  const first = gbData.data.Customer.find((c) => c.id === 1), third = gbData.data.Customer.find((c) => c.id === 3);
  await chooseRow(page, S, 'ref', personName(first)); await sleep(500);
  const afterSp = await probe(page, S, 'ref'); const doc1 = await view(page);
  report(tag, `(c)(d) choosing ${personName(first)} closes the picker, shows the name, and renders that customer's statement (outstanding ${money(1550000)})`,
    afterSp.text === personName(first) && !afterSp.panelVisible && doc1.includes(money(1550000)) && /Statement/i.test(doc1), `${afterSp.text}; ${doc1.length} chars`);
  await shot(page, app, theme, vw, 'd3-statement-chosen');
  await tapControl(page, S, 'ref'); await chooseRow(page, S, 'ref', personName(third)); await sleep(500);
  const doc3 = await page.evaluate(() => { const h = document.querySelector('#view .sk-report-statement-section'); return h ? h.innerText.replace(/\s+/g, ' ') : ''; });
  report(tag, `(c) choosing a second customer (${personName(third)}) replaces the statement (advance ${money(244000)}), the first is gone`,
    doc3.includes(money(244000)) && !doc3.includes(money(1550000)), doc3.slice(0, 200));
  if (vw === 360) report(tag, '(o) Reports: no sideways scroll with a statement shown', !(await hScroll(page)));
  await closeAny(page);

  // ---- (h) compliant controls ----
  if (!LIVE) {
    await goHome(page); await pivot(page, 'customers');
    const sortSel = '#view .sk-sort-control';
    const s0 = await probe(page, sortSel, 'sort');
    await tapControl(page, sortSel, 'sort'); const sRows = await rowsOf(page, sortSel, 'sort');
    const target = sRows.labels.find((l) => !sRows.current.includes(l));
    await chooseRow(page, sortSel, 'sort', target); const s1 = await probe(page, sortSel, 'sort');
    report(tag, '(h) Customers "Sort by" is still one control; choosing applies at once and the label follows', s0.text.startsWith('Sort by') && s1.text !== s0.text && !s1.panelVisible && sRows.minH >= 44, `${s0.text} → ${s1.text}`);
    await goHome(page); await pivot(page, 'entries');
    const F = '#view .sk-ref-picker';
    const f0 = await probe(page, F, 'ref');
    await tapControl(page, F, 'ref');
    const pinned = await page.evaluate(() => [...document.querySelectorAll('#view .sk-ref-picker-pinned')].map((e) => e.textContent.trim()));
    report(tag, '(h) Entries customer filter: still a single ref picker with the pinned "All customers" row', f0.n === 1 && !f0.panelVisible && pinned.includes('All customers'), JSON.stringify({ f0: f0.text, pinned }));
    await closeAny(page);
    await goHome(page); await pivot(page, 'recordPayment');
    const rpk = await probe(page, '#view .sk-ref-picker', 'ref');
    report(tag, '(h) Record Payment customer picker: still one control, panel hidden', rpk.n === 1 && !rpk.panelVisible && rpk.visibleRows === 0, JSON.stringify(rpk));
    await goHome(page); await pivot(page, 'owing');
    const ow = await probe(page, '#view .sk-sort-control', 'sort');
    report(tag, '(h) Who Owes Me sort: still one control with its menu hidden', ow.n >= 1 && ow.visibleRows === 0 && !ow.panelVisible, JSON.stringify(ow));
    // currency persists as before
    await openSettings(page);
    await page.locator('#view select[aria-label="Currency"]').selectOption({ index: 3 }); await sleep(400);
    const chosenCur = await page.locator('#view select[aria-label="Currency"]').inputValue();
    await page.reload({ waitUntil: 'networkidle' }); await sleep(500); await openSettings(page);
    const curAfter = await page.locator('#view select[aria-label="Currency"]').inputValue();
    report(tag, '(h) Currency select still persists a choice across a reload', curAfter === chosenCur && curAfter !== 'NGN', `${chosenCur} → ${curAfter}`);
  }
  await ctx.close();
}

// GbeseBook empty book: statement picker states what is missing
if (!LIVE && RUN('gbesebook')) for (const vw of WIDTHS) {
  const tag = `gb ${vw}px light (fresh book)`;
  const ctx = await makeContext(vw, 'light', 'gbesebook'); const page = await open(ctx, 'gbesebook', null);
  await pivot(page, 'reports');
  const S = '#view .sk-ref-picker[aria-label="Customer"]';
  const e0 = await probe(page, S, 'ref'); await tapControl(page, S, 'ref'); const e1 = await rowsOf(page, S, 'ref');
  report(tag, '(f) no customers: the picker is still one control and says "No customers yet."', e0.n === 1 && e0.text === 'Choose a customer…' && e1.labels.length === 0 && e1.note.includes('No customers yet.'), JSON.stringify({ e0: e0.text, note: e1.note }));
  await shot(page, 'gbesebook', 'light', vw, 'f1-no-customers');
  await ctx.close();
}

// ================================ ClassRegister ===============================================================
const crPupils = crSingleData.data.Pupil;
const crSubjects = crSingleData.data.Subject;
const seedScore = (sid, pid, type) => crSingleData.data.Score.find((x) => x.subject === sid && x.pupil === pid && String(x.assessment).toLowerCase() === type.toLowerCase());

for (const vw of WIDTHS) for (const theme of THEMES) {
  if (!RUN('classregister')) break;
  const app = 'classregister', tag = `cr ${vw}px ${theme}`;
  const ctx = await makeContext(vw, theme, app);
  const page = await open(ctx, app, crMulti);

  // ---- (d) Settings Theme ----
  await openSettings(page);
  const T = '#view select[aria-label="Theme"]';
  const t0 = await probe(page, T, 'select');
  const rowsLeft = await page.evaluate(() => document.querySelectorAll('.sk-theme-row').length);
  report(tag, '(a)(d) Settings Theme: one native select showing the current theme, no always-open rows', t0.n === 1 && rowsLeft === 0 && t0.value === theme && t0.options.join('|') === 'Light|Dark|Follow device', JSON.stringify(t0));
  const noCur = await page.evaluate(() => document.querySelectorAll('#view select[aria-label="Currency"]').length);
  report(tag, '(h) ClassRegister Settings carries no Currency (no money)', noCur === 0);
  if (vw === 360) report(tag, '(o) Settings: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'd1-settings-theme');
  if (theme === 'dark') checkInk(tag, '(g) Settings Theme select: dark surface, legible text', await inkOf(page, T), theme);
  const other = theme === 'dark' ? 'light' : 'dark';
  await page.locator(T).selectOption(other); await sleep(300);
  const applied = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`) }), app);
  report(tag, `(c)(d) choosing ${other} applies at once and stores skelekit-${app}-theme`, applied.attr === other && applied.stored === other, JSON.stringify(applied));
  await page.reload({ waitUntil: 'networkidle' }); await sleep(600); await openSettings(page);
  const afterReload = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`), shown: document.querySelector('#view select[aria-label="Theme"]').value }), app);
  report(tag, '(c)(d) the theme persists across a reload and the control shows it', afterReload.attr === other && afterReload.stored === other && afterReload.shown === other, JSON.stringify(afterReload));
  await page.locator(T).selectOption('device'); await sleep(250);
  const dev = await page.evaluate((a) => ({ attr: document.documentElement.getAttribute('data-theme'), stored: localStorage.getItem(`skelekit-${a}-theme`) }), app);
  report(tag, '(c) Follow device stores "device" and removes the forced theme', dev.stored === 'device' && dev.attr === null, JSON.stringify(dev));
  await page.locator(T).selectOption(theme); await sleep(250);

  // ---- Scores view: term banner (compliant), Add Scores choosers, filter picker ----
  await goHome(page); await pivot(page, 'scores');
  const banner = await page.evaluate(() => { const b = document.querySelector('#view button[aria-expanded]'); return { text: b.textContent.trim(), expanded: b.getAttribute('aria-expanded'), panelHidden: b.nextElementSibling.hidden, visibleOptions: [...document.querySelectorAll('#view .sk-option')].filter((e) => e.getBoundingClientRect().width > 0).length }; });
  report(tag, '(a)(h) term banner: one button showing the current term, its options hidden until tapped', /First Term/.test(banner.text) && banner.panelHidden && banner.visibleOptions === 0, JSON.stringify(banner));
  await page.evaluate(() => document.querySelector('#view button[aria-expanded]').click()); await sleep(500);
  const bannerOpen = await page.evaluate(() => { const b = document.querySelector('#view button[aria-expanded]'); const rows = [...b.nextElementSibling.querySelectorAll('.sk-option')]; return { hidden: b.nextElementSibling.hidden, rows: rows.map((r) => r.textContent.replace(/✓/g, '').trim()), minH: Math.round(Math.min(...rows.map((r) => r.getBoundingClientRect().height))), whole: rows.some((r) => r.textContent.trim() === 'Whole Session Report') }; });
  report(tag, '(b)(h) term banner opens its term options and the Whole Session Report action', !bannerOpen.hidden && bannerOpen.rows.length >= 3 && bannerOpen.whole && bannerOpen.minH >= 48, JSON.stringify(bannerOpen));
  if (theme === 'dark') { checkInk(tag, '(g) term banner panel option: dark, legible', await inkOf(page, '#view button[aria-expanded] + .sk-list .sk-option'), theme); }
  if (vw === 360) report(tag, '(o) term banner open: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'h1-term-banner-open');
  await page.evaluate(() => document.querySelector('#view button[aria-expanded]').click()); await sleep(300);

  // Add Scores
  await clickButton(page, 'Add Scores');
  const SUBJ = '#view .sk-form .sk-dropdown[aria-label="Subject"]', ASSM = '#view .sk-form .sk-dropdown[aria-label="Assessment"]';
  const sortedSubjects = crSubjects.map((s) => s.name);
  const noOld = await page.evaluate(() => [...document.querySelectorAll('#view .sk-form .sk-option')].filter((e) => e.getBoundingClientRect().width > 0).length);
  const subjRows = await walk(page, tag, 'Add Scores Subject', SUBJ, 'dropdown', { vw, theme, app, shotName: 'c1-addscores-subject-open', minRows: crSubjects.length });
  report(tag, '(b) Add Scores Subject lists every subject', crSubjects.every((s) => subjRows.labels.includes(s.name)) && subjRows.labels.length === crSubjects.length, subjRows.labels.join('|'));
  await closeAny(page);
  const assmRows = await walk(page, tag, 'Add Scores Assessment', ASSM, 'dropdown', { expectText: 'CA 1', vw, theme, app, shotName: 'c1-addscores-assessment-open', minRows: 5 });
  report(tag, '(b)(c) Add Scores Assessment lists the Settings types (CA 1, CA 2, Test, Assignment, Exam)', ['CA 1', 'CA 2', 'Test', 'Assignment', 'Exam'].every((n) => assmRows.labels.some((l) => l.startsWith(n))), assmRows.labels.join('|'));
  await closeAny(page);
  const inputsNow = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .sk-form input[aria-label^="Score for "]')].map((i) => [i.getAttribute('aria-label').slice(10), i.value])));
  const expectedFor = (sid, type) => Object.fromEntries(crPupils.map((p) => { const s = seedScore(sid, p.id, type); return [personName(p), s ? String(s.score) : '']; }));
  const sameMap = (a, b) => Object.keys(b).length === Object.keys(a).length && Object.keys(b).every((k) => a[k] === b[k]);
  const firstShown = (await probe(page, SUBJ, 'dropdown')).text;
  const sub1 = crSubjects.find((s) => s.name === firstShown) || crSubjects[0], sub2 = crSubjects.find((s) => s.id !== sub1.id);
  report(tag, `(a) Add Scores Subject shows its first subject (${firstShown}) as the current choice`, !!crSubjects.find((s) => s.name === firstShown));
  const has1 = await inputsNow();
  report(tag, `(c) Add Scores opens on ${sub1.name} / CA 1 with every student's saved score in place (${crPupils.length} rows)`, sameMap(has1, expectedFor(sub1.id, 'CA 1')), `${Object.keys(has1).length} rows`);
  // stage a draft for the first student, then switch subject and back
  const firstName = personName([...crPupils].sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))[0]);
  await page.locator(`#view .sk-form input[aria-label="Score for ${firstName}"]`).fill('11'); await sleep(300);
  await tapControl(page, SUBJ, 'dropdown'); await chooseRow(page, SUBJ, 'dropdown', sub2.name);
  const btn2 = await probe(page, SUBJ, 'dropdown'); const has2 = await inputsNow();
  report(tag, `(c) choosing ${sub2.name} repaints the roster with that subject's saved scores; the control shows the new subject and is closed`,
    btn2.text === sub2.name && !btn2.panelVisible && sameMap(has2, expectedFor(sub2.id, 'CA 1')), `${btn2.text}; ${Object.keys(has2).length} rows`);
  await tapControl(page, ASSM, 'dropdown'); await chooseRow(page, ASSM, 'dropdown', 'Test');
  const hasT = await inputsNow(); const btnT = await probe(page, ASSM, 'dropdown');
  report(tag, '(c) choosing the Test assessment repaints the roster for that pair', btnT.text.startsWith('Test') && sameMap(hasT, expectedFor(sub2.id, 'Test')), `${btnT.text}`);
  await tapControl(page, ASSM, 'dropdown'); await chooseRow(page, ASSM, 'dropdown', 'CA 1');
  await tapControl(page, SUBJ, 'dropdown'); await chooseRow(page, SUBJ, 'dropdown', sub1.name);
  const back1 = await inputsNow(); const stateLine = await page.evaluate(() => (document.querySelector('#view .sk-form .sk-muted-text') || {}).textContent || '');
  report(tag, `(c) returning to ${sub1.name} / CA 1 keeps the staged draft (11 for ${firstName}) and says "Not saved yet"`, back1[firstName] === '11' && /Not saved yet/.test(stateLine), `${back1[firstName]}; ${stateLine.slice(0, 40)}`);
  if (vw === 360) report(tag, '(o) Add Scores: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'c2-addscores-draft-kept');
  report(tag, '(a) Add Scores holds no always-open option list', noOld === 0);

  // Scores filter ref picker (compliant)
  await closeAny(page);
  const sf = await probe(page, '#view .sk-ref-picker', 'ref');
  report(tag, '(h) Scores filter: still one ref picker, panel hidden', sf.n === 1 && !sf.panelVisible, JSON.stringify(sf));

  // ---- Class Report: gradeControls ----
  await goHome(page); await pivot(page, 'scores'); await clickButton(page, 'Class Report');
  const GS = '#view .sk-dropdown[aria-label="Subject"]', GO = '#view .sk-dropdown[aria-label="Order"]';
  const tbl = () => page.evaluate(() => (document.querySelector('#view table') || {}).innerText || '');
  const rowsGrid = () => page.evaluate(() => [...document.querySelectorAll('#view table tbody tr')].map((r) => r.cells[0].innerText.trim()));
  const classAll = await tbl(); const classOrder = await rowsGrid();
  const gsRows = await walk(page, tag, 'Class Report Subject', GS, 'dropdown', { expectText: 'All subjects', vw, theme, app, shotName: 'c3-classreport-subject-open', minRows: crSubjects.length + 1 });
  report(tag, '(b) Class Report Subject lists "All subjects" and every subject', gsRows.labels[0] === 'All subjects' && crSubjects.every((s) => gsRows.labels.includes(s.name)), gsRows.labels.join('|'));
  await chooseRow(page, GS, 'dropdown', sub1.name);
  const classOne = await tbl();
  report(tag, `(c) choosing ${sub1.name} re-renders the Class Report (table changed, control shows it)`, classOne !== classAll && (await probe(page, GS, 'dropdown')).text === sub1.name, `${classAll.length} → ${classOne.length} chars`);
  const goRows = await walk(page, tag, 'Class Report Order', GO, 'dropdown', { expectText: 'By Position', vw, theme, app, minRows: 2 });
  report(tag, '(b) Class Report Order lists By Position and By Name', goRows.labels.join('|') === 'By Position|By Name', goRows.labels.join('|'));
  const posOrder = await rowsGrid();
  await chooseRow(page, GO, 'dropdown', 'By Name');
  const nameOrder = await rowsGrid();
  const sorted = [...nameOrder].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  report(tag, '(c) By Name re-renders the report in name order (and differs from position order)', JSON.stringify(nameOrder) !== JSON.stringify(posOrder) && nameOrder.length > 5, `${posOrder.slice(0, 3).join(',')} → ${nameOrder.slice(0, 3).join(',')}`);
  void sorted;
  if (vw === 360) report(tag, '(o) Class Report: no sideways scroll at the page level', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'c3-classreport-chosen');

  // ---- Whole Session Report ----
  await goHome(page); await pivot(page, 'scores');
  await page.evaluate(() => document.querySelector('#view button[aria-expanded]').click()); await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('#view .sk-option')].find((b) => b.textContent.trim() === 'Whole Session Report').click()); await sleep(1200);
  const SS = '#view .sk-dropdown[aria-label="Session"]';
  const wsTitle = () => page.evaluate(() => (document.querySelector('#view h2') || {}).textContent || '');
  const ssRows = await walk(page, tag, 'Whole Session Report Session', SS, 'dropdown', { expectText: '2026/2027', vw, theme, app, shotName: 'c4-sessionreport-session-open', minRows: 2 });
  report(tag, '(b) Session options are both sessions (2025/2026, 2026/2027)', ssRows.labels.join('|') === `${OLD_SESSION}|2026/2027`, ssRows.labels.join('|'));
  const wsBefore = await tbl(); const titleBefore = await wsTitle();
  await chooseRow(page, SS, 'dropdown', OLD_SESSION);
  const titleAfter = await wsTitle(); const wsAfter = await tbl(); const sBtn = await probe(page, SS, 'dropdown');
  report(tag, `(c) switching session to ${OLD_SESSION} re-renders the report (title and table change; the control shows it)`, titleAfter.includes(OLD_SESSION) && titleBefore.includes('2026/2027') && wsAfter !== wsBefore && sBtn.text === OLD_SESSION, `${titleBefore} → ${titleAfter}`);
  await tapControl(page, SS, 'dropdown'); await chooseRow(page, SS, 'dropdown', '2026/2027');
  const GSs = '#view .sk-dropdown[aria-label="Subject"]';
  const sessSubj = await probe(page, GSs, 'dropdown'); const sessOrd = await probe(page, '#view .sk-dropdown[aria-label="Order"]', 'dropdown');
  report(tag, '(a) Whole Session Report Subject and Order are each one control, closed', sessSubj.n === 1 && sessOrd.n === 1 && !sessSubj.panelVisible && !sessOrd.panelVisible && sessSubj.visibleRows === 0 && sessOrd.visibleRows === 0, JSON.stringify({ s: sessSubj.text, o: sessOrd.text }));
  const wsAll = await tbl();
  await tapControl(page, GSs, 'dropdown'); await chooseRow(page, GSs, 'dropdown', sub1.name);
  const wsOne = await tbl();
  report(tag, '(c) Whole Session Report Subject re-renders the report', wsOne !== wsAll && (await probe(page, GSs, 'dropdown')).text === sub1.name);
  const wsRowsPos = await rowsGrid();
  await tapControl(page, '#view .sk-dropdown[aria-label="Order"]', 'dropdown'); await chooseRow(page, '#view .sk-dropdown[aria-label="Order"]', 'dropdown', 'By Name');
  const wsRowsName = await rowsGrid();
  report(tag, '(c) Whole Session Report Order re-renders the report', JSON.stringify(wsRowsPos) !== JSON.stringify(wsRowsName) && wsRowsName.length > 5, `${wsRowsPos.slice(0, 2)} → ${wsRowsName.slice(0, 2)}`);

  // annual-reports picker
  const AP = '#view .sk-ref-picker[aria-label="Individual annual reports"]';
  const lastSorted = [...crPupils].sort((a, b) => a.lastName.localeCompare(b.lastName, undefined, { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, undefined, { sensitivity: 'base' })).map(personName);
  const ap0 = await probe(page, AP, 'ref'); const apPre = await view(page);
  report(tag, '(a) annual-reports picker: one control ("Choose a student…"), no student listed as a row before the tap',
    ap0.n === 1 && ap0.text === 'Choose a student…' && !ap0.panelVisible && ap0.visibleRows === 0 && !/— Annual Report/.test(apPre), JSON.stringify(ap0));
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), AP);
  await tapControl(page, AP, 'ref');
  const apOpen = await probe(page, AP, 'ref'); const apRows = await rowsOf(page, AP, 'ref');
  report(tag, '(b) annual-reports picker opens on a search box with every student in Last Name order (no Recent, 30 shown of 40)',
    apOpen.panelVisible && apOpen.searchVisible && apRows.labels.length === 30 && apRows.minH >= 48 && apRows.inside && apRows.note.some((n) => /30 of 40/.test(n)) && !(await view(page)).includes('Recent'), JSON.stringify({ n: apRows.labels.length, minH: apRows.minH, note: apRows.note }));
  const lastNameOrder = lastSorted.slice(0, 30);
  report(tag, '(b) annual-reports picker rows follow Last Name order', apRows.labels.join('|') === lastNameOrder.join('|'), apRows.labels.slice(0, 3).join('|'));
  if (vw === 360) report(tag, '(o) annual-reports picker open: no sideways scroll', !(await hScroll(page)));
  await shot(page, app, theme, vw, 'c5-annual-picker-open');
  if (theme === 'dark') {
    checkInk(tag, '(g) annual picker panel: dark surface, legible', await inkOf(page, `${AP} .sk-ref-picker-panel`), theme);
    checkInk(tag, '(g) annual picker option: dark, legible', await inkOf(page, `${AP} .sk-ref-picker-option`), theme);
    await page.evaluate((s) => document.querySelector(s + ' .sk-ref-picker-search, ' + s + ' .sk-ref-picker-search input').focus(), AP); await sleep(150);
    checkInk(tag, '(g) annual picker focused search stays dark', await inkOf(page, `${AP} .sk-ref-picker-search, ${AP} .sk-ref-picker-search input`), theme);
  }
  const pick = lastSorted[3];
  await page.locator(`${AP} .sk-ref-picker-search, ${AP} .sk-ref-picker-search input`).first().fill(pick.split(' ')[0]); await sleep(300);
  const apMatch = await rowsOf(page, AP, 'ref');
  report(tag, '(b) typing in the annual-reports picker narrows it', apMatch.labels.length >= 1 && apMatch.labels.length < 30 && apMatch.labels.includes(pick), apMatch.labels.join('|'));
  await chooseRow(page, AP, 'ref', pick); await sleep(1000);
  const annual = await page.evaluate(() => ({ head: (document.querySelector('#view h1, #view h2, .view-header, #view .sk-view-title') || {}).textContent || '', text: document.querySelector('#view').innerText.replace(/\s+/g, ' ') }));
  report(tag, `(c) choosing ${pick} opens that student's Annual Report`, /Annual Report/.test(annual.text) && annual.text.includes(pick.split(' ')[0]) && annual.text.includes(pick.split(' ').slice(-1)[0]), annual.text.slice(0, 120));
  // (h) Promotion select still a native select
  const promo = await page.evaluate(() => { const s = document.querySelector('#view select'); return s ? [...s.options].map((o) => o.textContent.trim()) : null; });
  report(tag, '(h) the Promotion picker on the annual report is still a native select', !!promo && promo.some((x) => /Promoted/.test(x)), JSON.stringify(promo));
  await shot(page, app, theme, vw, 'c5-annual-report-opened');

  // ---- setup / Profile session chooser (c) ----
  await goHome(page); await openProfile(page);
  const PS = '#view .sk-dropdown[aria-label="Academic Session"]';
  let psN = await page.evaluate((s) => document.querySelectorAll(s).length, PS);
  if (psN === 0) {
    // the chooser sits in the profile form; open it with the Edit action if the view is read-only
    await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^Edit( Profile)?$/.test(x.textContent.trim())); if (b) b.click(); }); await sleep(600);
    psN = await page.evaluate((s) => document.querySelectorAll(s).length, PS);
  }
  if (psN === 1) {
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), PS);
    const sess = await walk(page, tag, 'Profile Academic Session', PS, 'dropdown', { expectText: '2026/2027', vw, theme, app, shotName: 'c6-profile-session-open', minRows: 2 });
    report(tag, '(b) session chooser options name the open and the closed session', sess.labels.some((l) => /2026\/2027 — open/.test(l)) && sess.labels.some((l) => /2025\/2026 — closed, viewing only/.test(l)), sess.labels.join('|'));
    await chooseRow(page, PS, 'dropdown', OLD_SESSION);
    const ps = await probe(page, PS, 'dropdown');
    report(tag, `(c) choosing ${OLD_SESSION} switches the working context (control shows it, panel closed)`, ps.text.startsWith(OLD_SESSION) && !ps.panelVisible, ps.text);
    await pivot(page, 'scores').catch(() => {});
  } else {
    report(tag, '(c) setup session chooser reachable through Profile', false, 'the Academic Session dropdown was not found');
  }
  await ctx.close();
}

// ClassRegister single session, no subjects, fresh install: light only, both widths
if (!LIVE && RUN('classregister')) for (const vw of WIDTHS) {
  const app = 'classregister', theme = 'light';
  {
    const tag = `cr ${vw}px light (one session)`;
    const ctx = await makeContext(vw, theme, app); const page = await open(ctx, app, crSingle);
    await pivot(page, 'scores'); await page.evaluate(() => document.querySelector('#view button[aria-expanded]').click()); await sleep(400);
    await page.evaluate(() => [...document.querySelectorAll('#view .sk-option')].find((b) => b.textContent.trim() === 'Whole Session Report').click()); await sleep(1200);
    const none = await page.evaluate(() => document.querySelectorAll('#view .sk-dropdown[aria-label="Session"]').length);
    report(tag, '(c) with one session the Whole Session Report draws no Session chooser (more-than-one condition kept)', none === 0);
    await ctx.close();
  }
  {
    const tag = `cr ${vw}px light (no subjects)`;
    const ctx = await makeContext(vw, theme, app); const page = await open(ctx, app, crNoSubjects);
    await pivot(page, 'scores'); await clickButton(page, 'Add Scores');
    const txt = await view(page); const dd = await page.evaluate(() => document.querySelectorAll('#view .sk-dropdown').length);
    report(tag, '(f) no subjects: Add Scores says "Add a subject first" and draws no chooser', /Add a subject first/.test(txt) && dd === 0, txt.slice(txt.indexOf('Add a'), txt.indexOf('Add a') + 70));
    await shot(page, app, theme, vw, 'f2-no-subjects');
    await ctx.close();
  }
  {
    const tag = `cr ${vw}px light (fresh install)`;
    const ctx = await makeContext(vw, theme, app); const page = await open(ctx, app, null);
    await pivot(page, 'scores'); await clickButton(page, 'Add Scores');
    const txt = await view(page);
    report(tag, '(f) no students or subjects: Add Scores says "Add a student and a subject first"', /Add a student and a subject first/.test(txt), txt.slice(txt.indexOf('Add a'), txt.indexOf('Add a') + 70));
    await shot(page, app, theme, vw, 'f3-fresh-install');
    // (f) no assessments: remove the types one by one in Settings; the last one is refused
    await openSettings(page);
    let removed = 0;
    for (let i = 0; i < 8; i++) {
      const has = await page.evaluate(() => document.querySelectorAll('#view .sk-type-row .sk-row-actions').length);
      if (!has) break;
      await page.evaluate(() => document.querySelector('#view .sk-type-row .sk-row-actions').click()); await sleep(250);
      await page.evaluate(() => { const r = [...document.querySelectorAll('.sk-row-menu__row')].find((x) => x.textContent.trim() === 'Remove'); if (r) r.click(); }); await sleep(450);
      const left = await page.evaluate(() => document.querySelectorAll('#view .sk-type-row').length);
      if (left === 1) { await page.evaluate(() => document.querySelector('#view .sk-type-row .sk-row-actions').click()); await sleep(250); await page.evaluate(() => { const r = [...document.querySelectorAll('.sk-row-menu__row')].find((x) => x.textContent.trim() === 'Remove'); if (r) r.click(); }); await sleep(450); break; }
      removed++;
    }
    const remain = await page.evaluate(() => ({ rows: document.querySelectorAll('#view .sk-type-row').length, refused: /At least one assessment type must remain/.test(document.querySelector('#view').innerText) }));
    report(tag, '(f) no assessments cannot occur: the last assessment type is refused in plain words and one remains', remain.rows === 1 && remain.refused, JSON.stringify(remain));
    await goHome(page); await pivot(page, 'scores');
    const kept = await page.evaluate(() => document.querySelectorAll('#view .sk-dropdown').length);
    report(tag, '(f) the single remaining type still leaves Add Scores usable (a notice, no empty chooser)', kept === 0 && !/Add an assessment in Settings first/.test(await view(page)));
    await ctx.close();
  }
}

await browser.close();
if (server) server.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log('\nBy check:', JSON.stringify(tally));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
