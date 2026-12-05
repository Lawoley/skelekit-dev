// proof/part33-subject-page.mjs
//
// Part 33 — real-browser proof that a subject opens a page showing every student's performance in it,
// the mirror of the student page. Headless Chromium, 360px and 1280px, light and dark.
// Checks (tags match the brief):
//   a  Subjects list: a row tap expands it and shows Open; Open opens the subject page (every subject)
//   b  per student with a grade: percentage, grade band, every score column and position on the subject
//      page equal the same cells on that student's own page (rendered text compared)
//   c  a student with no scores in the subject shows a dash on the subject page and no row for it on theirs
//   d  headline "N of M students have scores" and the class average equal the rendered student pages'
//      figures under the same rules (count of grades, mean of percentages to one decimal), and N equals
//      the number of students holding score rows for the subject in the seed
//   e  Back returns to the Subjects list with the same sort and the row count unchanged
//   f  the ⋮ menu still offers Edit and Delete; Edit opens the subject form; Delete asks first
//   g  a subject with no scores lists every student with dashes and reads 0 of M, average a dash
//   h  rows are in Last Name order; a missing subject id shows "Subject not found" with a back link
//   s  the sweep: every list in both apps opens its detail or has a recorded reason (GbeseBook control)
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part33-subject-page.mjs
// PROOF_SHOTS sets the screenshot folder (default proof/part33-shots). Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part33-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const WIDTHS = (process.env.WIDTHS || '360,1280').split(',').map(Number);
const THEMES = (process.env.THEMES || 'light,dark').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const tally = {};
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  tally[tag] = tally[tag] || { pass: 0, fail: 0 };
  tally[tag][ok ? 'pass' : 'fail']++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

// Seed: the rich class plus one subject nobody has a score in (check g).
const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
const EMPTY = 'Agricultural Science';
cr.data.Subject.push({ id: Math.max(...cr.data.Subject.map((s) => s.id)) + 1, name: EMPTY, description: 'Crops and soil, with a school garden.' });
const crFile = path.join(os.tmpdir(), 'p33-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));
const subjects = cr.data.Subject.map((s) => s.name);
const nStudents = cr.data.Pupil.length;
const seedCount = (sid) => new Set(cr.data.Score.filter((x) => x.subject === sid).map((x) => x.pupil)).size;

const server = await startServer();
const browser = await launch();

async function makeContext(vw, theme, app) {
  const ctx = await browser.newContext({
    viewport: { width: vw, height: vw < 600 ? 844 : 800 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600,
    serviceWorkers: 'block', colorScheme: theme,
  });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  return ctx;
}
async function open(ctx, app, seed, restoreWait) {
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(restoreWait);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(800);
  return page;
}
const click = async (page, sel) => { const ok = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); await sleep(450); return ok; };
const pivot = (page, id) => click(page, `.sk-home-pivot[data-view-target="${id}"]`);
const goHome = async (page) => {
  for (let i = 0; i < 8 && !(await page.locator('.sk-home').count()); i++) {
    const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
    if (!ok) break; await sleep(450);
  }
  await page.waitForSelector('.sk-home');
};
const backBtn = (page) => page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
// A list row by its title: tap the row (expands), then the Open button inside its expansion.
async function openRow(page, title) {
  const ok = await page.evaluate((t) => {
    const row = [...document.querySelectorAll('#view .sk-list-row')].find((r) => (r.querySelector('.sk-row-title') || r).textContent.trim().startsWith(t));
    if (!row) return false;
    (row.querySelector('.sk-row-title') || row).click(); return true;
  }, title);
  await sleep(250);
  return ok;
}
const expansionState = (page) => page.evaluate(() => {
  const e = document.querySelector('#view .sk-row-expansion');
  return e ? { text: e.textContent.replace(/\s+/g, ' ').trim(), open: !!e.querySelector('.sk-row-open'), count: document.querySelectorAll('#view .sk-row-expansion').length } : null;
});
const pressOpen = async (page) => { await page.evaluate(() => document.querySelector('#view .sk-row-open').click()); await sleep(900); };
// The grades table on the page: array of cell-text rows, plus footer.
const tableOf = (page) => page.evaluate(() => {
  const t = document.querySelector('#view table.sk-gt'); if (!t) return null;
  const cells = (tr) => [...tr.children].map((c) => c.textContent.trim());
  return { heads: cells(t.tHead.rows[0]), rows: [...t.tBodies[0].rows].map(cells), foot: [...(t.tFoot ? t.tFoot.rows : [])].map(cells) };
});
const heading = (page) => page.evaluate(() => (document.querySelector('#view .detail-name') || {}).textContent || '');
// The headline is two rendered lines in the header unit: the count (a meta line) and the figure (the class average).
const figureText = (page) => page.evaluate(() => {
  const cnt = [...document.querySelectorAll('#view .detail-head .detail-meta')].map((e) => e.textContent.trim()).find((x) => /students? ha(s|ve) scores/.test(x)) || '';
  return cnt + ' · ' + ((document.querySelector('#view .detail-figure') || {}).textContent || '').trim();
});
const figureClipped = (page) => page.evaluate(() => { const f = document.querySelector('#view .detail-figure'); const h = document.querySelector('#view .detail-head'); return f.scrollWidth > f.clientWidth + 1 || f.getBoundingClientRect().right > h.getBoundingClientRect().right + 1; });
const hScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const lastOf = (name) => name.trim().split(/\s+/).slice(-1)[0];
const mean1 = (xs) => xs.length ? Math.round(10 * xs.reduce((s, v) => s + v, 0) / xs.length) / 10 : null;

// Read every student's own page once: name -> { subjectName -> row cells }.
async function readStudents(page) {
  await goHome(page); await pivot(page, 'pupils');
  await page.waitForSelector('#view .sk-list-row');
  const titles = await page.evaluate(() => [...document.querySelectorAll('#view .sk-list-row .sk-row-title')].map((e) => e.textContent.trim()));
  const out = new Map();
  for (const title of titles) {
    await openRow(page, title); await pressOpen(page);
    await page.waitForSelector('#view .detail-name');
    const name = (await heading(page)).trim();
    const tb = await tableOf(page);
    const bySubject = new Map();
    if (tb) for (const r of tb.rows) bySubject.set(r[0], r);
    out.set(name, { bySubject, heads: tb && tb.heads });
    await backBtn(page); await sleep(500);
    await page.waitForSelector('#view .sk-list-row');
  }
  return out;
}

for (const vw of WIDTHS) for (const theme of THEMES) {
  const tag = (t) => `${t} ${vw}px ${theme}`;
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `cr-${theme}-${vw}-${n}.png`) });
  const ctx = await makeContext(vw, theme, 'classregister');
  const page = await open(ctx, 'classregister', crFile, 4000);
  const students = await readStudents(page);
  report(tag('b'), 'read every student page', students.size === nStudents, `${students.size}/${nStudents}`);

  await goHome(page); await pivot(page, 'subjects'); await page.waitForSelector('#view .sk-list-row');
  const rowsBefore = await page.evaluate(() => [...document.querySelectorAll('#view .sk-list-row .sk-row-title')].map((e) => e.textContent.trim()));
  report(tag('a'), 'the list shows every subject', rowsBefore.length === subjects.length && subjects.every((s) => rowsBefore.includes(s)), rowsBefore.join(' | '));
  const sortLabel = await page.evaluate(() => (document.querySelector('#view .sk-sort-button, #view [class*="sort"] button') || {}).textContent || '');

  for (const sub of rowsBefore) {
    const sid = cr.data.Subject.find((s) => s.name === sub).id;
    // (a) tap expands, Open present, description kept, Open opens the page
    if (!(await page.evaluate(() => !!document.querySelector('#view .sk-list-row')))) { await backBtn(page); await sleep(500); }
    await openRow(page, sub);
    const ex = await expansionState(page);
    const want = (cr.data.Subject.find((s) => s.name === sub).description) || 'No description.';
    report(tag('a'), `${sub}: whole-row tap expands with the description and an Open row`, !!ex && ex.open && ex.count === 1 && ex.text.startsWith(want), JSON.stringify(ex));
    if (sub === rowsBefore[0]) await shot(page, 'subjects-expanded');
    await pressOpen(page);
    await page.waitForSelector('#view .detail-name');
    const title = (await heading(page)).trim();
    report(tag('a'), `${sub}: Open opens the subject page`, title === sub, title);
    const tb = await tableOf(page);
    const fig = await figureText(page);
    report(tag('h'), `${sub}: every student is listed, Last Name order`, !!tb && tb.rows.length === nStudents, tb ? String(tb.rows.length) : 'no table');
    const lasts = tb ? tb.rows.map((r) => lastOf(r[0])) : [];
    const sorted = [...lasts].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    report(tag('h'), `${sub}: rows sit in Last Name order`, JSON.stringify(lasts) === JSON.stringify(sorted));
    // (b)(c) compare to the student pages
    const nCols = tb ? tb.heads.length : 0;
    let graded = [], bad = [], noScoreOk = true;
    if (tb) for (const r of tb.rows) {
      const own = students.get(r[0]);
      const ownRow = own && own.bySubject.get(sub);
      if (r[nCols - 3] !== '\u2014') {
        graded.push(parseFloat(r[nCols - 3]));
        if (!ownRow) { bad.push(r[0] + ': no row on own page'); continue; }
        // percentage, band, position and every score column (not attendance: same figure, compared too)
        if (ownRow.slice(1).join('|') !== r.slice(1).join('|')) bad.push(`${r[0]}: ${r.slice(1).join(',')} vs ${ownRow.slice(1).join(',')}`);
      } else if (ownRow) { noScoreOk = false; bad.push(r[0] + ': dash on subject page but graded on own page'); }
      else if (r.slice(1, nCols - 3).some((c) => c !== '\u2014' && c !== r[nCols - 4])) noScoreOk = false;
    }
    report(tag('b'), `${sub}: ${graded.length} graded students' figures equal their own pages exactly`, bad.length === 0, bad.slice(0, 3).join(' ; '));
    const dashRows = tb ? tb.rows.filter((r) => r[nCols - 3] === '\u2014' && r[nCols - 2] === '\u2014' && r[nCols - 1] === '\u2014') : [];
    report(tag('c'), `${sub}: ${dashRows.length} students without scores show dashes and have no row on their own page`, noScoreOk && dashRows.length === nStudents - graded.length);
    // (d) headline
    const avg = mean1(graded);
    const wantFig = `${graded.length} of ${nStudents} students have scores · Class average ${avg == null ? '\u2014' : avg + '%'}`;
    report(tag('d'), `${sub}: headline "${wantFig}"`, fig.trim() === wantFig, fig.trim());
    report(tag('d'), `${sub}: footer class average equals the headline`, !!tb && tb.foot[0] && tb.foot[0][nCols - 3] === (avg == null ? '\u2014' : avg + '%'));
    report(tag('d'), `${sub}: count equals the students holding score rows in the seed`, sub === EMPTY ? graded.length === 0 : graded.length === seedCount(sid), `${graded.length} vs ${seedCount(sid)}`);
    // (g) the empty subject
    if (sub === EMPTY) {
      report(tag('g'), 'no-score subject lists every student with dashes, 0 of M, average a dash',
        !!tb && tb.rows.length === nStudents && tb.rows.every((r) => r.slice(nCols - 3).every((c) => c === '\u2014')) && fig.startsWith(`0 of ${nStudents} students have scores`) && fig.endsWith('Class average \u2014'), fig);
      await shot(page, 'subject-empty');
    }
    if (sub === rowsBefore.find((s) => s !== EMPTY)) {
      await shot(page, 'subject-page');
      report(tag('h'), 'no sideways page scroll', !(await hScroll(page)));
      report(tag('h'), 'the headline figure sits whole inside the header unit', !(await figureClipped(page)));
      report(tag('h'), 'term banner present', await page.evaluate(() => /Term/.test((document.querySelector('#view .btn-block') || {}).textContent || '')));
    }
    // (e) back to the list, same sort
    await backBtn(page); await page.waitForSelector('#view .sk-list-row'); await sleep(300);
    const rowsAfter = await page.evaluate(() => [...document.querySelectorAll('#view .sk-list-row .sk-row-title')].map((e) => e.textContent.trim()));
    const sortAfter = await page.evaluate(() => (document.querySelector('#view .sk-sort-button, #view [class*="sort"] button') || {}).textContent || '');
    report(tag('e'), `${sub}: back returns to the Subjects list, same order and sort`, JSON.stringify(rowsAfter) === JSON.stringify(rowsBefore) && sortAfter === sortLabel, `${sortAfter}`);
  }

  // (f) the ⋮ menu: Edit and Delete still there and working
  const target = subjects[0];
  const menu = async () => {
    await page.evaluate((t) => {
      const row = [...document.querySelectorAll('#view .sk-list-row')].find((r) => (r.querySelector('.sk-row-title') || r).textContent.trim().startsWith(t));
      row.querySelector('.sk-menu-button, [aria-haspopup]').click();
    }, target);
    await sleep(300);
    return page.evaluate(() => [...document.querySelectorAll('.sk-menu button, .sk-menu [role="menuitem"], [role="menu"] button')].map((b) => b.textContent.trim()));
  };
  const items = await menu();
  report(tag('f'), 'the menu offers Edit and Delete', items.includes('Edit') && items.includes('Delete'), items.join(','));
  await page.evaluate(() => [...document.querySelectorAll('.sk-menu button, [role="menu"] button')].find((b) => b.textContent.trim() === 'Edit').click());
  await sleep(500);
  const formName = await page.evaluate(() => { const i = document.querySelector('#view form.sk-form [data-field="name"] input'); return i ? i.value : null; });
  report(tag('f'), 'Edit opens the subject form in place', formName === target, String(formName));
  await page.evaluate(() => { const c = [...document.querySelectorAll('#view form.sk-form button')].find((b) => /^Cancel$/.test(b.textContent.trim())); if (c) c.click(); });
  await sleep(300);
  let asked = null;
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await menu();
  await page.evaluate(() => [...document.querySelectorAll('.sk-menu button, [role="menu"] button')].find((b) => b.textContent.trim() === 'Delete').click());
  await sleep(500);
  report(tag('f'), 'Delete asks first (and a refusal keeps the subject)', !!asked && asked.includes(target) && (await page.evaluate((t) => [...document.querySelectorAll('#view .sk-row-title')].some((e) => e.textContent.trim() === t), target)), String(asked));
  page.removeAllListeners('dialog'); page.on('dialog', (d) => d.accept());

  // (f) on the subject page: Edit subject and Delete subject sit in the quiet top row
  await openRow(page, target); await pressOpen(page); await page.waitForSelector('#view .detail-name');
  const manage = await page.evaluate(() => [...document.querySelectorAll('#view .detail-manage button')].map((b) => b.textContent.trim()));
  report(tag('f'), 'subject page carries quiet Edit subject / Delete subject', manage.join('|') === 'Edit subject|Delete subject', manage.join('|'));
  await page.evaluate(() => [...document.querySelectorAll('#view .detail-manage button')][0].click()); await sleep(500);
  report(tag('f'), 'Edit subject opens the form on the page', await page.evaluate(() => !!document.querySelector('#view form.sk-form [data-field="name"] input')));
  await backBtn(page); await sleep(500);

  // (h) unknown subject id: Subject not found with a back link. Reached by deleting from the page.
  await openRow(page, EMPTY); await pressOpen(page); await page.waitForSelector('#view .detail-name');
  await page.evaluate(() => [...document.querySelectorAll('#view .detail-manage button')][1].click()); await sleep(900);
  report(tag('h'), 'deleting the subject from its page returns to the list without it', await page.evaluate((t) => !!document.querySelector('#view .sk-list-row') && ![...document.querySelectorAll('#view .sk-row-title')].some((e) => e.textContent.trim() === t), EMPTY));
  await ctx.close();
}

// "Subject not found": drive a stale id through the router with a one-off page on the seeded app.
{
  const ctx = await makeContext(360, 'light', 'classregister');
  const page = await open(ctx, 'classregister', crFile, 4000);
  await goHome(page); await pivot(page, 'subjects'); await page.waitForSelector('#view .sk-list-row');
  await openRow(page, subjects[1]); await page.evaluate(() => { window.__t = 1; });
  // delete the subject from IndexedDB while its page is open, then re-render by switching term context
  await pressOpen(page); await page.waitForSelector('#view .detail-name');
  await page.evaluate((name) => new Promise((res) => {
    const rq = indexedDB.open('skelekit-classregister');
    rq.onsuccess = () => { const db = rq.result; const tx = db.transaction('Subject', 'readwrite'); const st = tx.objectStore('Subject'); st.getAll().onsuccess = (e) => { for (const r of e.target.result) if (r.name === name) st.delete(r.id); }; tx.oncomplete = () => { db.close(); res(); }; };
  }), subjects[1]);
  await page.evaluate(() => { document.querySelector('#view .btn-block').click(); }); await sleep(300);
  await page.evaluate(() => { const o = [...document.querySelectorAll('#view .sk-option')].find((x) => /Second Term/.test(x.textContent)); if (o) o.click(); }); await sleep(900);
  const nf = await page.evaluate(() => ({ text: document.querySelector('#view').textContent, back: !![...document.querySelectorAll('#view button')].find((b) => /Back/.test(b.textContent)) }));
  report('h 360px light', 'a subject id that no longer exists shows "Subject not found" with a back link', nf.text.includes('Subject not found') && nf.back);
  await page.screenshot({ path: path.join(SHOTS, 'cr-subject-not-found.png') });
  await ctx.close();
}

// ---- (s) the sweep: examine every list in both apps -----------------------------------------------------------------
const sweep = [];
{
  const ctx = await makeContext(360, 'light', 'classregister');
  const page = await open(ctx, 'classregister', crFile, 4000);
  // Students: expansion with Open -> student page
  await goHome(page); await pivot(page, 'pupils'); await page.waitForSelector('#view .sk-list-row');
  const first = await page.evaluate(() => document.querySelector('#view .sk-list-row .sk-row-title').textContent.trim());
  await openRow(page, first); let ex = await expansionState(page);
  report('s', 'ClassRegister Students: expansion carries Open', !!ex && ex.open);
  await pressOpen(page); report('s', 'ClassRegister Students: Open opens the student page', await page.locator('#view .detail-name').count() === 1);
  // the student page's score rows: no Open, no detail page (by design)
  const scoreRowOpen = await page.evaluate(() => document.querySelectorAll('#view .sk-list-row .sk-row-open').length);
  report('s', 'ClassRegister student-page score rows carry no Open (entry lives in the class flow)', scoreRowOpen === 0);
  await goHome(page); await pivot(page, 'subjects'); await page.waitForSelector('#view .sk-list-row');
  await openRow(page, subjects[0]); ex = await expansionState(page);
  report('s', 'ClassRegister Subjects: expansion carries Open (changed in this part)', !!ex && ex.open);
  await goHome(page); await pivot(page, 'scores'); await sleep(600);
  const scoresOpen = await page.evaluate(() => { const r = document.querySelector('#view .sk-list-row'); if (r) (r.querySelector('.sk-row-title') || r).click(); return document.querySelectorAll('#view .sk-row-open').length; });
  report('s', 'ClassRegister Scores list: rows have no detail page (by design)', scoresOpen === 0);
  await ctx.close();
}
for (const [seedName, label] of [['gbesebook-rich.json', 'rich'], ['gbesebook-p16.json', 'p16']]) {
  const ctx = await makeContext(360, 'light', 'gbesebook');
  const page = await open(ctx, 'gbesebook', path.join(SEEDS, seedName), 2200);
  await goHome(page); await pivot(page, 'customers'); await page.waitForSelector('#view .sk-list-row');
  const first = await page.evaluate(() => document.querySelector('#view .sk-list-row .sk-row-title').textContent.trim());
  await openRow(page, first); const ex = await expansionState(page);
  report('s', `GbeseBook (${label}) Customers: expansion carries Open`, !!ex && ex.open);
  await pressOpen(page);
  report('s', `GbeseBook (${label}) Customers: Open opens the customer page`, await page.locator('#view .detail-name').count() === 1);
  // entries (global Entries view; the customer page lists them with the same code): the row's menu offers the edit
  // that opens the whole order, which is an entry's only detail
  await goHome(page); await pivot(page, 'entries'); await page.waitForSelector('#view .sk-list-row');
  await page.evaluate(() => document.querySelector('#view .sk-list-row .sk-menu-button, #view .sk-list-row [aria-haspopup]').click()); await sleep(300);
  const entryItems = await page.evaluate(() => [...document.querySelectorAll('.sk-menu button, [role="menu"] button')].map((b) => b.textContent.trim()));
  const editLabel = entryItems.find((t) => /^Edit /.test(t));
  report('s', `GbeseBook (${label}) Entries list: menu offers ${editLabel}`, !!editLabel, entryItems.join(','));
  await page.evaluate((l) => [...document.querySelectorAll('.sk-menu button, [role="menu"] button')].find((b) => b.textContent.trim() === l).click(), editLabel); await sleep(700);
  report('s', `GbeseBook (${label}) entry edit opens the whole order form`, await page.evaluate(() => /Edit (Order #\d+|Entry|Payment)/.test(document.querySelector('#view').textContent)));
  await ctx.close();
}
await browser.close(); server.close();

console.log('\nTally by check:'); for (const [k, v] of Object.entries(tally)) console.log(`  ${k}: ${v.pass} pass, ${v.fail} fail`);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
