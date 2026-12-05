// proof/part31-section-switch.mjs
//
// Real-browser proof that each page holding two sections carries one section switch at its top, in both apps:
// GbeseBook "Who Owes Me" (Who Owes Me | Advance Payments) and ClassRegister "Summary" (Class summary |
// Attendance summary). Headless Chromium through the audit rig, 360px and 1280px, light and dark. The seeds are
// the rig's rich seeds plus records generated here (more than 50 on every list); nothing generated is written
// to the repo.
//
// Checks (tags):
//   a  the switch sits at the top of the page, above both sections, showing both names at once, current marked
//   b  headline totals stay visible above the switch ("Total in advance" is visible before switching)
//   c  one tap on the other half switches; the other pane is truly hidden; the page returns to its top
//   d  the advances search finds a name beyond the visible rows and does not narrow the other section
//   e  each section pages 50 at a time (Show More adds 50, the control goes at the end) and a sort change resets it
//   f  each section keeps its own search text, sort and shown count across switches
//   g  default views are unchanged (Who Owes Me / Class summary current, 50 rows, original placeholder)
//   h  no sideways scroll at the viewport width with the switch used
//   i  print: the switch does not print, the section shown prints, the hidden one stays hidden
//   j  Summary: the date control sits inside Attendance summary and changing it changes the day shown
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part31-section-switch.mjs
// AUDIT_REPO must name the working tree being checked. PROOF_SHOTS sets the screenshot folder (default
// proof/part31-shots); PROOF_EVIDENCE sets the evidence file (default proof/part31-evidence.md).
// Exit code 0 only when every check passes.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
if (!process.env.AUDIT_REPO) { console.error('set AUDIT_REPO to the working tree under test'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part31-shots');
const EVIDENCE = process.env.PROOF_EVIDENCE || path.join(HERE, 'part31-evidence.md');
fs.mkdirSync(SHOTS, { recursive: true });
const WIDTHS = (process.env.WIDTHS || '360,1280').split(',').map(Number);
const THEMES = (process.env.THEMES || 'light,dark').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const tally = {};
const log = [];
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  tally[tag] = tally[tag] || { pass: 0, fail: 0 };
  tally[tag][ok ? 'pass' : 'fail']++;
  log.push({ tag, name, ok, detail });
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

// ---- Seeds: the rich seeds plus generated records ---------------------------------------------------------------
const p2 = (n) => String(n).padStart(2, '0');
const nowD = new Date();
const TODAY = `${nowD.getFullYear()}-${p2(nowD.getMonth() + 1)}-${p2(nowD.getDate())}`;
const pad3 = (n) => String(n).padStart(3, '0');
const NEW = 130; // generated people per app

const gb = JSON.parse(fs.readFileSync(path.join(SEEDS, 'gbesebook-rich.json'), 'utf8'));
{
  let cid = Math.max(...gb.data.Customer.map((c) => c.id)), eid = Math.max(...gb.data.Entry.map((e) => e.id));
  for (let i = 1; i <= NEW; i++) {
    const id = ++cid;
    gb.data.Customer.push({ id, firstName: 'Gen', lastName: 'Cap' + pad3(i), phone: '0803 000 ' + String(1000 + i) });
    if (i <= 70) {
      gb.data.Entry.push({ id: ++eid, customer: id, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 1000 + i * 10, amount: 1000 + i * 10, date: TODAY, orderId: 'gen-' + i, orderNo: 1 });
    } else if (i <= 125) {
      gb.data.Entry.push({ id: ++eid, customer: id, kind: 'payment', amount: 3000 + i * 10, date: TODAY, orderId: 'gen-' + i, orderNo: 1 });
    } // 126..130 stay settled (no entries)
  }
}
const gbBal = new Map();
for (const e of gb.data.Entry) gbBal.set(e.customer, (gbBal.get(e.customer) || 0) + (e.kind === 'payment' ? -1 : 1) * e.amount);
const gbExpect = {
  customers: gb.data.Customer.length,
  owing: [...gbBal.values()].filter((b) => b > 0).length,
  ahead: [...gbBal.values()].filter((b) => b < 0).length,
  outstanding: [...gbBal.values()].filter((b) => b > 0).reduce((s, b) => s + b, 0),
  advances: -[...gbBal.values()].filter((b) => b < 0).reduce((s, b) => s + b, 0),
  orders: new Set(gb.data.Entry.map((e) => e.orderId || 'id' + e.id)).size,
  histRows: new Set(gb.data.Entry.filter((e) => e.date === TODAY).map((e) => (e.kind === 'payment' ? 'p' + e.id : e.orderId || 'id' + e.id))).size,
  histCredit: gb.data.Entry.filter((e) => e.date === TODAY && e.kind === 'credit').reduce((s, e) => s + e.amount, 0),
  histPaid: gb.data.Entry.filter((e) => e.date === TODAY && e.kind === 'payment').reduce((s, e) => s + e.amount, 0),
};
const gbFile = path.join(os.tmpdir(), 'p31-gb.json');
fs.writeFileSync(gbFile, JSON.stringify(gb));

const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
{
  let pid = Math.max(...cr.data.Pupil.map((p) => p.id)), aid = Math.max(...cr.data.Attendance.map((a) => a.id)),
    sid = Math.max(...cr.data.Score.map((s) => s.id)), subj = Math.max(...cr.data.Subject.map((s) => s.id));
  for (let i = 1; i <= NEW; i++) {
    const id = ++pid;
    cr.data.Pupil.push({ id, firstName: 'Gen', lastName: 'Cap' + pad3(i), gender: i % 2 ? 'female' : 'male' });
    cr.data.Attendance.push({ id: ++aid, pupil: id, date: TODAY, status: i % 4 === 0 ? 'absent' : 'present' });
    cr.data.Score.push({ id: ++sid, pupil: id, subject: cr.data.Subject[0].id, assessment: 'CA 1', score: 5 + (i % 15), maxScore: 20 });
  }
  for (let i = 1; i <= 55; i++) cr.data.Subject.push({ id: ++subj, name: 'Zed Extra Subject ' + pad3(i) });
}
const YEST = new Date(Date.now() - 864e5); const YESTISO = `${YEST.getFullYear()}-${p2(YEST.getMonth() + 1)}-${p2(YEST.getDate())}`;
const crYestPupils = new Set(cr.data.Attendance.filter((a) => a.date === YESTISO).map((a) => a.pupil));
let yAid = Math.max(...cr.data.Attendance.map((a) => a.id));
for (const p of cr.data.Pupil.filter((q) => q.lastName.startsWith('Cap')).slice(0, 3)) { if (!crYestPupils.has(p.id)) { cr.data.Attendance.push({ id: ++yAid, pupil: p.id, date: YESTISO, status: 'present' }); crYestPupils.add(p.id); } }
const crExpect = { attYest: crYestPupils.size,  attToday: new Set(cr.data.Attendance.filter((a) => a.date === TODAY).map((a) => a.pupil)).size, pupils: cr.data.Pupil.length, subjects: cr.data.Subject.length, scores: cr.data.Score.length, firstSubject: cr.data.Subject[0].name };
const crFile = path.join(os.tmpdir(), 'p31-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));

// ---- Harness (the part33 pattern) --------------------------------------------------------------------------------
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
async function open(ctx, app, seed, expected) {
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed);
  // Wait for the restore to finish: every record of the seed is in IndexedDB and the profile, which the
  // restore writes last, is stored. A reload before then would boot without the profile's term.
  const restored = ([name, n]) => new Promise((res) => {
    if (!localStorage.getItem(name + '-profile')) return res(false);
    const rq = indexedDB.open(name);
    rq.onsuccess = () => {
      const db = rq.result; const stores = [...db.objectStoreNames];
      if (!stores.length) { db.close(); return res(false); }
      const want = Object.entries(n); let ok = true, left = want.length; const tx = db.transaction(stores);
      for (const [st, k] of want) {
        if (!stores.includes(st)) { ok = false; if (--left === 0) { db.close(); res(false); } continue; }
        tx.objectStore(st).count().onsuccess = (e) => { if (e.target.result < k) ok = false; if (--left === 0) { db.close(); res(ok); } };
      }
    };
    rq.onerror = () => res(false);
  });
  let done = false;
  for (let i = 0; i < 120 && !done; i++) { await sleep(500); done = await page.evaluate(restored, [`skelekit-${app}`, expected]); }
  if (!done) throw new Error(`restore of ${app} did not finish`);
  await sleep(500);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(800);
  return page;
}
const click = async (page, sel) => { const ok = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); await sleep(350); return ok; };
const pivot = (page, id) => click(page, `.sk-home-pivot[data-view-target="${id}"]`);
const goHome = async (page) => {
  for (let i = 0; i < 8 && !(await page.locator('.sk-home').count()); i++) {
    const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
    if (!ok) break; await sleep(400);
  }
  await page.waitForSelector('.sk-home');
};
const count = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
const hScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const textsOf = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const digits = (s) => String(s).replace(/[^\d]/g, '');
const typeInto = async (page, sel, value) => { await page.evaluate(([s, v]) => { const i = document.querySelector(s); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, value]); await sleep(450); };
const chooseSortOption = async (page, scopeSel, notActive = true, labelRe = null) => {
  await page.evaluate(([s]) => { const sc = document.querySelector(s) || document; sc.querySelector('.sk-sort-button').click(); }, [scopeSel]);
  await sleep(200);
  const ok = await page.evaluate(([s, re]) => {
    const sc = document.querySelector(s) || document;
    const opts = [...sc.querySelectorAll('.sk-sort-option')];
    const pick = re ? opts.find((o) => new RegExp(re).test(o.textContent)) : opts.find((o) => !o.classList.contains('sk-sort-option--active'));
    if (!pick) return false; pick.click(); return true;
  }, [scopeSel, labelRe]);
  await sleep(450); return ok;
};
async function shot(page, name) { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

// ---- Shared helpers for the switch -------------------------------------------------------------------------------
const evalIn = (page, fn, arg) => page.evaluate(fn, arg);
const switchGeo = (page) => page.evaluate(() => {
  const sw = document.querySelector('#view .sk-section-switch');
  if (!sw) return null;
  const r = sw.getBoundingClientRect();
  const kids = [...sw.parentElement.children];
  const panes = [...document.querySelectorAll('#view .sk-section-pane')];
  const firstRow = document.querySelector('#view .sk-section-pane tbody tr, #view .sk-section-pane .balance-card');
  return {
    top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), vh: innerHeight, width: Math.round(r.width), vw: innerWidth,
    labels: [...sw.querySelectorAll('button')].map((b) => b.textContent.trim()),
    current: [...sw.querySelectorAll('button')].filter((b) => b.getAttribute('aria-current') === 'true').map((b) => b.textContent.trim()),
    heights: [...sw.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height)),
    halves: [...sw.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().width)),
    clipped: [...sw.querySelectorAll('button')].some((b) => b.scrollWidth > b.clientWidth + 1),
    aboveSections: panes.every((p) => kids.indexOf(sw) < kids.indexOf(p)),
    aboveRows: !firstRow || firstRow.getBoundingClientRect().top + scrollY > r.bottom + scrollY,
    noPrint: sw.classList.contains('sk-no-print'),
  };
});
const paneState = (page, sel) => page.evaluate((s) => {
  const p = document.querySelector(s);
  if (!p) return null;
  const cs = getComputedStyle(p); const r = p.getBoundingClientRect();
  return { hiddenAttr: p.hasAttribute('hidden'), display: cs.display, rendered: r.width > 0 && r.height > 0 };
}, sel);
const tapSwitch = async (page, label) => {
  const ok = await page.evaluate((l) => { const b = [...document.querySelectorAll('#view .sk-section-switch button')].find((x) => x.textContent.trim() === l); if (!b) return false; b.click(); return true; }, label);
  await sleep(500); return ok;
};
const scrollY = (page) => page.evaluate(() => Math.round(scrollY));
const inViewport = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 0; }, sel);
const headShot = async (page, name) => { await page.evaluate(() => scrollTo(0, 0)); await sleep(250); await shot(page, name); };

async function walk(page, spec, tag) {
  const t = `${tag} ${spec.name}`;
  const rowsN = () => count(page, spec.rows);
  const first = Math.min(50, spec.total);
  report('e', `${t}: 50 rows of ${spec.total} on first show, one "Show More", line "Showing ${first} of ${spec.total}"`,
    (await rowsN()) === first && (await count(page, spec.more)) === 1 && (await textsOf(page, spec.more))[0] === 'Show More' && (await textsOf(page, spec.count)).includes(`Showing ${first} of ${spec.total}`), `rendered ${await rowsN()}`);
  let shown = first, taps = 0, ok = true;
  while (shown < spec.total && taps < 30) {
    await page.evaluate((s) => document.querySelector(s).click(), spec.more); await sleep(350); taps++;
    const want = Math.min(shown + 50, spec.total); const got = await rowsN();
    if (got !== want) ok = false; shown = got;
    if (await hScroll(page)) { ok = false; report('h', `${t}: sideways scroll after tap ${taps}`, false); }
  }
  report('e', `${t}: each tap adds 50 until all ${spec.total} show (${taps} taps), control and line go`, ok && shown === spec.total && (await count(page, spec.more)) === 0 && !(await textsOf(page, spec.count)).some((x) => /^Showing/.test(x)), `shown ${shown}`);
}
const sortChange = async (page, paneSel) => {
  await page.evaluate((s) => document.querySelector(s + ' .sk-sort-button').click(), paneSel); await sleep(200);
  const ok = await page.evaluate((s) => { const o = [...document.querySelectorAll(s + ' .sk-sort-option')].find((x) => !x.classList.contains('sk-sort-option--active')); if (!o) return false; o.click(); return true; }, paneSel);
  await sleep(450); return ok;
};

// ---- GbeseBook: Who Owes Me --------------------------------------------------------------------------------------
async function runGb(vw, theme) {
  const tag = `GbeseBook ${theme} ${vw}px`;
  const fileTag = `gb-${theme}-${vw}`;
  const ctx = await makeContext(vw, theme, 'gbesebook');
  const page = await open(ctx, 'gbesebook', gbFile, Object.fromEntries(Object.entries(gb.data).map(([k, v]) => [k, v.length])));
  await pivot(page, 'owing'); await page.waitForSelector('#view .sk-section-switch'); await sleep(500);
  const OWE = '#view .sk-owing-pane', ADV = '#view .sk-advance-pane';
  const owingRows = `${OWE} .balance-card`, advRows = `${ADV} .sk-advance-card`;

  // a + g: the switch at the top; default view unchanged
  const g0 = await switchGeo(page);
  report('a', `${tag}: the switch offers Who Owes Me and Advance Payments, both showing at once`, !!g0 && g0.labels.join('|') === 'Who Owes Me|Advance Payments' && g0.halves.every((w) => w > 0) && !g0.clipped, JSON.stringify(g0 && g0.labels));
  report('a', `${tag}: the switch sits above both sections and above the first row, inside the first screen`, !!g0 && g0.aboveSections && g0.aboveRows && g0.bottom <= g0.vh, `top ${g0 && g0.top}, bottom ${g0 && g0.bottom}, viewport ${g0 && g0.vh}`);
  report('a', `${tag}: the two halves are equal and each at least 44px tall`, !!g0 && Math.abs(g0.halves[0] - g0.halves[1]) <= 2 && g0.heights.every((h) => h >= 44), `${g0 && g0.halves} / ${g0 && g0.heights}`);
  report('a', `${tag}: the page header is still Who Owes Me`, (await textsOf(page, '#view h1')).some((t) => t === 'Who Owes Me') || (await textsOf(page, '#view .sk-page-title, #view .sk-view-title')).some((t) => t === 'Who Owes Me'), (await textsOf(page, '#view h1, #view .sk-page-title, #view .sk-view-title')).join('|'));
  report('g', `${tag}: Who Owes Me is the current section by default`, !!g0 && g0.current.join() === 'Who Owes Me');
  const pOwe0 = await paneState(page, OWE), pAdv0 = await paneState(page, ADV);
  report('g', `${tag}: the debts show, the advances are hidden by default`, pOwe0.rendered && !pOwe0.hiddenAttr && pAdv0.hiddenAttr && pAdv0.display === 'none' && !pAdv0.rendered, JSON.stringify([pOwe0, pAdv0]));
  report('g', `${tag}: 50 debts of ${gbExpect.owing} show, the search keeps its placeholder`, (await count(page, owingRows)) === Math.min(50, gbExpect.owing) && (await page.evaluate(() => document.querySelector('.sk-owing-search').placeholder)) === 'Search who owes you…');
  // b: both totals above the switch, visible before switching
  const tot0 = await textsOf(page, '#view .sk-section-totals .sk-section-total');
  report('b', `${tag}: "Total owed" and "Total in advance" both read in full above the switch`, tot0.length === 2 && digits(tot0[0]).includes(String(gbExpect.outstanding)) && /Total owed/.test(tot0[0]) && /Total in advance/.test(tot0[1]) && digits(tot0[1]).includes(String(gbExpect.advances)), tot0.join(' | '));
  report('b', `${tag}: "Total in advance" is visible in the first screen before switching`, await inViewport(page, '#view .sk-section-totals .sk-section-total:nth-child(2)'));
  report('h', `${tag}: no sideways scroll on first show`, !(await hScroll(page)));
  await headShot(page, `owing-default-${fileTag}`);

  // e: debts section pages, sort resets
  await walk(page, { name: 'Who Owes Me', rows: owingRows, more: `${OWE} .sk-owing-more`, count: `${OWE} .sk-owing-count`, total: gbExpect.owing }, tag);

  // c: one tap, advances reachable, page returns to the top
  await page.evaluate(() => scrollTo(0, 400)); await sleep(300);
  const y0 = await scrollY(page);
  await tapSwitch(page, 'Advance Payments');
  const gA = await switchGeo(page); const pO = await paneState(page, OWE), pA = await paneState(page, ADV);
  report('c', `${tag}: one tap on Advance Payments makes it current`, gA.current.join() === 'Advance Payments');
  report('c', `${tag}: the advances show and the debts are hidden (attribute, display none, no layout)`, pA.rendered && !pA.hiddenAttr && pO.hiddenAttr && pO.display === 'none' && !pO.rendered, JSON.stringify([pA, pO]));
  report('c', `${tag}: the page returned to its top after the tap (from ${y0}px)`, y0 > 0 && (await scrollY(page)) === 0, `scrollY ${await scrollY(page)}`);
  const totA = await textsOf(page, '#view .sk-section-totals .sk-section-total');
  report('b', `${tag}: both totals still read in full on the advances view`, JSON.stringify(totA) === JSON.stringify(tot0), totA.join(' | '));
  report('h', `${tag}: no sideways scroll after switching`, !(await hScroll(page)));
  await shot(page, `owing-advances-${fileTag}`);
  report('f', `${tag}: the debts list kept its full shown count while hidden`, (await page.evaluate((s) => document.querySelectorAll(s).length, owingRows)) === gbExpect.owing);

  // d: advances search beyond the visible rows
  const before = await textsOf(page, advRows);
  report('d', `${tag}: Gen Cap072 is beyond the first 50 advances (not on screen yet)`, before.length === 50 && !before.some((t) => t.includes('Cap072')));
  report('d', `${tag}: the advances search has its own placeholder`, (await page.evaluate(() => document.querySelector('.sk-advance-search').placeholder)) === 'Search advance payments…');
  await typeInto(page, '.sk-advance-search', 'Cap072');
  const hit = await textsOf(page, advRows);
  report('d', `${tag}: the advances search finds Gen Cap072 beyond the first 50`, hit.length === 1 && hit[0].includes('Cap072'), hit.join('|'));
  const totS = await textsOf(page, '#view .sk-section-totals .sk-section-total');
  report('d', `${tag}: totals stay the full sums while the advances search narrows the view`, JSON.stringify(totS) === JSON.stringify(tot0));
  await shot(page, `owing-advances-search-${fileTag}`);
  // f: search text kept across a switch, and the debts search untouched
  await tapSwitch(page, 'Who Owes Me');
  report('f', `${tag}: switching to the debts leaves their search empty and the list at its shown count`, (await page.evaluate(() => document.querySelector('.sk-owing-search').value)) === '' && (await count(page, owingRows)) === gbExpect.owing);
  await tapSwitch(page, 'Advance Payments');
  report('f', `${tag}: the advances search text and its one result survived the round trip`, (await page.evaluate(() => document.querySelector('.sk-advance-search').value)) === 'Cap072' && (await count(page, advRows)) === 1);
  await typeInto(page, '.sk-advance-search', '');
  report('d', `${tag}: clearing the advances search returns that section to 50`, (await count(page, advRows)) === Math.min(50, gbExpect.ahead));

  // e: advances page, sort resets that section only
  await walk(page, { name: 'Advance Payments', rows: advRows, more: `${ADV} .sk-advance-more`, count: `${ADV} .sk-advance-count`, total: gbExpect.ahead }, tag);
  await sortChange(page, ADV);
  report('e', `${tag}: an advances sort change returns that section to 50`, (await count(page, advRows)) === Math.min(50, gbExpect.ahead));
  report('f', `${tag}: the advances sort choice shows as its own label`, /Sort by/i.test((await textsOf(page, `${ADV} .sk-sort-button`))[0] || ''), (await textsOf(page, `${ADV} .sk-sort-button`))[0]);
  const advSortLabel = (await textsOf(page, `${ADV} .sk-sort-button`))[0];
  await page.evaluate((s) => document.querySelector(s).click(), `${ADV} .sk-advance-more`); await sleep(350);
  const advShown = await count(page, advRows);
  await tapSwitch(page, 'Who Owes Me');
  report('f', `${tag}: the debts are still fully shown, untouched by the advances sort`, (await count(page, owingRows)) === gbExpect.owing);
  await sortChange(page, OWE);
  report('e', `${tag}: a debts sort change returns that section to 50`, (await count(page, owingRows)) === Math.min(50, gbExpect.owing));
  await tapSwitch(page, 'Advance Payments');
  report('f', `${tag}: the advances kept their sort choice and shown count (${advShown}) across switches`, (await textsOf(page, `${ADV} .sk-sort-button`))[0] === advSortLabel && (await count(page, advRows)) === advShown, advSortLabel);
  report('h', `${tag}: no sideways scroll after the whole sequence`, !(await hScroll(page)));

  // i: print
  await page.emulateMedia({ media: 'print' }); await sleep(400);
  const pr = await page.evaluate(() => {
    const sw = document.querySelector('#view .sk-section-switch');
    const vis = (e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; };
    return { switchPrints: vis(sw), advShows: vis(document.querySelector('.sk-advance-pane')), oweHidden: !vis(document.querySelector('.sk-owing-pane')) };
  });
  report('i', `${tag}: in print media the switch is gone, the section shown prints, the hidden one stays hidden`, !pr.switchPrints && pr.advShows && pr.oweHidden, JSON.stringify(pr));
  await page.emulateMedia({ media: 'screen' }); await sleep(300);
  report('i', `${tag}: the switch is back on screen after printing`, (await switchGeo(page)) !== null && (await page.evaluate(() => getComputedStyle(document.querySelector('#view .sk-section-switch')).display)) !== 'none');

  // Defaults hold on a fresh visit
  await goHome(page); await pivot(page, 'owing'); await page.waitForSelector('#view .sk-section-switch'); await sleep(400);
  const gF = await switchGeo(page);
  report('g', `${tag}: a fresh visit opens on Who Owes Me again, 50 debts`, gF.current.join() === 'Who Owes Me' && (await count(page, owingRows)) === Math.min(50, gbExpect.owing));
  await ctx.close();
}

// ---- ClassRegister: Summary --------------------------------------------------------------------------------------
async function runCr(vw, theme) {
  const tag = `ClassRegister ${theme} ${vw}px`;
  const fileTag = `cr-${theme}-${vw}`;
  const ctx = await makeContext(vw, theme, 'classregister');
  const page = await open(ctx, 'classregister', crFile, Object.fromEntries(Object.entries(cr.data).map(([k, v]) => [k, v.length])));
  await pivot(page, 'summary'); await page.waitForSelector('#view .sk-section-switch'); await page.waitForSelector('#view .sk-summary-class-pane tbody tr'); await sleep(600);
  const CLS = '#view .sk-summary-class-pane', ATT = '#view .sk-summary-attendance-pane';
  const classRows = `${CLS} tbody tr`, attRows = `${ATT} .report tbody tr`;

  const g0 = await switchGeo(page);
  report('a', `${tag}: the switch offers Class summary and Attendance summary, both showing at once`, !!g0 && g0.labels.join('|') === 'Class summary|Attendance summary' && g0.halves.every((w) => w > 0) && !g0.clipped, JSON.stringify(g0 && g0.labels));
  report('a', `${tag}: the switch sits above both sections and above the first row, inside the first screen`, !!g0 && g0.aboveSections && g0.aboveRows && g0.bottom <= g0.vh, `top ${g0 && g0.top}, bottom ${g0 && g0.bottom}, viewport ${g0 && g0.vh}`);
  report('a', `${tag}: the two halves are equal and each at least 44px tall`, !!g0 && Math.abs(g0.halves[0] - g0.halves[1]) <= 2 && g0.heights.every((h) => h >= 44), `${g0 && g0.halves} / ${g0 && g0.heights}`);
  const headBefore = await page.evaluate(() => { const h = [...document.querySelectorAll('#view h2')].find((x) => /Class summary — best average first/.test(x.textContent)); const sw = document.querySelector('#view .sk-section-switch'); return !!h && !!(h.compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING); });
  report('a', `${tag}: the class-summary heading stays above the switch`, headBefore);
  report('a', `${tag}: the page header is still Summary`, (await textsOf(page, '#view h1, #view .sk-page-title, #view .sk-view-title')).some((t) => t === 'Summary'), (await textsOf(page, '#view h1, #view .sk-page-title, #view .sk-view-title')).join('|'));
  report('g', `${tag}: Class summary is current by default; the class table shows, the attendance is hidden`, g0.current.join() === 'Class summary' && (await paneState(page, CLS)).rendered && (await paneState(page, ATT)).display === 'none' && !(await paneState(page, ATT)).rendered);
  report('g', `${tag}: 50 of ${crExpect.pupils} students show in the class table, best average first`, (await count(page, classRows)) === 50 && await page.evaluate((s) => { const v = [...document.querySelectorAll(s)].map((r) => parseFloat((r.lastElementChild.textContent.match(/[\d.]+/) || ['0'])[0])); return v.every((x, i) => i === 0 || x <= v[i - 1] + 1e-9); }, classRows));
  report('h', `${tag}: no sideways scroll on first show`, !(await hScroll(page)));
  await headShot(page, `summary-default-${fileTag}`);

  await walk(page, { name: 'Summary: class table', rows: classRows, more: `${CLS} .sk-list-more`, count: `${CLS} .sk-list-count`, total: crExpect.pupils }, tag);

  // c + j: one tap; the date control sits inside the attendance section
  await page.evaluate(() => scrollTo(0, 400)); await sleep(300);
  const y0 = await scrollY(page);
  await tapSwitch(page, 'Attendance summary');
  const pC = await paneState(page, CLS), pA = await paneState(page, ATT);
  report('c', `${tag}: one tap on Attendance summary makes it current, the class table is hidden`, (await switchGeo(page)).current.join() === 'Attendance summary' && pA.rendered && !pA.hiddenAttr && pC.hiddenAttr && pC.display === 'none' && !pC.rendered, JSON.stringify([pA, pC]));
  report('c', `${tag}: the page returned to its top after the tap (from ${y0}px)`, y0 > 0 && (await scrollY(page)) === 0, `scrollY ${await scrollY(page)}`);
  const dateGeo = await page.evaluate(() => {
    const d = document.querySelector('#summaryDate'); const att = document.querySelector('.sk-summary-attendance-pane'); const lab = document.querySelector('label[for="summaryDate"]');
    const r = d.getBoundingClientRect();
    return { inside: att.contains(d), count: document.querySelectorAll('#summaryDate').length, label: lab && lab.textContent.trim(), visible: r.width > 0 && r.height > 0, first: att.firstElementChild.contains(d), width: r.width };
  });
  report('j', `${tag}: the date control sits at the top of Attendance summary, labelled "Attendance for"`, dateGeo.inside && dateGeo.first && dateGeo.count === 1 && dateGeo.label === 'Attendance for' && dateGeo.visible, JSON.stringify(dateGeo));
  report('h', `${tag}: no sideways scroll on the attendance section`, !(await hScroll(page)));
  await shot(page, `summary-attendance-${fileTag}`);
  const todayRows = await count(page, attRows);
  report('j', `${tag}: today's attendance lists ${Math.min(50, crExpect.attToday)} of ${crExpect.attToday} marked students`, todayRows === Math.min(50, crExpect.attToday), `rows ${todayRows}`);
  const todayText = await page.evaluate((s) => document.querySelector(s).textContent, `${ATT} .report`);
  await page.evaluate((v) => { const d = document.querySelector('#summaryDate'); d.value = v; d.dispatchEvent(new Event('change', { bubbles: true })); }, YESTISO); await sleep(900);
  const yRows = await count(page, attRows);
  const yText = await page.evaluate((s) => document.querySelector(s).textContent, `${ATT} .report`);
  report('j', `${tag}: changing the date shows the other day: ${crExpect.attYest} marked students, a different list`, yRows === crExpect.attYest && yText !== todayText, `rows ${yRows}`);
  report('j', `${tag}: the date control is still inside its section after repainting`, await page.evaluate(() => document.querySelector('.sk-summary-attendance-pane').contains(document.querySelector('#summaryDate'))));
  await shot(page, `summary-attendance-other-day-${fileTag}`);
  await page.evaluate((v) => { const d = document.querySelector('#summaryDate'); d.value = v; d.dispatchEvent(new Event('change', { bubbles: true })); }, TODAY); await sleep(900);
  report('j', `${tag}: choosing today again returns the list to 50`, (await count(page, attRows)) === Math.min(50, crExpect.attToday));

  // e: the attendance list pages; f: shown counts survive switches
  await walk(page, { name: 'Summary: attendance list', rows: attRows, more: `${ATT} .report .sk-list-more`, count: `${ATT} .report .sk-list-count`, total: crExpect.attToday }, tag);
  await tapSwitch(page, 'Class summary');
  report('f', `${tag}: the class table kept its full shown count (${crExpect.pupils}) while hidden`, (await count(page, classRows)) === crExpect.pupils);
  report('h', `${tag}: no sideways scroll back on the class table`, !(await hScroll(page)));
  await tapSwitch(page, 'Attendance summary');
  report('f', `${tag}: the attendance list kept its full shown count (${crExpect.attToday}) across switches`, (await count(page, attRows)) === crExpect.attToday);
  await tapSwitch(page, 'Class summary');

  // i: print — the class-summary view, then the attendance view
  await page.emulateMedia({ media: 'print' }); await sleep(500);
  const pc = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; };
    const h = [...document.querySelectorAll('#view h2')].find((x) => /Class summary — best average first/.test(x.textContent));
    return { switchPrints: vis(document.querySelector('#view .sk-section-switch')), classShows: vis(document.querySelector('.sk-summary-class-pane')), attHidden: !vis(document.querySelector('.sk-summary-attendance-pane')), headingPrints: vis(h), rows: document.querySelectorAll('.sk-summary-class-pane tbody tr').length };
  });
  report('i', `${tag}: print (class summary): the switch is gone, the class table prints whole (${crExpect.pupils} rows), the heading prints, attendance stays hidden`, !pc.switchPrints && pc.classShows && pc.attHidden && pc.headingPrints && pc.rows === crExpect.pupils, JSON.stringify(pc));
  await page.emulateMedia({ media: 'screen' }); await sleep(400);
  await tapSwitch(page, 'Attendance summary');
  await page.emulateMedia({ media: 'print' }); await sleep(500);
  const pa = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; };
    const h = [...document.querySelectorAll('#view h2')].find((x) => /Class summary — best average first/.test(x.textContent));
    return { switchPrints: vis(document.querySelector('#view .sk-section-switch')), attShows: vis(document.querySelector('.sk-summary-attendance-pane')), classHidden: !vis(document.querySelector('.sk-summary-class-pane')), headingPrints: vis(h), dateControlPrints: vis(document.querySelector('#summaryDate')), rows: document.querySelectorAll('.sk-summary-attendance-pane .report tbody tr').length };
  });
  report('i', `${tag}: print (attendance summary): the switch, the class heading and the date control are gone; the list prints whole (${crExpect.attToday} rows)`, !pa.switchPrints && pa.attShows && pa.classHidden && !pa.headingPrints && !pa.dateControlPrints && pa.rows === crExpect.attToday, JSON.stringify(pa));
  await page.emulateMedia({ media: 'screen' }); await sleep(400);
  report('i', `${tag}: after printing the class heading is back on screen when Class summary shows`, await (async () => { await tapSwitch(page, 'Class summary'); return page.evaluate(() => { const h = [...document.querySelectorAll('#view h2')].find((x) => /Class summary — best average first/.test(x.textContent)); return getComputedStyle(h).display !== 'none' && !h.classList.contains('sk-no-print'); }); })());

  await goHome(page); await pivot(page, 'summary'); await page.waitForSelector('#view .sk-section-switch'); await sleep(500);
  report('g', `${tag}: a fresh visit opens on Class summary again, 50 students`, (await switchGeo(page)).current.join() === 'Class summary' && (await count(page, classRows)) === 50);
  await ctx.close();
}

for (const theme of THEMES) for (const vw of WIDTHS) { await runGb(vw, theme); await runCr(vw, theme); }
await browser.close(); server.close();

console.log('\nTally by check:'); for (const [k, v] of Object.entries(tally).sort()) console.log(`  ${k}: ${v.pass} pass, ${v.fail} fail`);
console.log(`\n${passed} passed, ${failed} failed`);

// ---- Evidence file -----------------------------------------------------------------------------------------------
const md = [];
md.push('# Section switch: browser evidence (5 Dec 2026)');
md.push('');
md.push('Generated by `proof/part31-section-switch.mjs`. Headless Chromium through the audit rig, working tree under test given by `AUDIT_REPO`.');
md.push(`Widths: ${WIDTHS.join(', ')} px. Themes: ${THEMES.join(', ')}. Both apps. Screenshots are in \`proof/part31-shots/\`.`);
md.push('');
md.push('## Seeds');
md.push('');
md.push(`- GbeseBook: the rig's rich seed plus ${NEW} generated customers (${gbExpect.customers} in all). ${gbExpect.owing} owe and ${gbExpect.ahead} are ahead. Outstanding ${gbExpect.outstanding}, advances ${gbExpect.advances}.`);
md.push(`- ClassRegister: the rig's rich seed plus ${NEW} generated students (${crExpect.pupils} in all), today's attendance saved for the generated students (${crExpect.attToday} marked today) and a second day (${YESTISO}) with ${crExpect.attYest} marked students.`);
md.push('');
md.push('## Result');
md.push('');
md.push(`${passed} checks passed, ${failed} failed.`);
md.push('');
md.push('| Check | Meaning | Pass | Fail |');
md.push('| --- | --- | --- | --- |');
const meaning = { a: 'the switch sits at the top, above both sections, both names showing, current marked', b: 'headline totals stay visible above the switch', c: 'one tap switches, the other pane is hidden, the page returns to its top', d: 'the advances search finds a name beyond the visible rows', e: 'each section pages 50 at a time and a sort change resets it', f: 'each section keeps its own search, sort and shown count across switches', g: 'default views unchanged', h: 'no sideways scroll', i: 'print: no switch, the section shown prints, the hidden one stays hidden', j: 'Summary: the date control sits in Attendance summary and changes the day shown' };
for (const [k, v] of Object.entries(tally).sort()) md.push(`| ${k} | ${meaning[k] || ''} | ${v.pass} | ${v.fail} |`);
md.push('');
md.push('## Every check');
md.push('');
md.push('| Result | Check | Name | Detail |');
md.push('| --- | --- | --- | --- |');
for (const r of log) md.push(`| ${r.ok ? 'pass' : 'FAIL'} | ${r.tag} | ${r.name.replace(/\|/g, '/')} | ${String(r.detail).replace(/\|/g, '/').replace(/\n/g, ' ')} |`);
md.push('');
fs.writeFileSync(EVIDENCE, md.join('\n'));
process.exit(failed ? 1 : 0);
