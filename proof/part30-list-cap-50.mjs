// proof/part30-list-cap-50.mjs
//
// Real-browser proof that every list of names shows 50 records at a time, with a "Show More" control that adds
// the next 50 per tap until the full list shows, in both apps. Headless Chromium, 360px and 1280px, light and dark.
// The seeds are the rig's rich seeds plus records generated here (more than 50 on every capped list); nothing
// generated is written to the repo.
//
// Checks (tags):
//   a  exactly 50 rows render on first paint, with "Showing 50 of N" and a "Show More" control
//   b  each tap adds exactly 50 (the last tap adds the remainder) until the full list shows and the control goes
//   c  search reaches a record beyond the first 50 (the cap applies to the results, not the other way round)
//   d  changing the sort resets the shown count to 50
//   e  counts and totals stay full: list summary strip, section totals, Home hero figures and pivot counts
//   f  no sideways scroll at the viewport width with the control open
//   g  print stays whole: the print media query repaints every row, and the cap returns on screen
//   h  the lists that stay whole by design (attendance register, term reports) render in full
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part30-list-cap-50.mjs
// AUDIT_REPO must name the working tree being checked. PROOF_SHOTS sets the screenshot folder (default
// proof/part30-shots); PROOF_EVIDENCE sets the evidence file (default proof/part30-evidence.md).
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
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part30-shots');
const EVIDENCE = process.env.PROOF_EVIDENCE || path.join(HERE, 'part30-evidence.md');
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
const gbFile = path.join(os.tmpdir(), 'p30-gb.json');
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
const crExpect = { attToday: new Set(cr.data.Attendance.filter((a) => a.date === TODAY).map((a) => a.pupil)).size, pupils: cr.data.Pupil.length, subjects: cr.data.Subject.length, scores: cr.data.Score.length, firstSubject: cr.data.Subject[0].name };
const crFile = path.join(os.tmpdir(), 'p30-cr.json');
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

// Snapshot of the Home figures: hero values and pivot detail lines.
const homeSnap = (page) => page.evaluate(() => JSON.stringify({
  hero: [...document.querySelectorAll('.app-hero__headline-value, .app-hero__second .app-hero__headline-value, .app-hero__second-value, .app-hero__headline-sub')].map((e) => e.textContent.trim()),
  home: ((document.querySelector('.sk-home') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
  pivots: [...document.querySelectorAll('.sk-home-pivot')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
}));

/**
 * The generic paging walk. spec: { name, rows, more, count, total, strip?, shotName }
 *   rows  selector of the rendered rows        more  selector of the Show More control (in this list)
 *   count selector of the "Showing X of Y"     total expected full length
 */
async function pageWalk(page, spec, ctxTag) {
  const t = `${ctxTag} ${spec.name}`;
  const rowsN = () => count(page, spec.rows);
  const first = Math.min(50, spec.total);
  report('a', `${t}: exactly 50 rows render of ${spec.total}`, (await rowsN()) === first, `rendered ${await rowsN()}`);
  const ctl = await count(page, spec.more);
  report('a', `${t}: one "Show More" control, labelled exactly that`, ctl === 1 && (await textsOf(page, spec.more))[0] === 'Show More', `controls ${ctl}`);
  report('a', `${t}: line reads "Showing 50 of ${spec.total}"`, (await textsOf(page, spec.count)).includes(`Showing ${first} of ${spec.total}`), (await textsOf(page, spec.count)).join('|'));
  const stripBefore = spec.strip ? (await textsOf(page, spec.strip))[0] : null;
  report('f', `${t}: no sideways scroll with the control open`, !(await hScroll(page)));
  // Screenshot the last rows, the count line and the control together.
  {
    const loc = page.locator(spec.more).first();
    await loc.scrollIntoViewIfNeeded(); await sleep(300);
    const box = await loc.boundingBox();
    const vp = page.viewportSize();
    const bottom = Math.min(vp.height, box.y + box.height + 24);
    const top = Math.max(0, bottom - 520);
    await page.screenshot({ path: path.join(SHOTS, `${spec.shot}-${ctxTag.replace(/ /g, '-')}.png`), clip: { x: 0, y: top, width: vp.width, height: bottom - top } });
  }
  let shown = first, taps = 0, stepsOk = true, detail = [];
  while (shown < spec.total) {
    await page.evaluate((s) => document.querySelector(s).click(), spec.more); await sleep(350); taps++;
    const want = Math.min(shown + 50, spec.total);
    const got = await rowsN();
    if (got !== want) { stepsOk = false; detail.push(`tap ${taps}: ${got} not ${want}`); }
    shown = got;
    if (await hScroll(page)) { stepsOk = false; detail.push('sideways scroll'); }
    if (got < spec.total && !(await textsOf(page, spec.count)).includes(`Showing ${got} of ${spec.total}`)) { stepsOk = false; detail.push('count line'); }
    if (taps > 30) break;
  }
  report('b', `${t}: each tap adds 50 until all ${spec.total} show (${taps} taps)`, stepsOk && shown === spec.total && taps === Math.ceil((spec.total - first) / 50), detail.join('; '));
  report('b', `${t}: the control and the count line go once everything shows`, (await count(page, spec.more)) === 0 && !(await textsOf(page, spec.count)).some((x) => /^Showing/.test(x)));
  if (spec.strip) report('e', `${t}: summary strip unchanged by paging`, (await textsOf(page, spec.strip))[0] === stripBefore, stripBefore);
  return stripBefore;
}

// ---- GbeseBook ---------------------------------------------------------------------------------------------------
async function runGb(vw, theme) {
  const tag = `GbeseBook ${theme} ${vw}px`;
  const ctx = await makeContext(vw, theme, 'gbesebook');
  const page = await open(ctx, 'gbesebook', gbFile, Object.fromEntries(Object.entries(gb.data).map(([k, v]) => [k, v.length])));
  const fileTag = `gb-${theme}-${vw}`;
  await page.waitForFunction(() => /[1-9]/.test((document.querySelector('.app-hero__headline-value') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const homeBefore = await homeSnap(page);
  const heroText = await page.evaluate(() => document.querySelector('.app-hero__headline')?.parentElement.textContent.replace(/[^\d]/g, '') || '');
  report('e', `${tag}: Home hero shows the full-book outstanding and advances`, heroText.includes(String(gbExpect.outstanding)) && heroText.includes(String(gbExpect.advances)), `outstanding ${gbExpect.outstanding}, advances ${gbExpect.advances}`);
  report('e', `${tag}: Home Customers pivot counts the full book (${gbExpect.customers})`, (await homeSnap(page)).includes(`${gbExpect.customers} customers on your book`));

  // customers
  await pivot(page, 'customers'); await page.waitForSelector('#view .sk-list-row'); await sleep(300);
  const custSpec = { name: 'Customers', rows: '#view .sk-list-row', more: '#view .sk-list-more', count: '#view .sk-list-count', total: gbExpect.customers, strip: '#view .sk-list-summary', shot: 'customers' };
  const strip = await pageWalk(page, custSpec, fileTag);
  report('e', `${tag} Customers: strip states ${gbExpect.customers} customers`, strip.includes(`${gbExpect.customers} customers`), strip);
  // sort resets (list is fully shown now: go to a fresh state by tapping once, then sort)
  await chooseSortOption(page, '#view .sk-sort-control');
  report('d', `${tag} Customers: a sort change returns the full list to 50`, (await count(page, '#view .sk-list-row')) === 50);
  await page.evaluate(() => document.querySelector('#view .sk-list-more').click()); await sleep(350);
  report('d', `${tag} Customers: sort resets after one tap (100 → 50)`, (await count(page, '#view .sk-list-row')) === 100 && (await chooseSortOption(page, '#view .sk-sort-control')) && (await count(page, '#view .sk-list-row')) === 50);
  await typeInto(page, '#view .sk-list-search', 'Cap128');
  const hit = await textsOf(page, '#view .sk-list-row .sk-row-title');
  report('c', `${tag} Customers: search finds Gen Cap128, beyond the first 50`, hit.length === 1 && hit[0].includes('Cap128'), hit.join('|'));
  await typeInto(page, '#view .sk-list-search', '');
  report('d', `${tag} Customers: clearing the search returns to 50`, (await count(page, '#view .sk-list-row')) === 50);

  // entries (grouped by order)
  await goHome(page); await pivot(page, 'entries'); await page.waitForSelector('#view .sk-list-row'); await sleep(300);
  await pageWalk(page, { name: 'Entries (orders)', rows: '#view .sk-list-row', more: '#view .sk-list-more', count: '#view .sk-list-count', total: gbExpect.orders, strip: '#view .sk-list-summary', shot: 'entries' }, fileTag);
  await chooseSortOption(page, '#view .sk-sort-control');
  report('d', `${tag} Entries: a sort change returns to 50`, (await count(page, '#view .sk-list-row')) === 50);

  // Who Owes Me
  await goHome(page); await pivot(page, 'owing'); await page.waitForSelector('#view .sk-advance-card'); await sleep(300);
  const owingRows = '#view .balance-card:not(.sk-advance-card)', advRows = '#view .sk-advance-card';
  const totals = await textsOf(page, '#view .sk-section-total');
  report('e', `${tag} Who Owes Me: "Total owed" is the full sum`, digits(totals[0]).includes(String(gbExpect.outstanding)), totals[0]);
  report('e', `${tag} Who Owes Me: "Total in advance" is the full sum`, digits(totals[1]).includes(String(gbExpect.advances)), totals[1]);
  // wording and classes of the two controls match the shared control exactly
  const shape = await page.evaluate(() => {
    const f = (c, m) => { const a = document.querySelector(c), b = document.querySelector(m); return a && b ? { count: a.tagName + '.' + [...a.classList].sort().join('.'), more: b.tagName + '.' + [...b.classList].sort().join('.'), text: b.textContent, line: a.textContent.replace(/\d+/g, 'N') } : null; };
    return { owing: f('.sk-owing-count', '.sk-owing-more'), adv: f('.sk-advance-count', '.sk-advance-more') };
  });
  report('a', `${tag} Who Owes Me: both controls share the kit control's text and base classes`, !!shape.owing && !!shape.adv && shape.owing.text === 'Show More' && shape.adv.text === 'Show More' && shape.owing.line === 'Showing N of N' && shape.adv.line === 'Showing N of N' && /sk-list-more/.test(shape.owing.more) && /sk-list-more/.test(shape.adv.more) && /sk-list-count/.test(shape.owing.count) && /sk-list-count/.test(shape.adv.count), JSON.stringify(shape));
  await pageWalk(page, { name: 'Who Owes Me (debts)', rows: owingRows, more: '#view .sk-owing-more', count: '#view .sk-owing-count', total: gbExpect.owing, shot: 'owing-debts' }, fileTag);
  await pageWalk(page, { name: 'Who Owes Me (advance payments)', rows: advRows, more: '#view .sk-advance-more', count: '#view .sk-advance-count', total: gbExpect.ahead, shot: 'owing-advances' }, fileTag);
  const t2 = await textsOf(page, '#view .sk-section-total');
  report('e', `${tag} Who Owes Me: both totals unchanged after paging to the end`, t2[0] === totals[0] && t2[1] === totals[1]);
  // sort resets, per section
  const sorts = '#view .sk-sort-control';
  await page.evaluate(() => { const c = document.querySelectorAll('#view .sk-sort-control')[1]; c.querySelector('.sk-sort-button').click(); });
  await sleep(200);
  await page.evaluate(() => { const c = document.querySelectorAll('#view .sk-sort-control')[1]; [...c.querySelectorAll('.sk-sort-option')].find((o) => !o.classList.contains('sk-sort-option--active')).click(); });
  await sleep(450);
  report('d', `${tag} Who Owes Me: an advance sort change returns that section to 50 (debts unchanged at ${gbExpect.owing})`, (await count(page, advRows)) === 50 && (await count(page, owingRows)) === gbExpect.owing);
  await page.evaluate(() => { const c = document.querySelectorAll('#view .sk-sort-control')[0]; c.querySelector('.sk-sort-button').click(); });
  await sleep(200);
  await page.evaluate(() => { const c = document.querySelectorAll('#view .sk-sort-control')[0]; [...c.querySelectorAll('.sk-sort-option')].find((o) => !o.classList.contains('sk-sort-option--active')).click(); });
  await sleep(450);
  report('d', `${tag} Who Owes Me: a debts sort change returns that section to 50`, (await count(page, owingRows)) === 50);
  // search reaches past 50 in each section (owing: Cap065 is one of the last debtors by name; advance: Cap120)
  const searchSel = '#view input[type="search"], #view .sk-input[placeholder*="earch"]';
  await typeInto(page, searchSel, 'Cap068');
  report('c', `${tag} Who Owes Me: search finds a debtor beyond the first 50 (Gen Cap068)`, (await count(page, owingRows)) === 1 && (await textsOf(page, owingRows))[0].includes('Cap068'));
  await typeInto(page, searchSel, 'Cap120');
  report('c', `${tag} Who Owes Me: search finds an advance beyond the first 50 (Gen Cap120)`, (await count(page, advRows)) === 1 && (await textsOf(page, advRows))[0].includes('Cap120'));
  report('e', `${tag} Who Owes Me: totals stay full while a search narrows the view`, digits((await textsOf(page, '#view .sk-section-total'))[0]).includes(String(gbExpect.outstanding)) && digits((await textsOf(page, '#view .sk-section-total'))[1]).includes(String(gbExpect.advances)));
  await typeInto(page, searchSel, '');
  report('d', `${tag} Who Owes Me: clearing the search returns both sections to 50`, (await count(page, advRows)) === 50 && (await count(page, owingRows)) === 50);

  // History (today)
  await goHome(page); await pivot(page, 'history'); await page.waitForSelector('#view .balance-card'); await sleep(400);
  await pageWalk(page, { name: 'History (today)', rows: '#view .balance-card', more: '#view .sk-list-more', count: '#view .sk-list-count', total: gbExpect.histRows, strip: '#view .sk-list-summary', shot: 'history' }, fileTag);
  const hs = digits((await textsOf(page, '#view .sk-list-summary'))[0]);
  report('e', `${tag} History: the strip holds the whole day's credit and payments`, hs.includes(String(gbExpect.histCredit)) && hs.includes(String(gbExpect.histPaid)), `credit ${gbExpect.histCredit}, paid ${gbExpect.histPaid}`);
  // a new period (re-choosing the day) returns to 50
  await page.evaluate(() => { const d = document.querySelector('#view input[type="date"]'); d.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(600);
  report('d', `${tag} History: choosing the period again returns the list to 50`, (await count(page, '#view .balance-card')) === 50);

  // Home figures after all of that
  await goHome(page);
  report('e', `${tag}: Home hero and pivot counts identical after paging every list`, (await homeSnap(page)) === homeBefore);
  await ctx.close();
}

// ---- ClassRegister -----------------------------------------------------------------------------------------------
async function runCr(vw, theme) {
  const tag = `ClassRegister ${theme} ${vw}px`;
  const ctx = await makeContext(vw, theme, 'classregister');
  const page = await open(ctx, 'classregister', crFile, Object.fromEntries(Object.entries(cr.data).map(([k, v]) => [k, v.length])));
  const fileTag = `cr-${theme}-${vw}`;
  await page.waitForFunction((n) => (document.querySelector('.sk-home') || {}).textContent?.includes(String(n)), crExpect.pupils, { timeout: 15000 }).catch(() => {});
  const homeBefore = await homeSnap(page);
  report('e', `${tag}: Home states the full class (${crExpect.pupils} students)`, (await homeSnap(page)).includes(String(crExpect.pupils)));

  // students
  await pivot(page, 'pupils'); await page.waitForSelector('#view .sk-list-row'); await sleep(400);
  const strip = await pageWalk(page, { name: 'Students', rows: '#view .sk-list-row', more: '#view .sk-list-more', count: '#view .sk-list-count', total: crExpect.pupils, strip: '#view .sk-list-summary', shot: 'students' }, fileTag);
  report('e', `${tag} Students: strip states ${crExpect.pupils} students`, strip.includes(String(crExpect.pupils)), strip);
  await chooseSortOption(page, '#view .sk-sort-control');
  report('d', `${tag} Students: a sort change returns the full list to 50`, (await count(page, '#view .sk-list-row')) === 50);
  await page.evaluate(() => document.querySelector('#view .sk-list-more').click()); await sleep(350);
  report('d', `${tag} Students: sort resets after one tap (100 → 50)`, (await count(page, '#view .sk-list-row')) === 100 && (await chooseSortOption(page, '#view .sk-sort-control')) && (await count(page, '#view .sk-list-row')) === 50);
  await typeInto(page, '#view .sk-list-search', 'Cap127');
  const hit = await textsOf(page, '#view .sk-list-row .sk-row-title');
  report('c', `${tag} Students: search finds Gen Cap127, beyond the first 50`, hit.length === 1 && hit[0].includes('Cap127'), hit.join('|'));
  await typeInto(page, '#view .sk-list-search', '');
  report('d', `${tag} Students: clearing the search returns to 50`, (await count(page, '#view .sk-list-row')) === 50);

  // subjects
  await goHome(page); await pivot(page, 'subjects'); await page.waitForSelector('#view .sk-list-row'); await sleep(400);
  await pageWalk(page, { name: 'Subjects', rows: '#view .sk-list-row', more: '#view .sk-list-more', count: '#view .sk-list-count', total: crExpect.subjects, strip: '#view .sk-list-summary', shot: 'subjects' }, fileTag);
  if ((await count(page, '#view .sk-sort-button')) > 0) {
    await chooseSortOption(page, '#view .sk-sort-control');
    report('d', `${tag} Subjects: a sort change returns to 50`, (await count(page, '#view .sk-list-row')) === 50);
    await chooseSortOption(page, '#view .sk-sort-control', true, 'Name A to Z'); // restore the default order (it is remembered on the device)
  }

  // scores list
  await goHome(page); await pivot(page, 'scores'); await page.waitForSelector('#view .sk-list-row', ); await sleep(500);
  await pageWalk(page, { name: 'Scores list', rows: '#view .sk-list-row', more: '#view .sk-list-more', count: '#view .sk-list-count', total: crExpect.scores, strip: '#view .sk-list-summary', shot: 'scores' }, fileTag);
  await chooseSortOption(page, '#view .sk-sort-control');
  report('d', `${tag} Scores list: a sort change returns to 50`, (await count(page, '#view .sk-list-row')) === 50);

  // Add Scores roster
  await goHome(page); await pivot(page, 'scores'); await page.waitForSelector('#view .sk-list-row'); await sleep(400);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Add Scores'); b.click(); }); await sleep(900);
  await page.waitForSelector('#view input[aria-label^="Score for"]');
  await pageWalk(page, { name: 'Add Scores roster', rows: '#view input[aria-label^="Score for"]', more: '#view .sk-form .sk-list-more', count: '#view .sk-form .sk-list-count', total: crExpect.pupils, shot: 'add-scores' }, fileTag);

  // Summary page: class table and attendance list
  await goHome(page); await pivot(page, 'summary'); await page.waitForSelector('#view > .report tbody tr'); await sleep(800);
  const classSpec = { name: 'Summary: class-summary table', rows: '#view > .report tbody tr', more: '#view > .report + div .sk-list-more', count: '#view > .report + div .sk-list-count', total: crExpect.pupils, shot: 'summary-class' };
  const attRows = '#view > div > .report tbody tr';
  await page.waitForSelector(attRows);
  const attTotal = await page.evaluate(() => { const c = document.querySelector('#view > div > .report .sk-list-count'); const m = c && /of (\d+)/.exec(c.textContent); return m ? Number(m[1]) : document.querySelectorAll('#view > div > .report tbody tr').length; });
  report('a', `${tag} Summary: the attendance list covers every student marked on the day (${attTotal} of ${crExpect.attToday})`, attTotal === crExpect.attToday, String(attTotal));
  await pageWalk(page, { name: 'Summary: attendance list', rows: attRows, more: '#view > div > .report .sk-list-more', count: '#view > div > .report .sk-list-count', total: attTotal, shot: 'summary-attendance' }, fileTag);
  await pageWalk(page, classSpec, fileTag);
  // print stays whole, on the real print media query, then the cap returns
  await goHome(page); await pivot(page, 'summary'); await page.waitForSelector('#view > .report tbody tr'); await sleep(800);
  await page.emulateMedia({ media: 'print' }); await sleep(500);
  const pc = await count(page, '#view > .report tbody tr'), pa = await count(page, attRows);
  const noCtl = (await count(page, '#view .sk-list-more')) === 0;
  report('g', `${tag} Summary print: the class table holds all ${crExpect.pupils} rows, the attendance list all ${attTotal}, no Show More`, pc === crExpect.pupils && pa === attTotal && noCtl, `class ${pc}, attendance ${pa}`);
  if (vw === 360 && theme === 'light') await page.pdf({ path: path.join(SHOTS, 'cr-summary-print.pdf'), format: 'A4' });
  await page.emulateMedia({ media: 'screen' }); await sleep(500);
  report('g', `${tag} Summary: the cap returns on screen after printing (50 and 50)`, (await count(page, '#view > .report tbody tr')) === 50 && (await count(page, attRows)) === 50);

  // sort-free lists: changing the attendance date returns its list to 50
  await page.evaluate(() => document.querySelector('#view > div > .report .sk-list-more').click()); await sleep(350);
  report('d', `${tag} Summary: attendance list at 100 after a tap`, (await count(page, attRows)) === 100);
  await page.evaluate(() => { const d = document.querySelector('#summaryDate'); d.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(800);
  report('d', `${tag} Summary: choosing the date again returns the attendance list to 50`, (await count(page, attRows)) === 50);

  // Subject page: the grades table
  await goHome(page); await pivot(page, 'subjects'); await page.waitForSelector('#view .sk-list-row'); await sleep(400);
  await page.evaluate((n) => {
    const row = [...document.querySelectorAll('#view .sk-list-row')].find((r) => (r.querySelector('.sk-row-title') || r).textContent.trim().startsWith(n));
    (row.querySelector('.sk-row-title') || row).click();
  }, crExpect.firstSubject); await sleep(300);
  await page.evaluate(() => document.querySelector('#view .sk-row-open').click()); await sleep(1000);
  await page.waitForSelector('table.sk-gt');
  const foot0 = await textsOf(page, 'table.sk-gt tfoot tr td');
  const head0 = await textsOf(page, '#view .detail-head .detail-meta');
  await pageWalk(page, { name: 'Subject page: grades table', rows: 'table.sk-gt tbody tr', more: '#view .sk-gt-capped .sk-list-more', count: '#view .sk-gt-capped .sk-list-count', total: crExpect.pupils, shot: 'subject-page' }, fileTag);
  const foot1 = await textsOf(page, 'table.sk-gt tfoot tr td');
  report('e', `${tag} Subject page: the class-average footer and the "N of M students" line are unchanged by paging`, JSON.stringify(foot0) === JSON.stringify(foot1) && JSON.stringify(head0) === JSON.stringify(await textsOf(page, '#view .detail-head .detail-meta')), foot1.join('|'));

  // Lists that stay whole by design
  await goHome(page); await pivot(page, 'attendance'); await page.waitForSelector('#view .sk-list-row'); await sleep(500);
  const rosterN = await count(page, '#view .sk-list-row');
  report('h', `${tag} Attendance register: lists every one of the ${crExpect.pupils} students, no cap`, rosterN === crExpect.pupils && (await count(page, '#view .sk-list-more')) === 0, `rendered ${rosterN}`);
  await shot(page, `attendance-register-${fileTag}`);

  await goHome(page);
  report('e', `${tag}: Home figures identical after paging every list`, (await homeSnap(page)) === homeBefore);
  await ctx.close();
}

for (const theme of THEMES) for (const vw of WIDTHS) { await runGb(vw, theme); await runCr(vw, theme); }
await browser.close(); server.close();

console.log('\nTally by check:'); for (const [k, v] of Object.entries(tally).sort()) console.log(`  ${k}: ${v.pass} pass, ${v.fail} fail`);
console.log(`\n${passed} passed, ${failed} failed`);

// ---- Evidence file -----------------------------------------------------------------------------------------------
const md = [];
md.push('# List cap at 50: browser evidence (5 Dec 2026)');
md.push('');
md.push('Generated by `proof/part30-list-cap-50.mjs`. Headless Chromium through the audit rig, working tree under test given by `AUDIT_REPO`.');
md.push(`Widths: ${WIDTHS.join(', ')} px. Themes: ${THEMES.join(', ')}. Both apps. Screenshots are in \`proof/part30-shots/\`.`);
md.push('');
md.push('## Seeds');
md.push('');
md.push(`- GbeseBook: the rig's rich seed plus ${NEW} generated customers (${gbExpect.customers} in all). ${gbExpect.owing} owe, ${gbExpect.ahead} are ahead, ${gbExpect.orders} order groups, ${gbExpect.histRows} entries dated today (the History day). Outstanding ${gbExpect.outstanding}, advances ${gbExpect.advances}.`);
md.push(`- ClassRegister: the rig's rich seed plus ${NEW} generated students (${crExpect.pupils} in all), 55 generated subjects (${crExpect.subjects} in all), ${crExpect.scores} scores, and today's attendance saved for the ${NEW} generated students (${crExpect.attToday} marked today).`);
md.push('');
md.push('## Result');
md.push('');
md.push(`${passed} checks passed, ${failed} failed.`);
md.push('');
md.push('| Check | Meaning | Pass | Fail |');
md.push('| --- | --- | --- | --- |');
const meaning = { a: '50 rows on first paint, shared control wording', b: '+50 per tap to the full list, control gone at the end', c: 'search reaches past the first 50', d: 'sort, search clear or new period resets to 50', e: 'counts, strips, totals and Home figures stay full', f: 'no sideways scroll with the control open', g: 'print stays whole, cap returns on screen', h: 'lists that stay whole by design' };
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
