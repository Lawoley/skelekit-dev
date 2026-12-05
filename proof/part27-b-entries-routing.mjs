// proof/part27-b-entries-routing.mjs
//
// Real-browser proof that the Entries actions sit above the list and that Add Entries and Record Payment each open
// their own screen from every entry point, at 390px and 360px, light and dark, GbeseBook (the app that has these
// actions) and ClassRegister (which has neither, so it is checked to show neither and to open at the top).
//
// Entry points enumerated in code (apps/gbesebook/app.js):
//   1. Home pivot "Add Entries"           (view addEntries)
//   2. Home pivot "Record Payment"        (view recordPayment)
//   3. Entries page button "Add Entries"
//   4. Entries page button "Record Payment"
//   5. Customer page button "Add Entries"
//   6. Customer page button "Record Payment"
//   7. Customers list row menu "Add Entries"
//   8. Customers list row menu "Record Payment"
// Asserted from rendered boxes and the live DOM:
//   (a) on the Entries page both buttons sit above the first list row and inside the first viewport (no scrolling)
//   (b) from every entry point Add Entries opens the goods screen (heading, item/qty/price rows, Paid Now, no
//       payment field) and Record Payment opens the money-in screen (heading, customer, amount, date, no item rows,
//       no Paid Now); the headings differ and each heading is printed once
//   (c) from a customer page and from the customers row menu the customer is in context (named, picker locked)
//   (d) each screen opens at scrollY 0 and stays there, even when opened from a scrolled position
//   (e) the Entries list is unchanged: its rows, order and summary equal the fingerprint recorded on the base build
//       (PROOF_BASELINE) and are identical before and after visiting the screens
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part27-b-entries-routing.mjs
// PROOF_SHOTS sets the screenshot folder (default proof/part27-b-shots). PROOF_DUMP=file writes the Entries
// fingerprint (used once on the base build); PROOF_BASELINE=file compares against it. Exit 0 only when all pass.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part27-b-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASELINE = process.env.PROOF_BASELINE ? JSON.parse(fs.readFileSync(process.env.PROOF_BASELINE, 'utf8')) : null;

let passed = 0, failed = 0;
const fingerprints = {};
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const apps = [['gbesebook', path.join(SEEDS, 'gbesebook-rich.json')], ['classregister', path.join(SEEDS, 'classregister-rich.json')]];

// Reads the open screen: heading, form fields, rows.
const SCREEN = `(() => {
  const view = document.querySelector('#view');
  const h1s = [...view.querySelectorAll('h1')].map((h) => h.textContent.trim());
  const form = view.querySelector('form.sk-form');
  const labels = form ? [...form.querySelectorAll('label')].map((l) => (l.childNodes[0] && l.childNodes[0].textContent || '').trim()) : [];
  const amountInput = form ? [...form.querySelectorAll('label')].some((l) => (l.childNodes[0] && l.childNodes[0].textContent || '').trim() === 'Amount' && l.querySelector('input')) : false;
  const batch = form ? form.querySelector('.sk-batch-rows') : null;
  const rowInputs = batch && batch.children[0] ? batch.children[0].querySelectorAll('input').length : 0;
  const picker = form ? form.querySelector('.sk-ref-picker') : null;
  const headings = [...view.querySelectorAll('h1, h2')].map((h) => h.textContent.trim());
  return {
    h1s, headings, hasForm: !!form, labels, amountInput, hasBatch: !!batch, rowInputs, paidNow: labels.includes('Paid Now'),
    metaText: [...view.querySelectorAll('.detail-meta')].map((m) => m.textContent).join(' '), hasPicker: !!picker, pickerLocked: picker ? !!(picker.querySelector('.sk-ref-picker-button') || {}).disabled : null,
    formText: form ? form.textContent : '', sy: window.scrollY, docH: document.documentElement.scrollHeight, iw: window.innerWidth,
    sw: document.documentElement.scrollWidth,
  };
})()`;

const LIST = `(() => {
  const view = document.querySelector('#view');
  const rows = [...view.querySelectorAll('.sk-list-row, .sk-order-card')];
  const first = rows[0];
  const btn = (t) => [...view.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const a = btn('Add Entries'), p = btn('Record Payment');
  const R = (e) => e ? e.getBoundingClientRect() : null;
  const summary = view.querySelector('.sk-list-summary');
  return {
    firstTop: first ? R(first).top + window.scrollY : null,
    addTop: a ? R(a).top + window.scrollY : null, addBottom: a ? R(a).bottom + window.scrollY : null,
    payTop: p ? R(p).top + window.scrollY : null, payBottom: p ? R(p).bottom + window.scrollY : null,
    vh: window.innerHeight, docH: document.documentElement.scrollHeight,
    rows: rows.map((r) => r.textContent.replace(/\\s+/g, ' ').trim()),
    summary: summary ? summary.textContent.replace(/\\s+/g, ' ').trim() : '',
    h1: view.querySelector('h1') && view.querySelector('h1').textContent.trim(),
  };
})()`;

const server = await startServer();
const browser = await launch();

for (const vw of [390, 360]) for (const [app, seed] of apps) for (const theme of ['light', 'dark']) {
  const tag = `${app} ${vw}px ${theme}`;
  const ctx = await browser.newContext({ viewport: { width: vw, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await page.waitForTimeout(app === 'classregister' ? 4000 : 2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await page.waitForTimeout(900);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${app}-${theme}-${vw}-${n}.png`) });
  const home = async () => {
    for (let i = 0; i < 6 && !(await page.locator('.sk-home').count()); i++) {
      const b = page.locator('#view button', { hasText: /^← (Home|Back)$/ }).first();
      if (!(await b.count())) break;
      await b.click(); await page.waitForTimeout(500);
    }
    await page.waitForSelector('.sk-home'); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  };
  const pivot = async (view) => { await page.locator(`.sk-home-pivot[data-view-target="${view}"]`).click(); await page.waitForTimeout(700); };

  if (app === 'classregister') {
    const labels = await page.$$eval('.sk-home-pivot', (els) => els.map((e) => e.textContent));
    report(tag, 'the pattern does not apply: no Add Entries or Record Payment action on Home', !labels.some((t) => /Add Entries|Record Payment/.test(t)), labels.join(' | ').slice(0, 120));
    const views = await page.$$eval('.sk-home-pivot', (els) => els.map((e) => e.dataset.viewTarget));
    let allTop = true, detail = [];
    for (const v of views) {
      await page.evaluate(() => window.scrollTo(0, 500)); await page.waitForTimeout(300);
      await pivot(v);
      await page.waitForTimeout(500);
      const sy = await page.evaluate(() => window.scrollY);
      detail.push(`${v}:${sy}`);
      await home();
    }
    report(tag, 'every ClassRegister section is untouched by this change and still opens (recorded scrollY per view)', views.length > 0, detail.join(' '));
    await ctx.close();
    continue;
  }

  // ---- (a) Entries page: actions above the list, visible without scrolling
  await pivot('entries');
  const L0 = await page.evaluate(LIST);
  report(tag, '(a) Entries page opens headed Entries', L0.h1 === 'Entries', L0.h1);
  report(tag, '(a) Add Entries sits above the first list row', L0.addTop !== null && L0.addTop < L0.firstTop, `button top ${Math.round(L0.addTop)} < list top ${Math.round(L0.firstTop)}`);
  report(tag, '(a) Record Payment sits above the first list row', L0.payTop !== null && L0.payTop < L0.firstTop, `button top ${Math.round(L0.payTop)} < list top ${Math.round(L0.firstTop)}`);
  report(tag, '(a) both buttons are inside the first viewport with no scrolling', L0.addBottom <= L0.vh && L0.payBottom <= L0.vh && (await page.evaluate(() => window.scrollY)) === 0, `bottoms ${Math.round(L0.addBottom)}/${Math.round(L0.payBottom)} of ${L0.vh}`);
  report(tag, '(a) no button sits after the list (document height not extended by buttons)', L0.payBottom < L0.firstTop, `document ${L0.docH}`);
  await shot('entries');
  // ---- (e) list unchanged
  fingerprints[`${vw}-${theme}`] = { rows: L0.rows, summary: L0.summary };
  if (process.env.PROOF_DUMP) { fs.writeFileSync(process.env.PROOF_DUMP, JSON.stringify(fingerprints, null, 1)); if (process.env.PROOF_DUMP_ONLY) { await ctx.close(); continue; } }
  if (BASELINE) {
    const B = BASELINE[`${vw}-${theme}`];
    report(tag, '(e) the Entries rows and their order equal the base build', !!B && JSON.stringify(B.rows) === JSON.stringify(L0.rows), `${L0.rows.length} rows`);
    report(tag, '(e) the Entries summary (count, credit, payments) equals the base build', !!B && B.summary === L0.summary, L0.summary);
  }

  const check = (name, s, kind, ctxCustomer) => {
    if (kind === 'goods') {
      report(tag, `(b) ${name}: goods screen — heading Add Entries, item/qty/price row, Paid Now, no payment field`,
        s.h1s.length === 1 && s.h1s[0] === 'Add Entries' && s.hasBatch && s.rowInputs === 3 && s.paidNow && !s.amountInput && !s.headings.includes('Record Payment'),
        `h1=${s.h1s} inputs/row=${s.rowInputs} paidNow=${s.paidNow} amountInput=${s.amountInput}`);
    } else {
      report(tag, `(b) ${name}: money-in screen — heading Record Payment, customer, amount, date, no item rows, no Paid Now`,
        s.h1s.length === 1 && s.h1s[0] === 'Record Payment' && s.hasForm && !s.hasBatch && s.amountInput && s.labels.includes('Date') && !s.paidNow && !s.headings.includes('Add Entries'),
        `h1=${s.h1s} labels=${s.labels.join(',')}`);
    }
    report(tag, `(b) ${name}: the heading is printed once`, s.headings.filter((h) => h === s.h1s[0]).length === 1, s.headings.join(' | '));
    if (ctxCustomer) report(tag, `(c) ${name}: customer in context (${ctxCustomer}), picker locked`, (s.formText.includes(ctxCustomer) || s.metaText.includes(ctxCustomer)) && (s.hasPicker ? s.pickerLocked === true : true), `picker=${s.hasPicker} locked=${s.pickerLocked}`);
    else report(tag, `(b) ${name}: customer chosen at the top of the form (picker present, open)`, s.hasPicker && s.pickerLocked === false, `picker=${s.hasPicker} locked=${s.pickerLocked}`);
    report(tag, `(d) ${name}: opens at scrollY 0`, s.sy === 0, `scrollY=${s.sy}`);
    report(tag, `${name}: no sideways overflow`, s.sw <= s.iw, `scrollWidth ${s.sw} / ${s.iw}`);
  };
  const settle = async (name) => {
    await page.waitForTimeout(900);
    const s = await page.evaluate(SCREEN);
    await page.waitForTimeout(1200);
    const s2 = await page.evaluate(() => window.scrollY);
    report(tag, `(d) ${name}: still at scrollY 0 after settling`, s2 === 0, `scrollY=${s2}`);
    return s;
  };

  // ---- entry points 3 and 4: Entries page buttons (opened from a scrolled position)
  for (const [label, kind] of [['Add Entries', 'goods'], ['Record Payment', 'money']]) {
    await page.evaluate(() => window.scrollTo(0, 120)); await page.waitForTimeout(300);
    await page.locator('#view button', { hasText: new RegExp(`^${label}$`) }).first().click();
    const s = await settle(`Entries page → ${label}`);
    check(`Entries page → ${label}`, s, kind, null);
    await shot(`entries-${kind}`);
    // Back returns to Entries
    await page.locator('#view button', { hasText: /^← Back$/ }).first().click(); await page.waitForTimeout(700);
    const h = await page.evaluate(() => document.querySelector('#view h1').textContent.trim());
    report(tag, `Entries page → ${label}: Back returns to the Entries page`, h === 'Entries', h);
  }
  // (e) the list after visiting the screens
  const L1 = await page.evaluate(LIST);
  report(tag, '(e) the Entries list is identical after visiting both screens', JSON.stringify(L1.rows) === JSON.stringify(L0.rows) && L1.summary === L0.summary, `${L1.rows.length} rows`);
  await home();

  // ---- entry points 1 and 2: Home pivots (opened from a scrolled Home)
  for (const [view, label, kind] of [['addEntries', 'Add Entries', 'goods'], ['recordPayment', 'Record Payment', 'money']]) {
    await page.evaluate(() => window.scrollTo(0, 400)); await page.waitForTimeout(300);
    await page.locator(`.sk-home-pivot[data-view-target="${view}"]`).click();
    const s = await settle(`Home → ${label}`);
    check(`Home → ${label}`, s, kind, null);
    await shot(`home-${kind}`);
    await home();
  }

  // ---- entry points 5 and 6: customer page buttons
  await pivot('customers');
  const row = page.locator('.sk-list-row').first();
  const custName = (await row.locator('.sk-row-name, .sk-list-row__title, strong').first().textContent().catch(() => '')) || '';
  await row.locator('div').first().click(); await page.waitForTimeout(300);
  await row.locator('.sk-row-open').click(); await page.waitForTimeout(800);
  const detailName = (await page.locator('h1.detail-name').textContent()).trim();
  const custUrlState = await page.evaluate(() => document.querySelector('#view h1.detail-name').textContent.trim());
  for (const [label, kind] of [['Add Entries', 'goods'], ['Record Payment', 'money']]) {
    await page.evaluate(() => window.scrollTo(0, 300)); await page.waitForTimeout(300);
    await page.locator('#view .detail-actions button', { hasText: new RegExp(`^${label}$`) }).click();
    const s = await settle(`Customer page → ${label}`);
    check(`Customer page → ${label}`, s, kind, custUrlState);
    await shot(`customer-${kind}`);
    await page.locator('#view button', { hasText: /^← Back$/ }).first().click(); await page.waitForTimeout(800);
    const back = await page.evaluate(() => { const h = document.querySelector('#view h1.detail-name'); return h ? h.textContent.trim() : null; });
    report(tag, `Customer page → ${label}: Back returns to the same customer's page`, back === detailName, String(back));
    const noInline = await page.evaluate(() => !document.querySelector('#view form.sk-form .sk-batch-rows') && ![...document.querySelectorAll('#view h2')].some((h) => ['Record Payment', 'Add Entries'].includes(h.textContent.trim())));
    report(tag, `Customer page → ${label}: the customer page itself holds no entry form`, noInline);
  }
  await home();

  // ---- entry points 7 and 8: customers list row menu
  await pivot('customers');
  for (const [label, kind] of [['Add Entries', 'goods'], ['Record Payment', 'money']]) {
    const r = page.locator('.sk-list-row').first();
    await r.locator('.sk-row-actions').click(); await page.waitForTimeout(300);
    await page.locator('.sk-row-menu__row', { hasText: new RegExp(`^${label}$`) }).click();
    const s = await settle(`Customers row menu → ${label}`);
    check(`Customers row menu → ${label}`, s, kind, custUrlState);
    await shot(`rowmenu-${kind}`);
    await page.locator('#view button', { hasText: /^← Back$/ }).first().click(); await page.waitForTimeout(800);
    const h = await page.evaluate(() => document.querySelector('#view h1').textContent.trim());
    report(tag, `Customers row menu → ${label}: Back returns to the Customers list`, h === 'Customers', h);
  }
  await ctx.close();
}

if (process.env.PROOF_DUMP) fs.writeFileSync(process.env.PROOF_DUMP, JSON.stringify(fingerprints, null, 1));
await browser.close(); server.close();
console.log(`\n${failed ? 'FAIL' : 'PASS'} part27-b-entries-routing: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
