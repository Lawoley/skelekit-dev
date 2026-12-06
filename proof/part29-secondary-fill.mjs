// proof/part29-secondary-fill.mjs
//
// Real-browser proof that the Secondary button fill stands off the page: in both apps, light and dark theme, at 360px,
// on views that carry real secondary buttons (Settings, Profile and the first list of each app), every visible
// secondary button is measured from its computed styles:
//   (a) fill against the computed page background: at least 1.35:1
//   (b) border against the page background: at least 2:1
//   (c) text against its fill: at least 4.5:1
//   (d) no page errors
// Secondary here is every .btn that is not primary, danger or a quiet text button, plus the sort control (.sk-sort-button),
// which paints from the same fill token. Each cell reports how many buttons it measured; a cell that measures none fails.
//
// Run (repo root):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-secondary-fill.mjs
//   AUDIT_REPO   the tree to serve and test (a scratch copy of an earlier commit shows the failure)
//   PROOF_LIVE=https://lawoley.github.io/skelekit-dev/   run against the published build (through PROOF_PROXY,
//                                                         default http://127.0.0.1:18080)
// Exit 0 only when every check passes.
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
const LIVE = process.env.PROOF_LIVE ? process.env.PROOF_LIVE.replace(/\/$/, '') : '';
const PROXY = process.env.PROOF_PROXY || 'http://127.0.0.1:18080';
const ORIGIN = LIVE || BASE;

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = LIVE ? null : await startServer();
const browser = await launch();

const measure = (page) => page.evaluate(() => {
  const vis = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return b.width > 0 && b.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { if (!a || !b) return null; const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const pageBg = parse(getComputedStyle(document.body).backgroundColor);
  const els = [...document.querySelectorAll('.btn, .sk-sort-button')].filter(vis)
    .filter((el) => !/btn-primary|btn-danger|btn-text/.test(el.className));
  return { pageBg: getComputedStyle(document.body).backgroundColor, btns: els.map((el) => {
    const cs = getComputedStyle(el);
    return { text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 30), cls: el.className.slice(0, 40),
      fill: cs.backgroundColor, fillRatio: ratio(parse(cs.backgroundColor), pageBg),
      borderRatio: ratio(parse(cs.borderTopColor), pageBg), textRatio: ratio(parse(cs.color), parse(cs.backgroundColor)) };
  }) };
});

const min = (xs) => xs.length ? Math.min(...xs) : null;
const f2 = (n) => (n === null ? 'n/a' : n.toFixed(3));

async function cell(app, scheme) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 844 }, deviceScaleFactor: 1, isMobile: true,
    hasTouch: true, serviceWorkers: 'block', colorScheme: scheme, ignoreHTTPSErrors: true,
    ...(LIVE ? { proxy: { server: PROXY } } : {}) });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${ORIGIN}/apps/${app}/`, { waitUntil: 'networkidle' });
  // The first-run setup screen carries its own secondary buttons (Skip for now, Restore).
  const all = [];
  all.push(['Setup', await measure(page)]);
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(500); }
  await page.waitForSelector('.sk-home-pivot', { timeout: 15000 });
  // First list view from Home (carries the Sort by control).
  await page.locator('.sk-home-pivot').first().click(); await sleep(600);
  all.push(['First list', await measure(page)]);
  await page.goBack().catch(() => {}); await sleep(400);
  if (!(await page.locator('.app-header__disc').count())) await page.goto(`${ORIGIN}/apps/${app}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.app-header__disc'); await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Profile', { exact: true }).first().click(); await sleep(600);
  all.push(['Profile', await measure(page)]);
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings'); await sleep(500);
  all.push(['Settings', await measure(page)]);
  await ctx.close();

  const btns = all.flatMap(([, m]) => m.btns);
  const bg = all[all.length - 1][1].pageBg;
  const tag = `${app} ${scheme}`;
  report(`${tag}: buttons measured`, btns.length >= 4,
    `${btns.length} secondary buttons (${all.map(([v, m]) => `${v} ${m.btns.length}`).join(', ')}); page ${bg}`);
  const a = btns.map((b) => b.fillRatio), b2 = btns.map((b) => b.borderRatio), c = btns.map((b) => b.textRatio);
  const weak = btns.filter((b) => b.fillRatio < 1.35).map((b) => `${b.text}:${f2(b.fillRatio)}`);
  report(`${tag}: (a) every secondary fill >= 1.35:1 against the page`, btns.length > 0 && weak.length === 0,
    `min ${f2(min(a))}${weak.length ? '; below: ' + [...new Set(weak)].slice(0, 6).join(' ') : ''}; fill ${[...new Set(btns.map((b) => b.fill))].join(' ')}`);
  report(`${tag}: (b) every border >= 2:1 against the page`, btns.length > 0 && min(b2) >= 2, `min ${f2(min(b2))}`);
  report(`${tag}: (c) every label >= 4.5:1 against its fill`, btns.length > 0 && min(c) >= 4.5, `min ${f2(min(c))}`);
  report(`${tag}: (d) no page errors`, errors.length === 0, errors.join(' | '));
}

for (const app of ['gbesebook', 'classregister']) for (const scheme of ['light', 'dark']) await cell(app, scheme);

await browser.close(); if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
