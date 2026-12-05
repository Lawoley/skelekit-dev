// proof/part27-a-dark-and-print.mjs
//
// Real-browser proof for dark-mode form fields, summary-strip figures, the History Period chooser
// and the print actions, in both apps, at 390px and 360px, light and dark. From rendered boxes and
// computed styles it asserts:
//   (a) every text-like field renders on the theme surface, at rest and focused, with readable text
//       (4.5:1) in both themes; the focus state stays visible; the Settings time field is themed;
//       text typed into the GbeseBook item-name field in dark mode is read back from a screenshot
//   (b) strip figures ("₦266,183,100", "₦1,317,600") sit whole on one line inside the strip, on
//       the Entries strip and the History totals strip
//   (c) the History Period chooser is one control showing the current period, with Day / Week /
//       Month hidden until it is tapped
//   (d) each print action's button sits above the document it prints, on all six views
//   (e) Print History's tap calls window.print() exactly once with the prepared document present
//
// Run (repo root):
//   AUDIT_REPO=$PWD AUDIT_RIG=/path/to/audit-v2/rig node proof/part27-a-dark-and-print.mjs
// AUDIT_SEEDS (default: <rig>/../seeds) holds gbesebook-rich.json and classregister-rich.json;
// AUDIT_BIG (default: <rig>/../p27/gbesebook-big.json) is the big-figure seed.
// PROOF_SHOTS sets the screenshot folder (default proof/part27-a-shots). Exit 0 only when all pass.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.AUDIT_REPO = process.env.AUDIT_REPO || path.resolve(HERE, '..');
const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const BIG = process.env.AUDIT_BIG || path.join(RIG, '..', 'p27', 'gbesebook-big.json');
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part27-a-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function check(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const server = await startServer();
const browser = await launch();

async function open(app, theme, width, seed) {
  const ctx = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', colorScheme: theme,
  });
  await ctx.addInitScript(([a, t]) => { try { localStorage.setItem(`skelekit-${a}-theme`, t); } catch (e) {} }, [app, theme]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.error('PAGEERROR', String(e).slice(0, 200)); failed++; });
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/apps/${app}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click().catch(() => {}); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(300);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForTimeout(500);
  await page.locator('input[type="file"]').first().setInputFiles(seed);
  // The restore navigates on its own once it has finished (Students / Customers); wait for that
  // landing before touching Home, or the pivots are re-rendered mid-click.
  await page.waitForFunction(() => /^(Students|Customers)\b/.test((document.querySelector('#view h1, #view h2, #view .view-header__title')?.textContent || '').trim()), null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await home(page);
  await page.waitForTimeout(500);
  return { ctx, page };
}
async function home(page) {
  for (let i = 0; i < 5; i++) {
    if (await page.locator('button.sk-home-pivot').count()) return;
    const b = page.getByText(/← (Home|Back)/).first();
    if (await b.count()) { await b.click().catch(() => {}); await page.waitForTimeout(450); } else break;
  }
}
async function pivot(page, label) {
  await home(page);
  await page.locator('button.sk-home-pivot').filter({ hasText: label }).first().click();
  await page.waitForTimeout(800);
}
async function clickBtn(page, text) {
  const b = page.locator('#view button', { hasText: text }).first();
  await b.click(); await page.waitForTimeout(600);
}
async function settings(page) {
  await home(page);
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(300);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForTimeout(600);
  // the time field is disabled until Automatic backup is on; switch it on so the field can take focus
  const on = page.locator('#sk-auto-backup-on');
  if (await on.count() && !(await on.isChecked())) { await on.check(); await page.waitForTimeout(200); }
}

// ---- field audit: every visible text-like field, at rest and on focus ----
const AUDIT = `(async () => {
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const rgb = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const out = [];
  const els = [...document.querySelectorAll('#view input, #view select, #view textarea')].filter((el) => {
    if (['file', 'checkbox', 'radio', 'hidden', 'button', 'submit', 'range'].includes(el.type)) return false;
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  });
  for (const el of els) {
    const rest = getComputedStyle(el); const restBg = rgb(rest.backgroundColor), restFg = rgb(rest.color);
    el.focus(); await new Promise((r) => setTimeout(r, 40));
    const f = getComputedStyle(el); const bg = rgb(f.backgroundColor), fg = rgb(f.color);
    out.push({
      label: (el.getAttribute('aria-label') || el.closest('label')?.textContent || el.closest('.sk-field')?.querySelector('label')?.textContent || el.placeholder || el.name || el.type || '').trim().slice(0, 36),
      cls: String(el.className).slice(0, 40), type: el.type,
      restLum: restBg && restBg.a > 0.9 ? lum(restBg.c) : -1, restRatio: restBg && restFg ? cr(restBg.c, restFg.c) : 0,
      focusLum: bg && bg.a > 0.9 ? lum(bg.c) : -1, focusRatio: bg && fg ? cr(bg.c, fg.c) : 0,
      focusRing: f.boxShadow !== 'none' || f.borderTopColor !== rest.borderTopColor,
    });
    el.blur();
  }
  return out;
})()`;

async function auditFields(tag, page, theme, screen, minFields) {
  const rows = await page.evaluate(AUDIT);
  check(tag, `${screen}: found ${rows.length} fields (need ≥ ${minFields})`, rows.length >= minFields);
  const dark = theme === 'dark';
  for (const r of rows) {
    const nm = `${screen} / ${r.label || r.cls} (${r.type})`;
    if (dark) {
      check(tag, `${nm} dark at rest`, r.restLum >= 0 && r.restLum < 0.1, `lum ${r.restLum.toFixed(3)}`);
      check(tag, `${nm} dark on focus (not #fff)`, r.focusLum >= 0 && r.focusLum < 0.1, `lum ${r.focusLum.toFixed(3)}`);
    } else {
      check(tag, `${nm} light at rest`, r.restLum > 0.5, `lum ${r.restLum.toFixed(3)}`);
      check(tag, `${nm} light on focus`, r.focusLum > 0.9, `lum ${r.focusLum.toFixed(3)}`);
    }
    check(tag, `${nm} readable at rest and on focus (≥4.5:1)`, r.restRatio >= 4.5 && r.focusRatio >= 4.5, `${r.restRatio.toFixed(1)} / ${r.focusRatio.toFixed(1)}`);
    check(tag, `${nm} keeps a visible focus state`, r.focusRing);
  }
}

const GB = path.join(SEEDS, 'gbesebook-rich.json');
const CR = path.join(SEEDS, 'classregister-rich.json');

// ======================= (a) fields =======================
for (const width of [390, 360]) for (const theme of ['dark', 'light']) {
  const tag = `a-gb-${width}-${theme}`;
  const { ctx, page } = await open('gbesebook', theme, width, GB);
  await pivot(page, 'Add Entries');
  // the customer filter's search box lives in its picker panel; open the panel so the field is rendered
  await page.locator('#view .sk-ref-picker-button').first().click(); await page.waitForTimeout(300);
  await auditFields(tag, page, theme, 'entries list (customer filter search)', 1);
  await page.locator('#view .sk-ref-picker-button').first().click(); await page.waitForTimeout(200);
  await clickBtn(page, 'Add Entries');
  await auditFields(tag, page, theme, 'batch form', 5);
  if (theme === 'dark' && width === 390) {
    const item = page.locator('#view input.sk-compact-input[type="text"]').first();
    await item.click(); await item.fill('Bags of Rice'); await page.waitForTimeout(200);
    const st = await item.evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, fg: c.color, v: e.value }; });
    check(tag, 'item-name field keeps typed text', st.v === 'Bags of Rice', JSON.stringify(st));
    await item.scrollIntoViewIfNeeded();
    const shot = path.join(SHOTS, 'gb-dark-item-typed.png');
    await item.screenshot({ path: shot });
    // Read the text back from the screenshot: the field's pixels must hold both a dark background and a
    // light glyph colour (a white field would have no dark pixels; invisible text would have no light ones).
    const px = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let dark = 0, light = 0;
      for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < 70) dark++; else if (l > 190) light++; }
      return { dark, light, n: d.length / 4 };
    }, fs.readFileSync(shot).toString('base64'));
    check(tag, 'screenshot of the typed field: dark field with light glyphs', px.dark > px.n * 0.7 && px.light > 40, JSON.stringify(px));
    await page.screenshot({ path: path.join(SHOTS, 'gb-dark-batch-typed.png') });
  }
  await pivot(page, 'Record Payment');
  await auditFields(tag, page, theme, 'payment form', 2);
  await pivot(page, 'Customers');
  await auditFields(tag, page, theme, 'customers list (search)', 1);
  await clickBtn(page, 'Add Customer');
  await auditFields(tag, page, theme, 'add-customer form', 5);
  await settings(page);
  await auditFields(tag, page, theme, 'settings', 2);
  const timeIn = page.locator('#sk-auto-backup-time');
  if (await timeIn.count()) {
    const t = await timeIn.evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, fg: getComputedStyle(e).color }));
    check(tag, 'settings time field is on the theme fill', theme === 'dark' ? /^rgb\(\d{1,2}, \d{1,2}, \d{1,2}\)$/.test(t.bg) : t.bg === 'rgb(240, 243, 247)' || /^rgb\(2[34]\d/.test(t.bg), JSON.stringify(t));
  } else check(tag, 'settings time field present', false);
  await page.screenshot({ path: path.join(SHOTS, `gb-settings-${width}-${theme}.png`) });
  await ctx.close();
}
for (const width of [390, 360]) for (const theme of ['dark', 'light']) {
  const tag = `a-cr-${width}-${theme}`;
  const { ctx, page } = await open('classregister', theme, width, CR);
  await pivot(page, 'Students');
  await auditFields(tag, page, theme, 'students list (search)', 1);
  await clickBtn(page, 'Add Student');
  await auditFields(tag, page, theme, 'student form', 8);
  await page.screenshot({ path: path.join(SHOTS, `cr-student-form-${width}-${theme}.png`) });
  await pivot(page, 'Scores');
  await clickBtn(page, 'Add Scores');
  await auditFields(tag, page, theme, 'scores form', 1);
  await pivot(page, 'Subjects');
  await clickBtn(page, 'Add Subject');
  await auditFields(tag, page, theme, 'subject form', 2);
  await settings(page);
  await auditFields(tag, page, theme, 'settings', 2);
  await ctx.close();
}

// ======================= (b)(c)(e) GbeseBook big figures, History, print =======================
for (const width of [390, 360]) for (const theme of ['light', 'dark']) {
  const tag = `b-gb-${width}-${theme}`;
  const { ctx, page } = await open('gbesebook', theme, width, BIG);
  await pivot(page, 'Add Entries');
  const strip = await page.evaluate(() => [...document.querySelectorAll('#view .sk-stat')].map((c) => {
    const v = c.querySelector('.sk-stat__value'); const r = document.createRange(); r.selectNodeContents(v);
    const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    const cr = c.getBoundingClientRect(), vr = v.getBoundingClientRect(), s = c.closest('.sk-stats').getBoundingClientRect();
    return { text: v.textContent, lines, inside: vr.right <= cr.right + 0.5 && vr.left >= cr.left - 0.5 && cr.right <= innerWidth + 0.5 && cr.right <= s.right + 1, w: Math.round(cr.width) };
  }));
  for (const want of ['₦266,183,100', '₦1,317,600']) {
    const f = strip.find((s) => s.text.replace(/\s/g, '') === want);
    check(tag, `Entries strip ${want} whole on one line`, !!f && f.lines === 1 && f.inside, JSON.stringify(f));
  }
  check(tag, 'every Entries strip figure on one line', strip.length > 0 && strip.every((s) => s.lines === 1 && s.inside), JSON.stringify(strip.map((s) => [s.text, s.lines])));
  await page.screenshot({ path: path.join(SHOTS, `gb-entries-strip-${width}-${theme}.png`) });

  await pivot(page, 'History');
  // (c) one control
  const ch = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; };
    const btn = document.querySelector('#view .sk-sort-button');
    const opts = [...document.querySelectorAll('#view .sk-sort-option')];
    const rows = [...document.querySelectorAll('#view button')].filter((b) => /^(✓ )?(Day|Week|Month)$/.test(b.textContent.trim()) && vis(b));
    return { label: btn && btn.textContent, btnVisible: btn && vis(btn), optsTotal: opts.length, optsVisible: opts.filter(vis).length, rows: rows.length, h: btn && Math.round(btn.getBoundingClientRect().height) };
  });
  check(tag, 'History Period is one control showing the current period', ch.btnVisible && /Period: Day/.test(ch.label), JSON.stringify(ch));
  check(tag, 'Day / Week / Month hidden until tapped', ch.optsTotal === 3 && ch.optsVisible === 0 && ch.rows === 0);
  await page.locator('#view .sk-sort-button').click(); await page.waitForTimeout(250);
  const open1 = await page.evaluate(() => [...document.querySelectorAll('#view .sk-sort-option')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.textContent.trim()));
  check(tag, 'tapping opens Day / Week / Month with the current one ticked', open1.length === 3 && open1[0].startsWith('✓'), JSON.stringify(open1));
  await page.screenshot({ path: path.join(SHOTS, `gb-history-chooser-open-${width}-${theme}.png`) });
  // choose Month; set the date to the big credit's day so the totals strip holds the big figures
  await page.locator('#view .sk-sort-option', { hasText: 'Month' }).click(); await page.waitForTimeout(500);
  const closed = await page.evaluate(() => [...document.querySelectorAll('#view .sk-sort-option')].filter((e) => e.getBoundingClientRect().height > 0).length);
  check(tag, 'choosing applies at once and closes the options', closed === 0 && /Period: Month/.test(await page.locator('#view .sk-sort-button').textContent()));
  await page.locator('#view input[type="date"]').fill('2026-11-28'); await page.waitForTimeout(700);
  const hs = await page.evaluate(() => [...document.querySelectorAll('#view .sk-list-summary .sk-stat')].map((c) => {
    const v = c.querySelector('.sk-stat__value'); const r = document.createRange(); r.selectNodeContents(v);
    const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    const cr = c.getBoundingClientRect(), vr = v.getBoundingClientRect();
    return { text: v.textContent, lines, inside: vr.right <= cr.right + 0.5 && cr.right <= innerWidth + 0.5 };
  }));
  // the month's credit total (the big ₦263,800,000 order plus the month's other credit) is the largest figure
  const big = hs.find((s) => s.text.replace(/\s/g, '') === '₦264,415,100');
  check(tag, 'History totals strip holds the ₦264,415,100 month credit whole', !!big && big.lines === 1 && big.inside, JSON.stringify(hs));
  check(tag, 'every History strip figure whole', hs.length >= 3 && hs.every((s) => s.lines === 1 && s.inside));
  await page.screenshot({ path: path.join(SHOTS, `gb-history-${width}-${theme}.png`) });
  // (d) Print History above the list
  const pos = await page.evaluate(() => {
    const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Print History');
    const first = document.querySelector('#view .balance-card');
    return { btn: b && b.getBoundingClientRect().top + scrollY, list: first && first.getBoundingClientRect().top + scrollY };
  });
  check(tag, 'Print History button sits above the list', pos.btn !== null && pos.list !== null && pos.btn < pos.list, JSON.stringify(pos));
  // (e) prepared print: document present before the tap; the tap calls print exactly once
  await page.evaluate(() => { window.__prints = 0; window.__docAtPrint = null; window.print = () => { window.__prints++; window.__docAtPrint = !!document.querySelector('#view > .sk-print-doc .sk-pd-table, #view > .sk-print-doc table'); }; });
  const before = await page.evaluate(() => ({ docs: document.querySelectorAll('#view > .sk-print-doc').length, text: (document.querySelector('#view > .sk-print-doc')?.textContent || '').includes('History') }));
  check(tag, 'History print document is prepared before the tap', before.docs === 1 && before.text, JSON.stringify(before));
  await page.locator('#view button', { hasText: 'Print History' }).click(); await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ n: window.__prints, doc: window.__docAtPrint, docs: document.querySelectorAll('#view > .sk-print-doc').length }));
  check(tag, 'Print History tap calls window.print() once, document present', after.n === 1 && after.doc === true && after.docs === 1, JSON.stringify(after));
  // (d) Reports: Print Summary above its document
  await pivot(page, 'Reports');
  const rp = await page.evaluate(() => {
    const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Print Summary');
    const d = document.querySelector('#view .sk-report-summary-section');
    return { btn: b && b.getBoundingClientRect().bottom + scrollY, doc: d && d.getBoundingClientRect().top + scrollY };
  });
  check(tag, 'Print Summary button sits above the summary document', rp.btn !== null && rp.doc !== null && rp.btn <= rp.doc, JSON.stringify(rp));
  const rs = await page.evaluate(() => [...document.querySelectorAll('#view .sk-stat__value')].map((v) => { const r = document.createRange(); r.selectNodeContents(v); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
  check(tag, 'Reports summary figures whole on one line', rs.every((n) => n === 1));
  await page.screenshot({ path: path.join(SHOTS, `gb-reports-${width}-${theme}.png`) });
  await ctx.close();
}

// ======================= (d) ClassRegister print actions =======================
for (const width of [390, 360]) for (const theme of ['light', 'dark']) {
  const tag = `d-cr-${width}-${theme}`;
  const { ctx, page } = await open('classregister', theme, width, CR);
  const above = async (name, label, docSel) => {
    const p = await page.evaluate(([lab, sel]) => {
      const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === lab);
      const d = [...document.querySelectorAll(sel)].find((e) => !e.closest('.sk-print-doc') && e.getBoundingClientRect().height > 40);
      return { btn: b && b.getBoundingClientRect().bottom + scrollY, doc: d && d.getBoundingClientRect().top + scrollY };
    }, [label, docSel]);
    check(tag, `${name}: ${label} sits above its document`, p.btn !== null && p.doc !== null && p.btn <= p.doc, JSON.stringify(p));
  };
  const doc = '#view .sk-pd, #view .sk-pd-table, #view .sk-gt-scroll, #view .report, #view table';
  // pupil report and annual report: from a student's page
  await pivot(page, 'Students');
  // a row is three layers: tap to expand, then Open for the student's page
  await page.locator('#view .sk-list-row .sk-row-inner').first().click(); await page.waitForTimeout(500);
  await page.locator('#view button', { hasText: /^Open$/ }).first().click(); await page.waitForTimeout(800);
  await page.locator('#view button', { hasText: /View Report/ }).first().click(); await page.waitForTimeout(1200);
  await above('Student report', 'Print Report', doc);
  await page.screenshot({ path: path.join(SHOTS, `cr-student-report-${width}-${theme}.png`) });
  await pivot(page, 'Scores');
  await page.locator('#view button', { hasText: /Class Report/ }).first().click().catch(() => {});
  await page.waitForTimeout(1200);
  if (!(await page.locator('#view button', { hasText: 'Print Class Report' }).count())) {
    await pivot(page, 'Class Report');
    await page.waitForTimeout(1200);
  }
  await above('Class report', 'Print Class Report', doc);
  await page.screenshot({ path: path.join(SHOTS, `cr-class-report-${width}-${theme}.png`) });
  // the Whole Session Report is chosen from the term banner's panel
  await pivot(page, 'Scores');
  await page.locator('#view button[aria-expanded]').first().click(); await page.waitForTimeout(500);
  await page.locator('#view .sk-option, #view button', { hasText: 'Whole Session Report' }).first().click();
  await page.waitForTimeout(1500);
  await above('Session report', 'Print Class Annual Report', doc);
  await page.screenshot({ path: path.join(SHOTS, `cr-session-report-${width}-${theme}.png`) });
  await page.locator('#view .sk-option', { hasText: /— Annual Report/ }).first().click(); await page.waitForTimeout(1200);
  await above('Student annual report', 'Print Annual Report', doc);
  await page.screenshot({ path: path.join(SHOTS, `cr-student-annual-${width}-${theme}.png`) });
  await ctx.close();
}

await browser.close();
server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
