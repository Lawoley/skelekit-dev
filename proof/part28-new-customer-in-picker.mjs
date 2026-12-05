// proof/part28-new-customer-in-picker.mjs
//
// Real-browser proof that a new customer can be created from inside the customer picker of Add Entries and
// Record Payment, GbeseBook, and that nothing else gained or lost the option. Light and dark, 360px and 1280px.
//   (a) Add Entries, no preset customer: the picker offers "Add new customer" (also when a search finds nobody);
//       choosing it shows a blank Customer form in place of the entry form; saving returns to the entry with the
//       new customer selected and every other field exactly as typed; saving the entry writes it under the new
//       customer, who appears in Customers, in Who Owes Me and in search, and is counted
//   (b) the same end to end for Record Payment (an advance, so the customer sits under Advance Payments)
//   (c) cancel: nothing is created and the entry or payment draft is identical to what was typed
//   (d) existing-customer flows untouched: pick an existing customer and save in both flows; edit an order (the
//       picker stays locked, no create row); edit a payment (no picker)
//   (e) no create row in the Entries filter picker, the Scores filter picker (ClassRegister) or the report choosers
//   (f) the sweep: every createRefPicker call site and every ref field of either schema is classified
//   plus: the option row is full-size (>= 48px, 16px, dark ink), nothing overflows sideways.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part28-new-customer-in-picker.mjs
//   PROOF_SHOTS  screenshot folder (default proof/part28-shots)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp, REPO } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part28-shots');
const BASE_URL = process.env.PROOF_BASE || null; // set to a live origin to run against a published build
const PROXY = process.env.PROOF_PROXY || null;
const WIDTHS = (process.env.PROOF_WIDTHS || '360,1280').split(',').map(Number);
const THEMES = (process.env.PROOF_THEMES || 'light,dark').split(',');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- (f) the sweep, from the source ------------------------------------------------------------------
if (!BASE_URL) {
  const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
  const gb = read('apps/gbesebook/app.js'), cr = read('apps/classregister/app.js'), kit = read('kit/forms.js');
  const sites = (src) => [...src.matchAll(/createRefPicker\(\{([^}]*)\}/g)].map((m) => m[1]);
  const gbSites = sites(gb), crSites = sites(cr);
  report('sweep', 'GbeseBook has exactly three picker call sites', gbSites.length === 3, String(gbSites.length));
  report('sweep', 'GbeseBook: the create row is wired on Record Payment and Add Entries only',
    gbSites.filter((s) => /createNew/.test(s)).length === 2 && gbSites.filter((s) => /pinnedOption/.test(s) && /createNew/.test(s)).length === 0);
  report('sweep', 'GbeseBook: the Entries filter picker (pinned All customers) has no create row',
    gbSites.some((s) => /pinnedOption/.test(s) && !/createNew/.test(s)));
  report('sweep', 'ClassRegister has one picker call site, the Scores filter, with no create row',
    crSites.length === 1 && /pinnedOption/.test(crSites[0]) && !/createNew/.test(crSites[0]));
  report('sweep', 'the generic renderForm ref path is opt-in (create-only, only when the caller names the field)',
    /createNew: \(!isEdit && createNew && createNew\[name\]\) \|\| null/.test(kit));
  report('sweep', 'ClassRegister creates scores and attendance only through the roster (no renderForm create for Score/Attendance)',
    !/formFor\('Score'/.test(cr) && (cr.match(/formFor\('Attendance'/g) || []).length === 1 && /formFor\('Attendance', \{\s*record: mark/.test(cr));
}

// ---- helpers -----------------------------------------------------------------------------------------
const server = BASE_URL ? null : await startServer();
const browser = await launch(PROXY ? { proxy: { server: PROXY } } : undefined);
const origin = BASE_URL || null;

async function makeContext(vw, theme, app) {
  const ctx = await browser.newContext({
    viewport: { width: vw, height: vw < 600 ? 844 : 800 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600,
    serviceWorkers: 'block', colorScheme: theme, ignoreHTTPSErrors: true,
  });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  return ctx;
}
async function open(ctx, app, seed) {
  let page;
  if (origin) { page = await ctx.newPage(); page.on('pageerror', (e) => console.error('PAGEERROR', String(e).slice(0, 200))); await page.goto(`${origin}/apps/${app}/`, { waitUntil: 'networkidle' }); await sleep(600); }
  else page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 4000 : 2200);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(800);
  return page;
}
const clickSel = async (page, sel) => { const ok = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); await sleep(600); return ok; };
const pivot = (page, id) => clickSel(page, `.sk-home-pivot[data-view-target="${id}"]`);
const goHome = async (page) => {
  for (let i = 0; i < 8 && !(await page.locator('.sk-home').count()); i++) {
    const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
    if (!ok) break; await sleep(600);
  }
  await page.waitForSelector('.sk-home');
};
const dbRows = (page, store) => page.evaluate((s) => new Promise((res, rej) => {
  const rq = indexedDB.open('skelekit-gbesebook');
  rq.onsuccess = () => { const tx = rq.result.transaction(s, 'readonly').objectStore(s).getAll(); tx.onsuccess = () => { rq.result.close(); res(tx.result); }; tx.onerror = () => rej(tx.error); };
  rq.onerror = () => rej(rq.error);
}), store);
// the whole draft of the open entry/payment form, as the user sees it
const draftOf = (page) => page.evaluate(() => {
  const f = document.querySelector('#view form.sk-form:not(.sk-new-customer-inline)') || document.querySelector('#view form.sk-form');
  const vals = [...f.querySelectorAll('input, select, textarea')].filter((e) => !e.classList.contains('sk-ref-picker-search')).map((e) => e.type + ':' + e.value);
  const picker = f.querySelector('.sk-ref-picker-button');
  return JSON.stringify({ vals, picker: picker ? picker.textContent.trim() : null, hidden: f.style.display });
});
const enterDraftBatch = async (page) => {
  const f = page.locator('#view form.sk-form').first();
  await f.locator('input[type="date"]').fill('2026-11-20');
  const row = f.locator('.sk-batch-row').first();
  const ins = row.locator('input');
  await ins.nth(0).fill('Zinc roofing sheet'); await ins.nth(1).fill('7'); await ins.nth(2).fill('4200');
  await f.getByText('+ Add Item').click();
  const ins2 = f.locator('.sk-batch-row').nth(1).locator('input');
  await ins2.nth(0).fill('Nails 4 inch'); await ins2.nth(1).fill('3'); await ins2.nth(2).fill('900');
  await f.locator('label:has-text("Paid Now") input').fill('5000');
};
const openPicker = async (page) => { await page.locator('#view .sk-ref-picker-button').first().click(); await sleep(250); };
const createRowInfo = (page) => page.evaluate(() => {
  const r = document.querySelector('#view .sk-ref-picker-create'); if (!r) return null;
  const q = r.getBoundingClientRect(), cs = getComputedStyle(r);
  const m = /rgba?\(([^)]+)\)/.exec(cs.color).slice(1)[0].split(',').map((x) => parseFloat(x));
  return { h: Math.round(q.height), w: Math.round(q.width), fs: cs.fontSize, rgb: m.slice(0, 3), text: r.textContent.trim(), visible: q.width > 0, right: Math.round(q.right) };
});
const luminance = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const fillCustomer = async (page, first, last, phone) => {
  const f = page.locator('#view form.sk-new-customer-inline');
  await f.locator('[data-field="firstName"] input').fill(first);
  await f.locator('[data-field="lastName"] input').fill(last);
  await f.locator('[data-field="phone"] input').fill(phone);
};
const hScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

// ---- GbeseBook: (a) (b) (c) (d) (e) -----------------------------------------------------------------
for (const vw of WIDTHS) for (const theme of THEMES) {
  const tag = `gb ${vw}px ${theme}`;
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `gb-${theme}-${vw}-${n}.png`) });
  const ctx = await makeContext(vw, theme, 'gbesebook');
  var page = await open(ctx, 'gbesebook', path.join(SEEDS, 'gbesebook-rich.json'));
  const before = (await dbRows(page, 'Customer')).length;
  const entriesBefore = (await dbRows(page, 'Entry')).length;

  // ---------- (a) Add Entries
  await pivot(page, 'addEntries');
  await openPicker(page);
  let info = await createRowInfo(page);
  report(tag, '(a) Add Entries picker offers "Add new customer"', !!info && info.text === 'Add new customer', JSON.stringify(info));
  report(tag, '(a) the create row is full-size: >= 48px tall, body size (1rem, 16px or more), inside the screen',
    !!info && info.h >= 48 && parseFloat(info.fs) >= 16 && info.right <= vw,
    `${info && info.h}px ${info && info.fs}`);
  const panelBg = await page.evaluate(() => { const p = document.querySelector('#view .sk-ref-picker-panel'); return getComputedStyle(p).backgroundColor.match(/[\d.]+/g).slice(0, 3).map(Number); });
  const cr = (luminance(info.rgb) > luminance(panelBg) ? (luminance(info.rgb) + 0.05) / (luminance(panelBg) + 0.05) : (luminance(panelBg) + 0.05) / (luminance(info.rgb) + 0.05));
  report(tag, '(a) create-row text contrast against its panel is at least 4.5:1', cr >= 4.5, cr.toFixed(1));
  await page.locator('#view .sk-ref-picker-search').fill('zzqqnobody');
  await sleep(200);
  info = await createRowInfo(page);
  const none = await page.locator('#view .sk-ref-picker-none').count();
  report(tag, '(a) the create row stays when a search matches nobody', !!info && none === 1);
  await shot('a1-picker-no-match');
  await page.locator('#view .sk-ref-picker-search').fill('');
  await page.keyboard.press('Escape');
  // close the panel via a click on the heading, then type the draft
  await page.locator('#view .sk-picker-title').first().click(); await sleep(200);

  await enterDraftBatch(page);
  const draft0 = await draftOf(page);

  // ---------- (c) cancel path first (draft stays byte for byte)
  await openPicker(page); await page.locator('#view .sk-ref-picker-create').click(); await sleep(400);
  const shownBlank = await page.evaluate(() => {
    const f = document.querySelector('#view form.sk-new-customer-inline'); if (!f) return null;
    const entry = [...document.querySelectorAll('#view form.sk-form')].find((x) => x !== f);
    return { blank: [...f.querySelectorAll('input[type="text"], input[type="tel"], input[type="email"], textarea')].every((i) => i.value === ''), entryHidden: getComputedStyle(entry).display === 'none' };
  });
  report(tag, '(c) choosing create shows a blank Customer form in place of the entry form', !!shownBlank && shownBlank.blank && shownBlank.entryHidden, JSON.stringify(shownBlank));
  await shot('c1-customer-form');
  report(tag, '(c) no sideways overflow with the Customer form open', !(await hScroll(page)));
  await page.locator('#view form.sk-new-customer-inline').getByRole('button', { name: /^Cancel$/ }).click(); await sleep(400);
  const draft1 = await draftOf(page);
  report(tag, '(c) cancel: the entry draft is byte for byte as typed', draft1 === draft0, draft1 === draft0 ? '' : draft0 + ' vs ' + draft1);
  report(tag, '(c) cancel: no customer created', (await dbRows(page, 'Customer')).length === before);
  report(tag, '(c) cancel: the Customer form is gone, the entry form is back', (await page.locator('#view form.sk-new-customer-inline').count()) === 0 && (await page.locator('#view form.sk-form').first().isVisible()));

  // ---------- (a) create, save, return
  await openPicker(page); await page.locator('#view .sk-ref-picker-create').click(); await sleep(400);
  const first = 'Folasade', last = 'Quillfeather' + vw + theme[0], phone = '08031234567';
  await fillCustomer(page, first, last, phone);
  await page.locator('#view form.sk-new-customer-inline').getByRole('button', { name: /^Add$/ }).click(); await sleep(900);
  const draft2 = await draftOf(page);
  const d0 = JSON.parse(draft0), d2 = JSON.parse(draft2);
  report(tag, '(a) saving returns to the entry with the new customer selected', d2.picker === `${first} ${last}`, d2.picker);
  report(tag, '(a) every other field is exactly as typed', JSON.stringify(d0.vals) === JSON.stringify(d2.vals) && d2.hidden === '');
  report(tag, '(a) the new customer exists once, with the typed phone', await (async () => { const rows = (await dbRows(page, 'Customer')).filter((c) => c.lastName === last); return rows.length === 1 && rows[0].phone === phone && (await dbRows(page, 'Customer')).length === before + 1; })());
  await shot('a2-returned-with-customer');
  await page.locator('#view form.sk-form').first().getByRole('button', { name: /^Save Entries$/ }).click(); await sleep(1000);
  const newCust = (await dbRows(page, 'Customer')).find((c) => c.lastName === last);
  const mine = (await dbRows(page, 'Entry')).filter((e) => e.customer === newCust.id);
  const credits = mine.filter((e) => e.kind === 'credit'), pays = mine.filter((e) => e.kind === 'payment');
  const owed = credits.reduce((s, e) => s + e.amount, 0) - pays.reduce((s, e) => s + e.amount, 0);
  report(tag, '(a) the entry saved under the new customer (2 items, 1 payment, one order)', credits.length === 2 && pays.length === 1 && new Set(mine.map((e) => e.orderId)).size === 1 && mine.every((e) => e.date === '2026-11-20'), `${credits.length} credits, ${pays.length} payment`);
  report(tag, '(a) the balance reads from the entries: 7x4200 + 3x900 - 5000 = 27100', owed === 27100, String(owed));

  // the customer in Customers, in search, counted
  await goHome(page); await pivot(page, 'customers');
  await page.locator('#view input[type="search"]').first().fill('Quillfeather'); await sleep(500);
  const listText = await page.locator('#view').innerText();
  report(tag, '(a) the customer is in Customers and found by search', listText.includes(`${first} ${last}`));
  await page.locator('#view input[type="search"]').first().fill(''); await sleep(400);
  const countLine = await page.evaluate(() => { const st = [...document.querySelectorAll('#view .sk-stat')].find((x) => /^\s*\d+\s+customers?/i.test(x.textContent)); return st ? st.textContent.trim().replace(/\s+/g, ' ') : ''; });
  report(tag, '(a) the customer is counted', new RegExp(`^${before + 1} customers`, 'i').test(countLine), countLine);
  await goHome(page); await pivot(page, 'owing');
  const owingText = await page.locator('#view').innerText();
  report(tag, '(a) the customer is in Who Owes Me', owingText.includes(`${first} ${last}`) && /Who Owes Me/.test(owingText));
  await shot('a3-who-owes-me');

  // ---------- (b) Record Payment
  await goHome(page); await pivot(page, 'recordPayment');
  await openPicker(page);
  info = await createRowInfo(page);
  report(tag, '(b) Record Payment picker offers "Add new customer"', !!info && info.text === 'Add new customer' && info.h >= 48);
  await page.locator('#view .sk-ref-picker-search').fill('');
  await page.locator('#view .sk-picker-title').first().click(); await sleep(200);
  const pf = page.locator('#view form.sk-form').first();
  await pf.locator('label:has-text("Amount") input').fill('1500');
  await pf.locator('input[type="date"]').fill('2026-11-21');
  const pd0 = await draftOf(page);
  const cBefore = (await dbRows(page, 'Customer')).length;
  await openPicker(page); await page.locator('#view .sk-ref-picker-create').click(); await sleep(400);
  await shot('b1-customer-form');
  await page.locator('#view form.sk-new-customer-inline').getByRole('button', { name: /^Cancel$/ }).click(); await sleep(400);
  report(tag, '(c) cancel: the payment draft is byte for byte as typed', (await draftOf(page)) === pd0);
  report(tag, '(c) cancel: no customer created from Record Payment', (await dbRows(page, 'Customer')).length === cBefore);
  await openPicker(page); await page.locator('#view .sk-ref-picker-create').click(); await sleep(400);
  const first2 = 'Adaeze', last2 = 'Marrowbone' + vw + theme[0];
  await fillCustomer(page, first2, last2, '07055550001');
  await page.locator('#view form.sk-new-customer-inline').getByRole('button', { name: /^Add$/ }).click(); await sleep(900);
  const pd2 = JSON.parse(await draftOf(page));
  report(tag, '(b) saving returns to the payment with the new customer selected', pd2.picker === `${first2} ${last2}`, pd2.picker);
  report(tag, '(b) amount and date exactly as typed', JSON.stringify(JSON.parse(pd0).vals) === JSON.stringify(pd2.vals) && pd2.vals.includes('text:1500') && pd2.vals.includes('date:2026-11-21'));
  await shot('b2-returned-with-customer');
  await page.locator('#view form.sk-form').first().getByRole('button', { name: /^Save Payment$/ }).click(); await sleep(1000);
  const nc2 = (await dbRows(page, 'Customer')).find((c) => c.lastName === last2);
  const pay2 = (await dbRows(page, 'Entry')).filter((e) => e.customer === nc2.id);
  report(tag, '(b) the payment saved under the new customer (1500, 21 Nov, kind payment)', pay2.length === 1 && pay2[0].kind === 'payment' && pay2[0].amount === 1500 && pay2[0].date === '2026-11-21');
  await goHome(page); await pivot(page, 'owing');
  const ow2 = await page.locator('#view').innerText();
  const advIdx = ow2.indexOf('Advance Payments');
  report(tag, '(b) the customer sits under Advance Payments in Who Owes Me (balance below zero)', advIdx >= 0 && ow2.indexOf(`${first2} ${last2}`) > advIdx);
  await goHome(page); await pivot(page, 'customers');
  await page.locator('#view input[type="search"]').first().fill('Marrowbone'); await sleep(500);
  report(tag, '(b) the customer is in Customers and found by search', (await page.locator('#view').innerText()).includes(`${first2} ${last2}`));

  // ---------- (d) existing customers, edit order, edit payment
  await goHome(page); await pivot(page, 'addEntries');
  await openPicker(page);
  await page.locator('#view .sk-ref-picker-search').fill('Nwosu'); await sleep(250);
  const existing = page.locator('#view .sk-ref-picker-results .sk-ref-picker-option').first();
  const existingName = (await existing.innerText()).trim();
  await existing.click(); await sleep(250);
  const ef = page.locator('#view form.sk-form').first();
  await ef.locator('.sk-batch-row').first().locator('input').nth(0).fill('Paint bucket');
  await ef.locator('.sk-batch-row').first().locator('input').nth(1).fill('2');
  await ef.locator('.sk-batch-row').first().locator('input').nth(2).fill('3000');
  const eBefore = (await dbRows(page, 'Entry')).length;
  await ef.getByRole('button', { name: /^Save Entries$/ }).click(); await sleep(900);
  const eAfter = await dbRows(page, 'Entry');
  const cust = (await dbRows(page, 'Customer')).find((c) => `${c.firstName} ${c.lastName}` === existingName);
  const saved = eAfter.find((e) => e.item === 'Paint bucket');
  report(tag, '(d) an existing customer picked in Add Entries saves under that customer', eAfter.length === eBefore + 1 && !!saved && !!cust && saved.customer === cust.id && saved.amount === 6000, existingName);
  await goHome(page); await pivot(page, 'recordPayment');
  await openPicker(page);
  await page.locator('#view .sk-ref-picker-search').fill('Nwosu'); await sleep(250);
  const ex2 = page.locator('#view .sk-ref-picker-results .sk-ref-picker-option').first();
  const ex2Name = (await ex2.innerText()).trim(); await ex2.click(); await sleep(250);
  const pf2 = page.locator('#view form.sk-form').first();
  await pf2.locator('label:has-text("Amount") input').fill('777');
  await pf2.getByRole('button', { name: /^Save Payment$/ }).click(); await sleep(900);
  const p777 = (await dbRows(page, 'Entry')).find((e) => e.kind === 'payment' && e.amount === 777);
  const c2 = (await dbRows(page, 'Customer')).find((c) => `${c.firstName} ${c.lastName}` === ex2Name);
  report(tag, '(d) an existing customer picked in Record Payment saves under that customer', !!p777 && !!c2 && p777.customer === c2.id, ex2Name);
  // the customers' count was changed only by the two creations
  report(tag, '(d) only the two created customers were added to the book', (await dbRows(page, 'Customer')).length === before + 2);

  // edit an order: picker locked, no create row
  await goHome(page); await pivot(page, 'entries');
  // the newest card can be a payment-only order; the order edit lives on a card that holds goods lines
  const goodsCard = page.locator('#view .sk-order-head').locator('xpath=..').filter({ has: page.locator('.sk-order-line', { hasText: /.+/ }) }).first();
  await goodsCard.locator('.sk-order-head').click(); await sleep(300);
  await goodsCard.locator('.sk-order-edit').click(); await sleep(800);
  console.log('DBG', (await page.locator('#view').innerText()).slice(0, 200).replace(/\n/g, ' | '));
  const editState = await page.evaluate(() => {
    const p = document.querySelector('#view .sk-ref-picker');
    const heading = document.querySelector('#view h2, #view h1');
    return { hasPicker: !!p, locked: p ? p.querySelector('.sk-ref-picker-button').disabled : null, create: document.querySelectorAll('#view .sk-ref-picker-create').length, text: (document.querySelector('#view').innerText.match(/Edit (Order #\d+|Entry)/) || [''])[0] };
  });
  report(tag, '(d) editing an order: the picker stays locked and has no create row', editState.hasPicker && editState.locked === true && editState.create === 0 && /Edit/.test(editState.text), JSON.stringify(editState));
  await shot('d1-edit-order');

  // edit a payment: no picker at all
  await goHome(page); await pivot(page, 'entries');
  const opened = await page.evaluate(() => { const c = document.querySelector('#view .sk-order-paid'); if (!c) return false; c.click(); return true; });
  await sleep(700);
  const payEdit = await page.evaluate(() => ({ heading: (document.querySelector('#view').innerText.match(/Edit (Payment|Order #\d+|Entry)/) || [''])[0], pickers: document.querySelectorAll('#view .sk-ref-picker').length, create: document.querySelectorAll('#view .sk-ref-picker-create').length }));
  report(tag, '(d) editing a payment: the Edit Payment form has no picker and no create row', opened && payEdit.heading === 'Edit Payment' && payEdit.pickers === 0 && payEdit.create === 0, JSON.stringify(payEdit));
  await shot('d2-edit-payment');

  // ---------- (e) filter picker has no create row
  await goHome(page); await pivot(page, 'entries');
  await page.locator('#view .sk-ref-picker-button').first().click(); await sleep(250);
  const filterInfo = await page.evaluate(() => ({ create: document.querySelectorAll('#view .sk-ref-picker-create').length, pinned: [...document.querySelectorAll('#view .sk-ref-picker-pinned')].map((e) => e.textContent.trim()) }));
  report(tag, '(e) the Entries filter picker has the pinned All customers and no create row', filterInfo.create === 0 && filterInfo.pinned.includes('All customers'), JSON.stringify(filterInfo));
  await shot('e1-entries-filter');
  await goHome(page); await pivot(page, 'reports');
  const chooserInfo = await page.evaluate(() => ({ create: document.querySelectorAll('#view .sk-ref-picker-create').length, text: /Add new customer/.test(document.querySelector('#view').innerText) }));
  report(tag, '(e) the statement/report choosers have no create option', chooserInfo.create === 0 && !chooserInfo.text);
  await ctx.close();
}

// ---- ClassRegister: (e) (f) --------------------------------------------------------------------------
for (const vw of WIDTHS) for (const theme of THEMES) {
  const tag = `cr ${vw}px ${theme}`;
  const ctx = await makeContext(vw, theme, 'classregister');
  const page = await open(ctx, 'classregister', path.join(SEEDS, 'classregister-rich.json'));
  await pivot(page, 'scores');
  await page.locator('#view .sk-ref-picker-button').first().click(); await sleep(250);
  const f = await page.evaluate(() => ({ create: document.querySelectorAll('#view .sk-ref-picker-create').length, pinned: [...document.querySelectorAll('#view .sk-ref-picker-pinned')].map((e) => e.textContent.trim()), any: /Add new/.test(document.querySelector('#view').innerText) }));
  report(tag, '(e) the Scores filter picker has the pinned All students and no create row', f.create === 0 && !f.any && f.pinned.includes('All students'), JSON.stringify(f));
  await page.screenshot({ path: path.join(SHOTS, `cr-${theme}-${vw}-e1-scores-filter.png`) });
  await goHome(page); await pivot(page, 'scores');
  await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Add Scores'); if (b) b.click(); }); await sleep(500);
  const rosterPickers = await page.evaluate(() => ({ pickers: document.querySelectorAll('#view .sk-add-panel .sk-ref-picker, #view .sk-form .sk-ref-picker').length }));
  report(tag, '(f) the Add Scores roster flow holds no student picker (every student is listed, nothing to create)', rosterPickers.pickers === 0, JSON.stringify(rosterPickers));
  await ctx.close();
}

await browser.close();
if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
