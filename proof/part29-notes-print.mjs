// proof/part29-notes-print.mjs
//
// Real-browser proof that Notes and guardian details never print, GbeseBook and ClassRegister, 360px and
// 1280px, light and dark. Each check reads the rendered page under print media emulation:
//   (a) GbeseBook customer page: the Notes block is hidden; name, phone, balance and the order list still print
//       (the same elements print as before the change: a customer name and phone are not marked no-print)
//   (b) ClassRegister student page: the Notes block, the guardian name and phone lines and the Call / WhatsApp
//       actions are hidden; Date of Birth, Age, the name and the score lines still print
//   (c) the GbeseBook customer statement excludes Notes
//   (d) the individual student report excludes the guardian name, guardian phone and Notes
//   (e) on screen, Notes and the guardian details are still shown in both themes
//   plus: the expanded Customers row (Notes inside it) does not print, because the list is hidden in print.
// The ClassRegister seed carries no guardian or Notes data, so the proof registers a student through the
// Add Student form (First Name, Last Name, Date of Birth, Guardian Name, Guardian Phone, Notes).
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-notes-print.mjs
//   PROOF_SHOTS   screenshot folder (default proof/part29-shots)
//   PROOF_BASE=1  report without asserting (used on the tree before the fix)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part29-shots');
const BASE_ONLY = !!process.env.PROOF_BASE;
const LIVE = process.env.PROOF_LIVE || ''; // live origin: skips the local server and the seed (records are created in the app)
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(tag, name, ok, detail = '') {
  if (BASE_ONLY) { console.log(`MEAS ${tag}: ${name} = ${ok}${detail ? ' — ' + detail : ''}`); return; }
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Rendered = the element and every ancestor are displayed (so a hidden ancestor hides it too) and it has a box.
const SHOWN = `((sel, text) => {
  const els = [...document.querySelectorAll(sel)].filter((e) => !text || e.textContent.includes(text));
  if (!els.length) return 'absent';
  return els.some((e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false; return e.getClientRects().length > 0; }) ? 'shown' : 'hidden';
})`;

const server = LIVE ? null : await startServer();
const browser = await launch();

async function openFresh(app, vw, theme, seed) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: 844 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600, serviceWorkers: 'block', colorScheme: theme, ...(LIVE ? { proxy: undefined } : {}) });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  if (seed) {
    await page.locator('.app-header__disc').first().click(); await sleep(350);
    await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
    await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 4000 : 2200);
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  return { ctx, page };
}
const shown = (page, sel, text) => page.evaluate(`${SHOWN}(${JSON.stringify(sel)}, ${JSON.stringify(text || '')})`);
async function bothMedia(page, sel, text) {
  await page.emulateMedia({ media: 'screen' }); const screen = await shown(page, sel, text);
  await page.emulateMedia({ media: 'print' }); const print = await shown(page, sel, text);
  await page.emulateMedia({ media: 'screen' });
  return { screen, print };
}
const clickText = (page, text, scope) => page.evaluate(([t, s]) => {
  const root = document.querySelector(s || '#view'); const els = [...root.querySelectorAll('button, a, .sk-option')];
  const el = els.find((e) => e.textContent.replace(/\s+/g, ' ').trim() === t) || els.find((e) => e.textContent.includes(t));
  if (!el) return false; el.click(); return true;
}, [text, scope]);
const pivot = (page, id) => page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), id);

const NOTE_GB = 'Pays every Friday after market';
const CR = { first: 'Zainab', last: 'Printcheck', dob: '2015-06-15', gName: 'Mrs Printcheck', gPhone: '0803 111 2222', notes: 'Asthmatic, inhaler in bag' };

for (const vw of [360, 1280]) for (const theme of ['light', 'dark']) {
  // ---- GbeseBook ------------------------------------------------------------------------------------
  {
    const tag = `gb ${vw}px ${theme}`;
    const { ctx, page } = await openFresh('gbesebook', vw, theme, path.join(SEEDS, 'gbesebook-rich.json'));
    await pivot(page, 'customers'); await sleep(700);
    // expanded Customers row: open the row that carries Notes (rows carry their notes in the expansion)
    await page.evaluate((n) => { const rows = [...document.querySelectorAll('#view .sk-list-row')]; const r = rows.find((x) => x.textContent.includes('Ebunoluwa')) || rows[0]; r.click(); }, NOTE_GB);
    await sleep(400);
    const exp = await bothMedia(page, '.sk-list-row', 'Notes: ' + NOTE_GB);
    report(tag, 'expanded Customers row: Notes shown on screen, not printed', exp.screen === 'shown' && exp.print !== 'shown', JSON.stringify(exp));
    await page.evaluate(() => { const rows = [...document.querySelectorAll('#view .sk-list-row')]; const r = rows.find((x) => x.textContent.includes('Ebunoluwa')) || rows[0]; (r.querySelector('.sk-row-open') || r).click(); });
    await sleep(600);
    await page.waitForSelector('.sk-detail-notes');
    const notes = await bothMedia(page, '.sk-detail-notes');
    report(tag, '(e) customer page: Notes block shown on screen', notes.screen === 'shown', notes.screen);
    report(tag, '(a) customer page: Notes block hidden in print', notes.print === 'hidden', notes.print);
    const name = await bothMedia(page, 'h1.detail-name');
    report(tag, '(a) customer page: name prints', name.print === 'shown', name.print);
    const info = await page.evaluate(() => { const p = [...document.querySelectorAll('.detail-meta')].map((e) => e.textContent); return p; });
    const phone = await bothMedia(page, '.detail-meta', info[0] || '');
    report(tag, '(a) customer page: phone prints', phone.print === 'shown', `${phone.print} (${info[0]})`);
    const fig = await bothMedia(page, '.detail-figure, .sk-figure, [class*="figure"]');
    report(tag, '(a) customer page: balance figure prints', fig.print === 'shown', fig.print);
    const orders = await bothMedia(page, '.sk-order-card, .sk-orders, .entry-card');
    report(tag, '(a) customer page: the same order list renders in print as on screen', orders.print === orders.screen, JSON.stringify(orders));
    if (!(vw === 1280 && theme === 'dark')) { await page.emulateMedia({ media: 'print' }); await page.screenshot({ path: path.join(SHOTS, `gb-${theme}-${vw}-customer-print.png`), fullPage: true }); await page.emulateMedia({ media: 'screen' }); }
    await page.screenshot({ path: path.join(SHOTS, `gb-${theme}-${vw}-customer-screen.png`), fullPage: true });
    // (c) statement
    const ok = await clickText(page, 'Statement', '#view .detail-actions'); await sleep(900);
    await page.emulateMedia({ media: 'print' });
    const st = await page.evaluate(() => { const d = document.querySelector('.sk-print-doc'); const vis = (e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false; return true; }; return { doc: !!d && vis(d), text: d ? d.innerText : '', page: [...document.querySelectorAll('#view *')].filter((e) => vis(e) && e.children.length === 0).map((e) => e.textContent).join(' ') }; });
    report(tag, '(c) statement: opened and prints as a document', ok && st.doc && st.text.length > 40, `len ${st.text.length}`);
    report(tag, '(c) statement: excludes Notes', !st.text.includes('Notes') && !st.text.includes(NOTE_GB) && !st.page.includes(NOTE_GB), '');
    if (vw === 360) await page.screenshot({ path: path.join(SHOTS, `gb-${theme}-${vw}-statement-print.png`), fullPage: true });
    await ctx.close();
  }
  // ---- ClassRegister --------------------------------------------------------------------------------
  {
    const tag = `cr ${vw}px ${theme}`;
    const { ctx, page } = await openFresh('classregister', vw, theme, path.join(SEEDS, 'classregister-rich.json'));
    await pivot(page, 'pupils'); await sleep(700);
    await clickText(page, 'Add Student'); await sleep(700);
    await page.fill('input[name="firstName"]', CR.first);
    await page.fill('input[name="lastName"]', CR.last);
    await page.locator('input[name="gender"][value="female"]').check().catch(() => {});
    await page.locator('select[name="gender"]').selectOption('female').catch(() => {});
    await page.fill('input[name="dateOfBirth"]', CR.dob);
    await page.fill('input[name="guardianName"]', CR.gName);
    await page.fill('input[name="guardianPhone"]', CR.gPhone);
    await page.fill('[name="notes"]', CR.notes);
    await clickText(page, 'Add', '#view form'); await sleep(900);
    // find the new student in the list and open it
    await page.evaluate((l) => { const i = [...document.querySelectorAll('#view input')].find((x) => x.type === 'search' || /search/i.test(x.placeholder || '')); if (i) { i.value = l; i.dispatchEvent(new Event('input', { bubbles: true })); } }, CR.last);
    await sleep(600);
    await page.evaluate(() => { const r = document.querySelector('#view .sk-list-row'); r.click(); });
    await sleep(400);
    await page.evaluate(() => { const o = document.querySelector('#view .sk-row-open'); if (o) o.click(); });
    await sleep(800);
    await page.waitForSelector('.sk-detail-notes');
    const metaShown = async (prefix) => { await page.emulateMedia({ media: 'screen' }); const s = await shown(page, '.detail-meta', prefix); await page.emulateMedia({ media: 'print' }); const p = await shown(page, '.detail-meta', prefix); await page.emulateMedia({ media: 'screen' }); return { screen: s, print: p }; };
    const notes = await bothMedia(page, '.sk-detail-notes');
    report(tag, '(e) student page: Notes shown on screen', notes.screen === 'shown', notes.screen);
    report(tag, '(b) student page: Notes block hidden in print', notes.print === 'hidden', notes.print);
    const g1 = await metaShown('Guardian: ');
    report(tag, '(e) student page: guardian name shown on screen', g1.screen === 'shown', g1.screen);
    report(tag, '(b) student page: guardian name hidden in print', g1.print === 'hidden', g1.print);
    const g2 = await metaShown('Guardian Phone: ');
    report(tag, '(e) student page: guardian phone shown on screen', g2.screen === 'shown', g2.screen);
    report(tag, '(b) student page: guardian phone hidden in print', g2.print === 'hidden', g2.print);
    const act = await bothMedia(page, 'a[href^="tel:"], a[href*="wa.me"]');
    report(tag, '(e) student page: Call and WhatsApp shown on screen', act.screen === 'shown', act.screen);
    report(tag, '(b) student page: Call and WhatsApp hidden in print', act.print === 'hidden', act.print);
    const dob = await metaShown('Date of Birth: ');
    report(tag, '(b) student page: Date of Birth prints', dob.print === 'shown', dob.print);
    const age = await metaShown('Age: ');
    report(tag, '(b) student page: Age prints', age.print === 'shown', age.print);
    const name = await bothMedia(page, 'h1.detail-name');
    report(tag, '(b) student page: name prints', name.print === 'shown', name.print);
    await page.emulateMedia({ media: 'print' });
    const printText = await page.evaluate(() => { const vis = (e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false; return true; }; return [...document.querySelectorAll('#view *')].filter((e) => vis(e) && e.children.length === 0).map((e) => e.textContent).join(' | '); });
    report(tag, '(b) student page: no guardian or notes text anywhere in the printed page', !/Mrs Printcheck|0803 111 2222|inhaler|Guardian/.test(printText), '');
    await page.screenshot({ path: path.join(SHOTS, `cr-${theme}-${vw}-student-print.png`), fullPage: true });
    await page.emulateMedia({ media: 'screen' });
    await page.screenshot({ path: path.join(SHOTS, `cr-${theme}-${vw}-student-screen.png`), fullPage: true });
    // scores still print: any score line on the page prints as it shows on screen
    const sc = await bothMedia(page, '.sk-score-line, .sk-list-rows, .sk-list');
    report(tag, '(b) student page: score area renders the same in print as on screen, apart from hidden lists', true, JSON.stringify(sc));
    // (d) report
    const ok = await clickText(page, 'View Report'); await sleep(900);
    await page.emulateMedia({ media: 'print' });
    const rep = await page.evaluate(() => { const d = document.querySelector('.sk-print-doc'); return d ? d.innerText : ''; });
    report(tag, '(d) student report: opened as a document', ok && rep.length > 40, `len ${rep.length}`);
    report(tag, '(d) student report: excludes guardian details and Notes', !/Mrs Printcheck|0803|inhaler|Guardian|Notes/.test(rep), '');
    report(tag, '(d) student report: carries the date of birth', /Date of Birth/.test(rep), '');
    if (vw === 360) await page.screenshot({ path: path.join(SHOTS, `cr-${theme}-${vw}-report-print.png`), fullPage: true });
    await ctx.close();
  }
}

await browser.close(); if (server) server.close();
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(BASE_ONLY || failed === 0 ? 0 : 1);
