// proof/part37-class-report-table.mjs
//
// Owner report, 7 Dec 2026 (phone): on the Class Report (All subjects) the
// Average column gets cut off during sideways scroll and the Position column
// looks like a separate render. Cause: the held Name column could grow to
// 9.5rem (162px at the app's 17px root) while Average and Position took
// 94px each, so at full sideways scroll Average's left edge sat under the
// held column on narrower phones (24px hidden at 360px, 6px clearance at
// 390px) with no scroll left to reveal it; and the screen table had row
// rules only, so Average and Position merged into one wide band.
//
// This proof seeds the rich ClassRegister book, opens Class Report at
// 390/360/320px and checks: Average and Position both fully clear of the
// held Name column at full sideways scroll, Position inside the frame,
// column rules present, a sideways scroll released near a column edge
// settles on that edge (proximity snap), no page-level sideways scroll,
// and print still un-sticks the first column.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part37-class-report-table.mjs
//   PROOF_LIVE    live origin (e.g. https://lawoley.github.io/skelekit-dev)
//   PROOF_PROXY   proxy server for the live origin
//   PROOF_SHOTS   screenshot folder (default proof/part37-shots)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part37-shots');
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
const base = LIVE ? LIVE.replace(/\/$/, '') : '';

async function openClassReport(width) {
  const ctx = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true,
    ...(process.env.PROOF_PROXY ? { proxy: (() => { const u = new URL(process.env.PROOF_PROXY); return { server: `${u.protocol}//${u.host}`, username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) }; })() } : {}),
  });
  const page = LIVE
    ? await (async () => { const p = await ctx.newPage(); await p.goto(`${base}/apps/classregister/`, { waitUntil: 'networkidle' }); return p; })()
    : await openApp(ctx, '/apps/classregister/');
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click();
  await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(path.join(SEEDS, 'classregister-rich.json'));
  await sleep(4000);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(900);
  await page.locator('.sk-home-pivot').filter({ hasText: 'Scores' }).first().click(); await sleep(800);
  await page.getByText('Class Report', { exact: true }).first().click(); await sleep(1000);
  await page.waitForSelector('.sk-gt-scroll .sk-gt');
  return { ctx, page };
}

const measure = (page) => page.evaluate(() => {
  const w = document.querySelector('.sk-gt-scroll'), t = w.querySelector('.sk-gt');
  const wr = w.getBoundingClientRect();
  const heads = [...t.querySelectorAll('thead th')].map((th) => {
    const r = th.getBoundingClientRect();
    return { h: th.textContent, left: r.left - wr.left, right: r.right - wr.left, width: r.width,
      borderRight: getComputedStyle(th).borderRightWidth };
  });
  return { clientWidth: w.clientWidth, scrollWidth: w.scrollWidth, scrollLeft: w.scrollLeft,
    max: w.scrollWidth - w.clientWidth, heads,
    pageHScroll: document.documentElement.scrollWidth > window.innerWidth + 1 };
});

for (const width of [390, 360, 320]) {
  const { ctx, page } = await openClassReport(width);
  const rest = await measure(page);
  report(`${width}px: Class Report heads end Average, Position`,
    rest.heads.at(-2).h === 'Average' && rest.heads.at(-1).h === 'Position',
    rest.heads.map((h) => h.h).join('|'));
  report(`${width}px: table scrolls sideways inside its frame, page does not`,
    rest.max > 0 && !rest.pageHScroll, `max scroll ${Math.round(rest.max)}px`);

  await page.evaluate(() => { const w = document.querySelector('.sk-gt-scroll'); w.scrollLeft = w.scrollWidth; });
  await sleep(600);
  const end = await measure(page);
  const name = end.heads[0], avg = end.heads.at(-2), pos = end.heads.at(-1);
  report(`${width}px: at full sideways scroll Average is fully clear of the held Name column`,
    avg.left >= name.right - 1,
    `Name ${Math.round(name.left)}..${Math.round(name.right)}, Average ${Math.round(avg.left)}..${Math.round(avg.right)}`);
  report(`${width}px: Position sits inside the frame beside Average`,
    pos.right <= end.clientWidth + 2 && Math.abs(pos.left - avg.right) <= 1,
    `Position ${Math.round(pos.left)}..${Math.round(pos.right)} of ${end.clientWidth}`);
  report(`${width}px: Average carries a column rule (not one merged band)`,
    avg.borderRight === '1px', `border-right ${avg.borderRight}`);
  if (width === 390) {
    await page.evaluate(() => document.querySelector('.sk-gt-scroll').scrollIntoView({ block: 'center' }));
    await sleep(300);
    await page.screenshot({ path: path.join(SHOTS, 'class-report-end-390.png') });
  }

  // Release a scroll 30px past a middle column's snap edge: proximity
  // snap should settle back onto a column edge clear of the held column.
  const snapTarget = await page.evaluate(() => {
    const w = document.querySelector('.sk-gt-scroll');
    const midTh = [...w.querySelectorAll('thead th')][4];
    const held = w.querySelector('thead th').getBoundingClientRect().width;
    return midTh.offsetLeft - held;
  });
  await page.evaluate((t) => { document.querySelector('.sk-gt-scroll').scrollLeft = t + 30; }, snapTarget);
  await sleep(700);
  const settled = await measure(page);
  const edgeClear = settled.heads.slice(1).some((h) => Math.abs(h.left - settled.heads[0].right) <= 2);
  report(`${width}px: a scroll released near a column edge settles on the edge`,
    edgeClear || settled.scrollLeft >= settled.max - 1,
    `released ${Math.round(snapTarget + 30)}, settled ${Math.round(settled.scrollLeft)} (snap edge ${Math.round(snapTarget)}, max ${Math.round(settled.max)})`);

  if (width === 390) {
    await page.emulateMedia({ media: 'print' });
    const printPos = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.sk-gt th:first-child')).position);
    report('print: first column is not held', printPos === 'static', printPos);
    await page.emulateMedia({ media: 'screen' });
  }
  await ctx.close();
}

await browser.close();
if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
