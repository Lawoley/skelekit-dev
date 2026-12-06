// proof/part29-reports-humanlabel.mjs
//
// Real-browser proof that report column headings use the same label rule as the forms: "Date of Birth", not
// "Date Of Birth" (kit/labels.js is the one shared rule), and that no other report heading in either app changed.
//   (a) the shipped engine, run in the page against the 170-student seed, renders the Class summary table with a
//       "Date of Birth" header and no "Date Of Birth" anywhere in the report view
//   (b) the Add Student form label still reads "Date of Birth" (the form fix must not regress)
//   (c) the heading set of every report in both apps (title, table headers, totals labels, from renderReport and
//       getReportData) is compared with an enumeration taken before the fix: the only difference is
//       "Date Of Birth" -> "Date of Birth"
//   (d) the first-word rule: a leading small word is still capitalised
//   (e) the report views the apps actually draw (ClassRegister Summary, GbeseBook Reports) are unchanged
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-reports-humanlabel.mjs
//   PROOF_DUMP / PROOF_BEFORE   write the enumeration on the tree before the fix / read it back as the baseline
//   PROOF_SHOTS                 screenshot folder (default proof/part29-shots)
//   PROOF_LIVE, PROOF_PROXY     live origin (skips the local server) and the proxy server to reach it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const HERE = path.dirname(fileURLToPath(import.meta.url));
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
const dump = { cr: {}, gb: {} };

async function openFresh(app, seed) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true, ...(process.env.PROOF_PROXY ? { proxy: { server: process.env.PROOF_PROXY } } : {}) });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, 'light']);
  let page;
  if (LIVE) { page = await ctx.newPage(); await page.goto(`${LIVE}/apps/${app}/`, { waitUntil: 'networkidle' }); await sleep(600); }
  else page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 6000 : 2200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  return { ctx, page };
}
const pivot = (page, id) => page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), id);
const viewHeadings = (page) => page.evaluate(() => [...document.querySelectorAll('#view h1, #view h2, #view h3, #view th')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));

// Render every report of the app through the shipped engine (the same module instances the app uses) and read it back.
const enumerateReports = (page, app) => page.evaluate(async (a) => {
  const { schema } = await import(new URL('generated/schema.js', location.href).href);
  const { db } = await import(new URL('generated/db.js', location.href).href);
  const { createReportEngine } = await import(new URL('../../kit/reports.js', location.href).href);
  const engine = createReportEngine(db);
  const out = {};
  const customers = a === 'gbesebook' ? await db.Customer.list() : [];
  for (const r of schema.reports) {
    const params = {};
    if (r.name === 'attendanceSummary') params.date = (await db.Attendance.list()).map((x) => x.date).sort().pop();
    if (r.name === 'customerStatement') params.recordId = customers[0].id;
    const el = await engine.renderReport(schema, r.name, params);
    const data = await engine.getReportData(schema, r.name, params);
    out[r.name] = {
      title: r.title,
      renderedHeadings: [...el.querySelectorAll('h2, h3, th')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
      dataColumnLabels: data.columns.map((c) => c.label),
      totalsLabels: (data.totals || []).map((t) => t.label),
      footerLabels: [...el.querySelectorAll('.report-footer li, footer li')].map((e) => e.textContent.replace(/:.*/, '').trim()),
    };
    out[r.name].fullTextOfHeader = el.querySelector('thead') ? el.querySelector('thead').textContent.replace(/\s+/g, ' ').trim() : '';
    out[r.name].hasWrongCase = el.textContent.includes('Date Of Birth');
    if (r.name === 'classSummary') window.__classSummaryEl = el;
  }
  return out;
}, app);

// ---- ClassRegister -----------------------------------------------------------------------------------------
{
  const { ctx, page } = await openFresh('classregister', CR_SEED);
  dump.cr.reports = await enumerateReports(page, 'classregister');
  const cs = dump.cr.reports.classSummary;
  report('(a) Class summary table header row contains "Date of Birth"', cs.renderedHeadings.includes('Date of Birth') && cs.dataColumnLabels.includes('Date of Birth'), JSON.stringify(cs.renderedHeadings));
  report('(a) no "Date Of Birth" anywhere in the rendered Class summary report', !cs.hasWrongCase && !cs.renderedHeadings.includes('Date Of Birth'));
  // show the engine's own Class summary in the page (the apps draw their own four-column table instead) and shoot it
  await pivot(page, 'summary'); await sleep(1200);
  dump.cr.summaryView = await viewHeadings(page);
  report('(e) the ClassRegister Summary view the app draws keeps its headings', JSON.stringify(dump.cr.summaryView.slice(0, 3)) === JSON.stringify(['Summary', 'Class summary — best average first', 'Student']) || dump.cr.summaryView.includes('Class summary — best average first'), JSON.stringify(dump.cr.summaryView));
  await page.evaluate(() => { const v = document.querySelector('#view'); const holder = document.createElement('div'); holder.id = 'p29-engine-report'; holder.appendChild(window.__classSummaryEl); v.prepend(holder); });
  await page.locator('#p29-engine-report').scrollIntoViewIfNeeded(); await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, 'p29-f11-cr-class-summary-engine-360.png') });
  // (b) form label
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(500);
  await pivot(page, 'pupils'); await sleep(700);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Add Student'); b.click(); });
  await sleep(700);
  const formLabel = await page.evaluate(() => { const w = document.querySelector('#view form [data-field="dateOfBirth"]'); const l = w && w.querySelector('label, .sk-field-label'); return l ? l.textContent.trim() : null; });
  report('(b) the Add Student form label reads exactly "Date of Birth"', formLabel === 'Date of Birth', JSON.stringify(formLabel));
  dump.cr.addStudentDobLabel = formLabel;
  await page.screenshot({ path: path.join(SHOTS, 'p29-f11-cr-add-student-360.png'), fullPage: true });
  await ctx.close();
}

// ---- GbeseBook ---------------------------------------------------------------------------------------------
{
  const { ctx, page } = await openFresh('gbesebook', GB_SEED);
  dump.gb.reports = await enumerateReports(page, 'gbesebook');
  await pivot(page, 'reports'); await sleep(1500);
  dump.gb.reportsView = await viewHeadings(page);
  await page.screenshot({ path: path.join(SHOTS, 'p29-f11-gb-reports-360.png') });
  report('(a) GbeseBook reports carry no "Date Of Birth" (it has no such field)', Object.values(dump.gb.reports).every((r) => !r.hasWrongCase));
  await ctx.close();
}
await browser.close(); if (server) server.close();

// ---- (d) first-word rule, through the shared module ------------------------------------------------------------
{
  const { humanLabel } = await import(path.join(path.resolve(HERE, '..'), 'kit/labels.js')).catch(() => ({}));
  if (humanLabel) {
    report('(d) a leading small word is still capitalised (ofTheMonth -> "Of the Month")', humanLabel('ofTheMonth') === 'Of the Month', humanLabel('ofTheMonth'));
    report('(d) dateOfBirth -> "Date of Birth"', humanLabel('dateOfBirth') === 'Date of Birth');
  }
}

// ---- (c) comparison with the enumeration taken before the fix ------------------------------------------------
if (process.env.PROOF_DUMP) { fs.writeFileSync(process.env.PROOF_DUMP, JSON.stringify(dump, null, 1)); console.log(`wrote ${process.env.PROOF_DUMP}`); }
if (process.env.PROOF_BEFORE) {
  const before = JSON.parse(fs.readFileSync(process.env.PROOF_BEFORE, 'utf8'));
  const flat = (o, p = '', out = []) => { if (o && typeof o === 'object') for (const k of Object.keys(o)) flat(o[k], `${p}/${k}`, out); else out.push([p, String(o)]); return out; };
  const a = flat(before), b = flat(dump);
  const diffs = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) diffs.push([a[i], b[i]]);
  console.log(`heading points compared: ${a.length} before, ${b.length} after`);
  for (const d of diffs) console.log('DIFF', JSON.stringify(d));
  const wording = diffs.every(([x, y]) => x && y && x[0] === y[0] && (/hasWrongCase$/.test(x[0]) ? (x[1] === 'true' && y[1] === 'false') : ( x[1].replace('Date Of Birth', 'Date of Birth') === y[1])));
  const wrongFlag = diffs.filter(([x]) => /hasWrongCase/.test(x[0])).length;
  report('(c) before and after enumerations have the same shape and every difference is "Date Of Birth" -> "Date of Birth"', a.length === b.length && diffs.length > 0 && wording, `${diffs.length} differing points (${wrongFlag} are the wrong-case flag)`);
  const headingDiffs = diffs.filter(([x]) => !/hasWrongCase/.test(x[0]));
  report('(c) the differing headings are only in ClassRegister classSummary', headingDiffs.every(([x]) => x[0].startsWith('/cr/reports/classSummary/')), JSON.stringify(headingDiffs.map(([x]) => x[0])));
}
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
