// proof/part29-hero-travel.mjs
//
// Real-browser proof that the collapsing hero completes its travel under the slim bar, or that the bar
// is not engaged where the page is too short for the hero to clear it. For each app (GbeseBook Home
// with a rich book, ClassRegister Home with a rich register) at 360, 320 and 1280px wide (light), and
// at 360px dark, it measures the rendered boxes:
//   (a) scrollY 0: the hero is whole (top 0, full height), and no hero text or figure is covered by the bar
//       (the topmost element at the centre of every hero text rect is inside the hero);
//   (b) mid-scroll: the same hit test holds on every hero text rect that is on screen;
//   (c) maximum scroll: the page's travel is complete. Either the bar is engaged, the page's scroll range
//       is at least the hero's height, the bar sits at top 0 (56px, opaque, square edge) and no part of the
//       hero is left on screen beneath it; or the bar is not engaged (display: none) and the hero is
//       uncovered. A bar engaged on a page whose range is shorter than the hero is a FAIL, never a skip;
//   (d) scrolling back to 0 restores the layout of (a) exactly.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-hero-travel.mjs
//   PROOF_SEED_GB / PROOF_SEED_CR   seed backups (default: <rig>/../seeds/*-rich.json)
//   PROOF_SHOTS   screenshot folder (default proof/part29-shots, files prefixed p29-f15-)
//   PROOF_APPS    comma list of apps to run (default both)
//   PROOF_BASE=1  report without asserting
//   PROOF_LIVE    live origin (e.g. https://lawoley.github.io/skelekit-dev): skips the local server
//   PROOF_PROXY   proxy server for the live origin
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = path.join(RIG, '..', 'seeds');
const SEED = { gbesebook: process.env.PROOF_SEED_GB || path.join(SEEDS, 'gbesebook-rich.json'), classregister: process.env.PROOF_SEED_CR || path.join(SEEDS, 'classregister-rich.json') };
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

async function openFresh(app, vw, theme) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: 844 }, deviceScaleFactor: 1, isMobile: vw < 600, hasTouch: vw < 600, serviceWorkers: 'block', colorScheme: theme, ignoreHTTPSErrors: true, ...(process.env.PROOF_PROXY ? { proxy: { server: process.env.PROOF_PROXY } } : {}) });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = LIVE ? await (async () => { const p = await ctx.newPage(); await p.goto(`${base}/apps/${app}/`, { waitUntil: 'networkidle' }); return p; })() : await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(SEED[app]); await sleep(app === 'classregister' ? 4000 : 2200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(900);
  return { ctx, page };
}

// Measured in the page. Instant scrolling, then the box of the hero and the bar and a hit test of the hero's text.
const probe = (page, y) => page.evaluate(async (y) => {
  document.documentElement.style.scrollBehavior = 'auto';
  window.scrollTo(0, y === 'max' ? 1e6 : y);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const doc = document.documentElement;
  const hero = document.querySelector('.app-header');
  const bar = document.querySelector('.app-slimbar');
  const hr = hero.getBoundingClientRect();
  const cs = getComputedStyle(bar);
  const engaged = cs.display !== 'none';
  const br = engaged ? bar.getBoundingClientRect() : null;
  // every text node and figure inside the hero that is on screen
  const covered = [];
  let tested = 0;
  const walker = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
  const rects = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.textContent.trim() || n.parentElement.closest('[hidden]')) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const q of r.getClientRects()) if (q.width > 1 && q.height > 1) rects.push({ q, t: n.textContent.trim().slice(0, 24) });
  }
  for (const { q, t } of rects) {
    const cx = q.left + q.width / 2, cy = q.top + q.height / 2;
    if (cy < 0 || cy > innerHeight || cx < 0 || cx > innerWidth) continue;
    tested++;
    const top = document.elementFromPoint(cx, cy);
    if (!top || !hero.contains(top)) covered.push(`${t} @${Math.round(cy)} under ${top ? top.className || top.tagName : 'nothing'}`);
  }
  const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/);
  const alpha = m ? (m[1].split(',')[3] === undefined ? 1 : parseFloat(m[1].split(',')[3])) : 0;
  return {
    scrollY: Math.round(scrollY * 100) / 100, range: doc.scrollHeight - doc.clientHeight, heroH: Math.round(hr.height * 100) / 100,
    heroTop: Math.round(hr.top * 100) / 100, heroBottom: Math.round(hr.bottom * 100) / 100, engaged,
    barTop: br ? Math.round(br.top * 100) / 100 : null, barH: br ? Math.round(br.height * 100) / 100 : null,
    alpha, radius: cs.borderTopLeftRadius, tested, covered,
  };
}, y);

const sameLayout = (a, b) => a.heroTop === b.heroTop && a.heroBottom === b.heroBottom && a.engaged === b.engaged && a.barTop === b.barTop && a.barH === b.barH;

const CASES = [['gbesebook', 360, 'light'], ['gbesebook', 320, 'light'], ['gbesebook', 1280, 'light'], ['gbesebook', 360, 'dark'],
               ['classregister', 360, 'light'], ['classregister', 320, 'light'], ['classregister', 1280, 'light'], ['classregister', 360, 'dark']];
const table = [];
// Wait until the page height has stopped changing (a view fills its list after it opens) and the bar has been evaluated.
async function settle(page) {
  let last = -1, same = 0;
  for (let i = 0; i < 40 && same < 3; i++) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    same = h === last ? same + 1 : 0; last = h; await sleep(150);
  }
  await sleep(150);
}
async function check(page, tag, app, vw, theme, view, shots) {
  await settle(page);
  const rest = await probe(page, 0);
  const mid = await probe(page, Math.round(Math.min(rest.range, rest.heroH) / 2));
  if (shots) await page.screenshot({ path: path.join(SHOTS, `p29-f15-${app}-${vw}-${theme}-${view}-mid.png`) });
  const maxed = await probe(page, 'max');
  if (shots) await page.screenshot({ path: path.join(SHOTS, `p29-f15-${app}-${vw}-${theme}-${view}-full.png`) });
  const back = await probe(page, 0);
  if (shots) await page.screenshot({ path: path.join(SHOTS, `p29-f15-${app}-${vw}-${theme}-${view}-rest.png`) });
  table.push({ tag, needed: Math.ceil(rest.heroH), range: maxed.range, engaged: maxed.engaged, atRest: rest.barTop, mid: mid.barTop, bottom: maxed.barTop });
  console.log(`NOTE ${tag}: hero ${rest.heroH}px, scroll needed ${Math.ceil(rest.heroH)}, maximum scroll ${maxed.range}, bar engaged ${maxed.engaged}; bar top at rest ${rest.barTop}, mid-scroll (y ${mid.scrollY}) ${mid.barTop}, at maximum scroll ${maxed.barTop}`);
  report(tag, '(a) scrollY 0: hero whole, nothing of it covered by the bar',
    rest.scrollY === 0 && rest.heroTop === 0 && rest.heroH >= 56 && rest.covered.length === 0 && rest.tested > 0 && (!rest.engaged || rest.barTop === Math.round((rest.heroBottom - 56) * 100) / 100),
    `tested ${rest.tested} text rects, covered ${JSON.stringify(rest.covered)}, bar top ${rest.barTop}, hero bottom ${rest.heroBottom}`);
  report(tag, '(b) mid-scroll: no hero text partially covered by the bar', mid.covered.length === 0, `y ${mid.scrollY}, tested ${mid.tested}, covered ${JSON.stringify(mid.covered)}`);
  report(tag, 'travel: the bar is not engaged, or the page scrolls at least as far as the hero is tall',
    !maxed.engaged || maxed.range >= Math.ceil(rest.heroH), `engaged ${maxed.engaged}, maximum scroll ${maxed.range}, hero ${rest.heroH}`);
  const pinned = maxed.engaged && maxed.barTop === 0 && maxed.barH === 56 && maxed.alpha === 1 && maxed.radius === '0px' && maxed.heroBottom <= 0 && maxed.scrollY === maxed.range;
  const idle = !maxed.engaged && maxed.covered.length === 0;
  report(tag, '(c) maximum scroll: bar at top 0, 56px, opaque, square, hero fully clear above it (or the bar is not engaged and the hero is uncovered)',
    pinned || idle, JSON.stringify({ scrollY: maxed.scrollY, engaged: maxed.engaged, barTop: maxed.barTop, barH: maxed.barH, alpha: maxed.alpha, radius: maxed.radius, heroBottom: maxed.heroBottom, covered: maxed.covered }));
  report(tag, '(d) back at scrollY 0 the layout is exactly the original', back.scrollY === 0 && sameLayout(rest, back), JSON.stringify({ rest: [rest.heroTop, rest.heroBottom, rest.barTop], back: [back.heroTop, back.heroBottom, back.barTop] }));
  return maxed;
}
for (const [app, vw, theme] of CASES.filter(([a]) => !process.env.PROOF_APPS || process.env.PROOF_APPS.split(',').includes(a))) {
  const { ctx, page } = await openFresh(app, vw, theme);
  const tag = `${app} ${vw}px ${theme}`;
  await check(page, `${tag} home`, app, vw, theme, 'home', true);
  // every other view that mounts the header: open each Home route in turn (a reload lands on Home again)
  const targets = await page.evaluate(() => [...document.querySelectorAll('.sk-home-pivot')].map((b) => b.dataset.viewTarget).filter(Boolean));
  let engagedSeen = 0;
  for (const t of targets) {
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(500);
    const ok = await page.evaluate((t) => { const b = document.querySelector(`.sk-home-pivot[data-view-target="${t}"]`); if (!b) return false; b.click(); return true; }, t);
    if (!ok) continue;
    await sleep(700);
    if (!(await page.evaluate(() => !!document.querySelector('.app-slimbar')))) continue;
    const m = await check(page, `${tag} view ${t}`, app, vw, theme, `view-${t}`, theme === 'light' && vw === 360);
    if (m.engaged) engagedSeen++;
  }
  console.log(`NOTE ${tag}: views where the bar engaged and pinned: ${engagedSeen} of ${targets.length}`);
  await ctx.close();
}
console.log('TABLE ' + JSON.stringify(table));
await browser.close(); if (server) server.close();
if (!BASE_ONLY) console.log(`TOTAL passed=${passed} failed=${failed}`);
process.exit(!BASE_ONLY && failed ? 1 : 0);
