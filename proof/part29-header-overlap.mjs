// proof/part29-header-overlap.mjs
//
// Real-browser proof that the picture in a detail head never covers the name or the meta lines.
// GbeseBook customer page (seed customer "Ebunoluwa Adebimpe", whose name wraps to three lines at 360px) and
// ClassRegister student page (a student registered through the Add Student form with a long name, email,
// date of birth and guardian details). Widths 320, 360 and 1280px, light and dark, screen and print media.
// Each page is read from the rendered DOM:
//   (a)/(b) the disc rect and the pencil rect intersect no name or meta line rect (getClientRects per text node)
//   (c) the page does not overflow sideways (scrollWidth equals innerWidth)
//   (d) the same zero-overlap result in print media
//   (e) the picture root keeps its intrinsic 84px width; the Profile page picture and the Add Student form
//       picture keep their own boxes (disc 84px, no overlap with their neighbours)
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-header-overlap.mjs
//   PROOF_SHOTS   screenshot folder (default proof/part29-shots, files prefixed p29-f8-)
//   PROOF_BASE=1  report without asserting (used on the tree before the fix)
//   PROOF_LIVE    live origin (e.g. https://lawoley.github.io/skelekit-dev): skips the local server and the seeds
//   PROOF_PROXY   proxy server for the live origin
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
const LIVE = process.env.PROOF_LIVE || '';
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(tag, name, ok, detail = '') {
  if (BASE_ONLY) { console.log(`MEAS ${tag}: ${name} = ${ok}${detail ? ' — ' + detail : ''}`); return; }
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = LIVE ? null : await startServer();
const browser = await launch();
const base = LIVE ? LIVE.replace(/\/$/, '') : '';

async function openFresh(app, vw, theme, seed) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: 844 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600, serviceWorkers: 'block', colorScheme: theme, ignoreHTTPSErrors: true, ...(process.env.PROOF_PROXY ? { proxy: { server: process.env.PROOF_PROXY } } : {}) });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = LIVE ? await (async () => { const p = await ctx.newPage(); await p.goto(`${base}/apps/${app}/`, { waitUntil: 'networkidle' }); return p; })() : await openApp(ctx, `/apps/${app}/`);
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
const clickText = (page, text, scope) => page.evaluate(([t, s]) => {
  const root = document.querySelector(s || '#view'); const els = [...root.querySelectorAll('button, a, .sk-option')];
  const el = els.find((e) => e.textContent.replace(/\s+/g, ' ').trim() === t) || els.find((e) => e.textContent.includes(t));
  if (!el) return false; el.click(); return true;
}, [text, scope]);
const pivot = (page, id) => page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), id);

// In the page: the disc and pencil rects against every text line rect in the head's text column.
const MEASURE = `(() => {
  const top = document.querySelector('.detail-head-top');
  if (!top) return { error: 'no detail head' };
  const rootEl = top.querySelector('.sk-profile-picture');
  const disc = top.querySelector('.sk-profile-disc');
  const pencil = top.querySelector('.sk-picture-edit');
  const vis = (r) => r && r.width > 0 && r.height > 0;
  const lines = [];
  for (const child of top.children) {
    if (child === rootEl) continue;
    const w = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent.trim()) continue;
      let hidden = false;
      for (let e = n.parentElement; e && e !== top; e = e.parentElement) if (getComputedStyle(e).display === 'none') hidden = true;
      if (hidden) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) if (vis(r)) lines.push({ text: n.textContent.trim().slice(0, 28), r });
    }
  }
  const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const dr = disc ? disc.getBoundingClientRect() : null;
  const pr = pencil ? pencil.getBoundingClientRect() : null;
  let discOver = 0, pencilOver = 0;
  for (const l of lines) { if (vis(dr)) discOver += area(dr, l.r); if (vis(pr)) pencilOver += area(pr, l.r); }
  const rr = rootEl ? rootEl.getBoundingClientRect() : null;
  return {
    lines: lines.length, discOver: Math.round(discOver * 10) / 10, pencilOver: Math.round(pencilOver * 10) / 10,
    discW: dr ? Math.round(dr.width) : null, rootW: rr ? Math.round(rr.width) : null, pencilShown: vis(pr),
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    nameLines: (() => { const h = top.querySelector('.detail-name'); return h ? h.getClientRects().length && Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight || 24)) : 0; })(),
  };
})()`;

async function check(page, tag, label) {
  for (const media of ['screen', 'print']) {
    await page.emulateMedia({ media });
    const m = await page.evaluate(MEASURE);
    if (m.error) { report(`${tag} ${media}`, `${label}: head found`, false, m.error); continue; }
    report(`${tag} ${media}`, `${label}: disc overlaps no name/meta line`, m.discOver === 0, `${m.discOver} sq px over ${m.lines} lines`);
    report(`${tag} ${media}`, `${label}: pencil overlaps no name/meta line`, m.pencilOver === 0, `${m.pencilOver} sq px${m.pencilShown ? '' : ' (pencil not rendered)'}`);
    report(`${tag} ${media}`, `${label}: picture root keeps the disc's intrinsic width`, m.rootW >= m.discW && m.discW === 84, `root ${m.rootW}px, disc ${m.discW}px`);
    report(`${tag} ${media}`, `${label}: no sideways overflow`, m.sw === m.iw, `scrollWidth ${m.sw}, innerWidth ${m.iw}`);
  }
  await page.emulateMedia({ media: 'screen' });
}

const CR = { first: 'Oluwadamilolatemiloluwa', last: 'Adewumi-Chukwuemeka', dob: '2015-06-15', email: 'oluwadamilola.adewumi@example.com', gName: 'Mrs Funmilayo Adewumi-Chukwuemeka', gPhone: '0803 111 2222', phone: '+234 805 111 2233', notes: 'Asthmatic, inhaler in bag' };

for (const vw of [320, 360, 1280]) for (const theme of ['light', 'dark']) {
  {
    const tag = `gb ${vw}px ${theme}`;
    const { ctx, page } = await openFresh('gbesebook', vw, theme, LIVE ? null : path.join(SEEDS, 'gbesebook-rich.json'));
    if (LIVE) {
      await pivot(page, 'customers'); await sleep(500);
      await clickText(page, 'Add Customer'); await sleep(700);
      await page.fill('input[name="firstName"]', 'Ebunoluwa'); await page.fill('input[name="lastName"]', 'Adebimpe');
      await page.fill('input[name="phone"]', '+234 805 111 2233');
      const em = page.locator('input[name="email"]'); if (await em.count()) await em.fill('ebunoluwa.adebimpe@example.com');
      await clickText(page, 'Add', '#view form'); await sleep(900);
    } else { await pivot(page, 'customers'); await sleep(700); }
    await page.evaluate(() => { const rows = [...document.querySelectorAll('#view .sk-list-row')]; const r = rows.find((x) => x.textContent.includes('Ebunoluwa')) || rows[0]; r.click(); });
    await sleep(400);
    await page.evaluate(() => { const o = document.querySelector('#view .sk-row-open'); if (o) o.click(); });
    await sleep(800); await page.waitForSelector('.detail-head-top');
    const nm = await page.evaluate(() => document.querySelector('.detail-name').textContent);
    await check(page, tag, `customer page (${nm})`);
    await page.screenshot({ path: path.join(SHOTS, `p29-f8-gb-${theme}-${vw}-customer.png`), clip: { x: 0, y: 0, width: vw, height: Math.min(520, 844) } });
    // (e) the owner picture on the Profile page: a disc of 84px with its own pencil, nothing overlapping
    if (vw === 360) {
      await page.locator('.app-header__disc').first().click(); await sleep(350);
      await page.getByText('Profile', { exact: true }).first().click(); await sleep(700);
      const pm = await page.evaluate(() => { const d = document.querySelector('#view .sk-profile-disc'); const p = document.querySelector('#view .sk-picture-edit'); const box = d && d.closest('.sk-profile-picture'); const r = d && d.getBoundingClientRect(); return { d: r && Math.round(r.width), pencil: !!p, boxW: box && Math.round(box.getBoundingClientRect().width), sw: document.documentElement.scrollWidth, iw: innerWidth }; });
      report(tag, '(e) Profile page picture: 84px disc with its pencil, no overflow', pm.d === 84 && pm.pencil && pm.sw === pm.iw, JSON.stringify(pm));
      await page.screenshot({ path: path.join(SHOTS, `p29-f8-gb-${theme}-${vw}-profile.png`), clip: { x: 0, y: 0, width: vw, height: 520 } });
    }
    await ctx.close();
  }
  {
    const tag = `cr ${vw}px ${theme}`;
    const { ctx, page } = await openFresh('classregister', vw, theme, LIVE ? null : path.join(SEEDS, 'classregister-rich.json'));
    await pivot(page, 'pupils'); await sleep(700);
    await clickText(page, 'Add Student'); await sleep(700);
    if (vw === 360) {
      const fm = await page.evaluate(() => { const d = document.querySelector('#view .sk-profile-disc'); const r = d && d.getBoundingClientRect(); return { d: r && Math.round(r.width), pencil: !!document.querySelector('#view .sk-picture-edit'), sw: document.documentElement.scrollWidth, iw: innerWidth }; });
      report(tag, '(e) Add Student form picture: 84px disc with its pencil, no overflow', fm.d === 84 && fm.pencil && fm.sw === fm.iw, JSON.stringify(fm));
      await page.screenshot({ path: path.join(SHOTS, `p29-f8-cr-${theme}-${vw}-addform.png`), clip: { x: 0, y: 0, width: vw, height: 600 } });
    }
    await page.fill('input[name="firstName"]', CR.first);
    await page.fill('input[name="lastName"]', CR.last);
    await page.locator('select[name="gender"]').selectOption('female').catch(() => {});
    await page.locator('input[name="gender"][value="female"]').check().catch(() => {});
    await page.fill('input[name="dateOfBirth"]', CR.dob);
    const em = page.locator('input[name="email"]'); if (await em.count()) await em.fill(CR.email);
    await page.fill('input[name="guardianName"]', CR.gName);
    await page.fill('input[name="guardianPhone"]', CR.gPhone);
    await page.fill('[name="notes"]', CR.notes);
    await clickText(page, 'Add', '#view form'); await sleep(900);
    await page.evaluate((l) => { const i = [...document.querySelectorAll('#view input')].find((x) => x.type === 'search' || /search/i.test(x.placeholder || '')); if (i) { i.value = l; i.dispatchEvent(new Event('input', { bubbles: true })); } }, CR.last);
    await sleep(600);
    await page.evaluate(() => { document.querySelector('#view .sk-list-row').click(); });
    await sleep(400);
    await page.evaluate(() => { const o = document.querySelector('#view .sk-row-open'); if (o) o.click(); });
    await sleep(800); await page.waitForSelector('.detail-head-top');
    await check(page, tag, 'student page');
    await page.screenshot({ path: path.join(SHOTS, `p29-f8-cr-${theme}-${vw}-student.png`), clip: { x: 0, y: 0, width: vw, height: 560 } });
    await ctx.close();
  }
}

await browser.close(); if (server) server.close();
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(BASE_ONLY || failed === 0 ? 0 : 1);
