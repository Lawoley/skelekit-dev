// proof/part29-date-of-birth.mjs
//
// Real-browser proof that the student form labels the field "Date of Birth" (kit humanLabel keeps small words
// lowercase) and that no other rendered label in either app changed.
//   (a) the Add Student form labels read exactly the nine expected names, with no asterisk and no "(optional)"
//   (b) an Add Several Students row carries "Date of Birth"
//   (c) the student page still reads "Date of Birth: ..." and "Age: ..." on separate lines
//   (d) the label set of both apps (add forms, batch rows, GbeseBook entry and payment forms, list and report
//       headings) and a node-level enumeration of every humanLabel output over both schemas, compared with a
//       dump taken before the fix: the only difference is "Date Of Birth" -> "Date of Birth"
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-date-of-birth.mjs
//   PROOF_SEED     ClassRegister seed (default: classregister-170.json beside this repo's audit seeds)
//   PROOF_DUMP     write the label enumeration to this file (used on the tree before the fix)
//   PROOF_BEFORE   read the before-fix enumeration from this file and compare
//   PROOF_SHOTS    screenshot folder (default proof/part29-shots)
//   PROOF_LIVE     live origin: skips the local server; PROOF_PROXY selects a proxy server
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const lib = await import(path.join(RIG, 'lib.mjs'));
const { startServer, launch, openApp } = lib;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const CR_SEED = process.env.PROOF_SEED || path.join(SEEDS, 'classregister-rich.json');
const GB_SEED = path.join(SEEDS, 'gbesebook-rich.json');
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part29-shots');
const LIVE = process.env.PROOF_LIVE || '';
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = LIVE ? null : await startServer();
const browser = await launch();

async function openFresh(app, seed) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true, ...(process.env.PROOF_PROXY ? { proxy: { server: process.env.PROOF_PROXY } } : {}) });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, 'light']);
  let page;
  if (LIVE) { page = await ctx.newPage(); await page.goto(`${LIVE}/apps/${app}/`, { waitUntil: 'networkidle' }); await sleep(600); }
  else page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  if (seed) {
    await page.locator('.app-header__disc').first().click(); await sleep(350);
    await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
    await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 6000 : 2200);
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  return { ctx, page };
}
const pivot = (page, id) => page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), id);
const clickText = (page, text, scope) => page.evaluate(([t, s]) => {
  const root = document.querySelector(s || '#view'); const els = [...root.querySelectorAll('button, a, .sk-option')];
  const el = els.find((e) => e.textContent.replace(/\s+/g, ' ').trim() === t);
  if (!el) return false; el.click(); return true;
}, [text, scope]);
const formLabels = (page, scope) => page.evaluate((s) => {
  const root = document.querySelector(s);
  return [...root.querySelectorAll('label, .sk-field-label, legend')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
}, scope);
const headings = (page) => page.evaluate(() => [...document.querySelectorAll('#view h1, #view h2, #view h3, #view th, #view .sk-stat__label, #view .sk-fact__label, #view .sk-list-sort, #view .sk-sort')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));
const home = async (page) => { for (let i = 0; i < 6 && !(await page.$('#view .sk-home')); i++) { await clickText(page, '← Home'); await sleep(250); } };

const dump = { gb: {}, cr: {}, humanLabel: {} };

// ---- node-level enumeration of every humanLabel output over both schemas ------------------------------------
{
  const src = fs.readFileSync(path.join(REPO, 'kit/forms.js'), 'utf8');
  const m = src.match(/function humanLabel\(name\) \{[\s\S]*?\n\}\n/);
  const small = (src.match(/const LABEL_SMALL_WORDS = [^\n]*\n/) || [''])[0]; // present after the fix only
  const humanLabel = new Function(`${small}${m[0]}; return humanLabel;`)();
  const { parseSchema } = await import(path.join(REPO, 'kit/schema.js'));
  for (const app of ['gbesebook', 'classregister']) {
    const s = parseSchema(fs.readFileSync(path.join(REPO, 'schemas', `${app}.schema.md`), 'utf8'));
    const names = new Set();
    for (const e of s.entities || []) {
      for (const f of e.fields || []) { names.add(f.name); for (const v of f.values || []) names.add(String(v)); }
      for (const c of e.computed || []) names.add(c.name);
    }
    for (const n of [...names].sort()) dump.humanLabel[`${app}:${n}`] = humanLabel(n);
    // first-word rule: a leading small word is still capitalised
    if (app === 'gbesebook') { dump.firstWord = humanLabel('ofTheMonth'); dump.small = humanLabel('dateOfBirth'); }
  }
}

// ---- ClassRegister -----------------------------------------------------------------------------------------
{
  const { ctx, page } = await openFresh('classregister', CR_SEED);
  await pivot(page, 'pupils'); await sleep(700);
  dump.cr.studentsList = await headings(page);
  const nStudents = await page.evaluate(() => (document.querySelector('#view').textContent.match(/(\d+)\s+students?/i) || [])[1] || '');
  await clickText(page, 'Add Student'); await sleep(700);
  const labels = await formLabels(page, '#view form');
  dump.cr.addStudent = labels;
  await page.screenshot({ path: path.join(SHOTS, 'p29-f10-cr-add-student-360.png'), fullPage: true });
  const expected = ['First Name', 'Last Name', 'Gender', 'Admission No', 'Email', 'Date of Birth', 'Guardian Name', 'Guardian Phone', 'Notes'];
  const own = labels.filter((l) => expected.some((e) => l.startsWith(e)) || /birth/i.test(l));
  report('(a) Add Student labels read exactly the nine expected names', JSON.stringify(own) === JSON.stringify(expected), JSON.stringify(own));
  report('(a) no asterisk and no "(optional)" among the labels', !labels.some((l) => /\*/.test(l) || /\(optional\)/i.test(l) && !/^Notes/.test(l)), JSON.stringify(labels));
  report('(a) the label for the date field is exactly "Date of Birth"', await page.evaluate(() => { const w = document.querySelector('#view form [data-field="dateOfBirth"]'); const l = w && w.querySelector('label, .sk-field-label'); return !!l && l.textContent.trim() === 'Date of Birth'; }));
  // the seed carries no dates of birth, so register one student through the form (it also exercises the saved path)
  await page.fill('input[name="firstName"]', 'Zainab');
  await page.fill('input[name="lastName"]', 'Dobcheck');
  await page.locator('select[name="gender"]').selectOption('female').catch(() => {});
  await page.locator('input[name="gender"][value="female"]').check().catch(() => {});
  await page.fill('input[name="dateOfBirth"]', '2015-06-15');
  await clickText(page, 'Add', '#view form'); await sleep(1200);
  await clickText(page, 'Add Several Students'); await sleep(700);
  dump.cr.addSeveralStudents = await formLabels(page, '#view form.sk-batch');
  const rowLabels = await page.evaluate(() => [...document.querySelectorAll('#view form.sk-batch .sk-batch-row')[0].querySelectorAll('label, .sk-field-label')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  dump.cr.addSeveralRow = rowLabels;
  report('(b) an Add Several Students row carries "Date of Birth"', rowLabels.includes('Date of Birth') && !rowLabels.includes('Date Of Birth'), JSON.stringify(rowLabels));
  await page.screenshot({ path: path.join(SHOTS, 'p29-f10-cr-add-several-360.png'), fullPage: true });
  await home(page);
  // other views' headings
  for (const [id, key] of [['subjects', 'subjects'], ['attendance', 'attendance'], ['scores', 'scores']]) {
    if (await page.$(`.sk-home-pivot[data-view-target="${id}"]`)) { await pivot(page, id); await sleep(700); dump.cr[key] = await headings(page); if (key === 'subjects') { await clickText(page, 'Add Subject'); await sleep(500); dump.cr.addSubject = await formLabels(page, '#view form'); await clickText(page, 'Cancel', '#view form'); } await home(page); }
  }
  // student page and report
  await pivot(page, 'pupils'); await sleep(700);
  await page.evaluate(() => { const i = [...document.querySelectorAll('#view input')].find((x) => x.type === 'search' || /search/i.test(x.placeholder || '')); if (i) { i.value = 'Dobcheck'; i.dispatchEvent(new Event('input', { bubbles: true })); } });
  await sleep(600);
  await page.evaluate(() => { document.querySelector('#view .sk-list-row').click(); });
  await sleep(400);
  await page.evaluate(() => { const o = document.querySelector('#view .sk-row-open'); if (o) o.click(); });
  await sleep(900);
  const meta = await page.evaluate(() => [...document.querySelectorAll('#view .detail-meta')].map((e) => ({ t: e.textContent.replace(/\s+/g, ' ').trim(), top: Math.round(e.getBoundingClientRect().top) })));
  const dob = meta.find((m) => m.t.startsWith('Date of Birth: ')), age = meta.find((m) => m.t.startsWith('Age: '));
  report('(c) student page reads "Date of Birth: ..." and "Age: ..." on separate lines', !!dob && !!age && dob.top !== age.top, JSON.stringify([dob, age]));
  dump.cr.studentPageMeta = meta.map((m) => m.t.replace(/:.*/, ':'));
  await page.screenshot({ path: path.join(SHOTS, 'p29-f10-cr-student-page-360.png'), fullPage: true });
  await ctx.close();
}

// ---- GbeseBook ---------------------------------------------------------------------------------------------
{
  const { ctx, page } = await openFresh('gbesebook', GB_SEED);
  await pivot(page, 'customers'); await sleep(700);
  dump.gb.customersList = await headings(page);
  await clickText(page, 'Add Customer'); await sleep(700);
  dump.gb.addCustomer = await formLabels(page, '#view form');
  await page.screenshot({ path: path.join(SHOTS, 'p29-f10-gb-add-customer-360.png'), fullPage: true });
  await clickText(page, 'Cancel', '#view form'); await sleep(300);
  await clickText(page, 'Add Several Customers'); await sleep(700);
  dump.gb.addSeveralRow = await page.evaluate(() => [...document.querySelectorAll('#view form.sk-batch .sk-batch-row')[0].querySelectorAll('label, .sk-field-label')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  await home(page);
  for (const id of ['addEntries', 'recordPayment', 'owing', 'entries', 'history']) {
    if (await page.$(`.sk-home-pivot[data-view-target="${id}"]`)) { await pivot(page, id); await sleep(800); dump.gb[id] = { labels: await page.evaluate(() => [...document.querySelectorAll('#view label, #view .sk-field-label')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)), headings: await headings(page) }; await home(page); }
  }
  await ctx.close();
}
await browser.close(); if (server) server.close();

// ---- (d) comparison with the dump taken before the fix ------------------------------------------------------
if (process.env.PROOF_DUMP) { fs.writeFileSync(process.env.PROOF_DUMP, JSON.stringify(dump, null, 1)); console.log(`wrote ${process.env.PROOF_DUMP}`); }
if (process.env.PROOF_BEFORE) {
  const before = JSON.parse(fs.readFileSync(process.env.PROOF_BEFORE, 'utf8'));
  const flat = (o, p = '', out = []) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) flat(o[k], `${p}/${k}`, out); else out.push([p, String(o)]); return out; };
  const probe = (x) => !/^\/(firstWord|small)$/.test(x[0]); // synthetic probes of the new rule, absent from the real label set
  const a = flat(before).filter(probe), b = flat(dump).filter(probe);
  const diffs = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) diffs.push([a[i], b[i]]);
  console.log(`label points compared: ${a.length} before, ${b.length} after`);
  for (const d of diffs) console.log('DIFF', JSON.stringify(d));
  const onlyDob = diffs.every(([x, y]) => x && y && x[1] === 'Date Of Birth' && y[1] === 'Date of Birth');
  report('(d) the only difference from the pre-fix enumeration is "Date Of Birth" -> "Date of Birth"', a.length === b.length && diffs.length > 0 && onlyDob, `${diffs.length} differing points`);
}
report('(d) humanLabel keeps a leading small word capitalised (ofTheMonth -> "Of the Month")', dump.firstWord === 'Of the Month', dump.firstWord);
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
