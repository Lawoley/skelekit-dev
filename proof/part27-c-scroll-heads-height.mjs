// proof/part27-c-scroll-heads-height.mjs
//
// Real-browser proof for scrolling, page heads and page height, GbeseBook and ClassRegister, 390px and
// 360px, light and dark. Every view of both apps is opened from Home (and, to test the router, from a page
// scrolled to its bottom). From rendered boxes and sampled scroll positions it asserts, per view:
//   (a) scrolling: after a wheel to the bottom and a release, scrollY settles exactly at the bottom and does
//       not drift; wheeling up in steps, the position follows the gesture (no snap to 0 or to a collapse
//       point); a scripted scrollTo lands where it is sent (clamped to the page's end)
//   (b) the bar: once the hero has scrolled off the bar is pinned at the top, opaque (alpha 1, square edge),
//       and the topmost thing over its whole box (nothing ghosts through it); at the pin point the page's first
//       element sits at or below the bar's bottom edge (the head never crowds the bar). Mid-scroll screenshots
//       are saved. Content that has scrolled beneath the bar is hidden by it, which is what a pinned bar does.
//   (c) every view opens at scrollY 0 from a scrolled position, and is still at 0 at 0 ms, 500 ms and 2000 ms;
//       going back Home from a scrolled page also lands at 0
//   (d) page heads: the distance from the top of the view to where the page's content begins is no greater
//       than the figure measured on the base build (PROOF_HEADS_BASELINE) and than the figures recorded for the
//       reported defect; the always-open chooser blocks owned by a separate piece of work are recorded apart
//   (e) page height: the footer starts less than 40px below the last element of the page, Home included
//   plus: no sideways overflow, the kit holds no scroll-snap rule, no scroll listener and no scrollIntoView.
//
// Supersedes the snap resting-state and view-minimum-height assertions of proof/part20-slimbar-scroll.mjs and
// the retired bar-layout proof (the current bar proof is proof/part25-blue-tab.mjs): the page no longer snaps and no longer has a minimum height.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part27-c-scroll-heads-height.mjs
//   PROOF_SHOTS            screenshot folder (default proof/part27-c-shots)
//   PROOF_DUMP=file        write every measurement as JSON (used on the base build and on this tree)
//   PROOF_MODE=measure     report without asserting (used once on the base build); exit 0
//   PROOF_HEADS_BASELINE   JSON written by PROOF_DUMP on the base build; head heights must not exceed it
//   PROOF_HEADS_ONLY=1     measure heads and heights only (no scrolling sections)
//   PROOF_WIDTHS=390,360   widths to run; PROOF_ONLY=gb,cr   apps to run (gb, gbbig, cr); PROOF_VIEWS=a,b   views to run
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp, REPO } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const BIG = process.env.AUDIT_BIG || path.join(RIG, '..', 'p27', 'gbesebook-big.json');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part27-c-shots');
const MEASURE_ONLY = process.env.PROOF_MODE === 'measure';
const BASE = process.env.PROOF_HEADS_BASELINE ? JSON.parse(fs.readFileSync(process.env.PROOF_HEADS_BASELINE, 'utf8')) : null;
const WIDTHS = (process.env.PROOF_WIDTHS || '390,360').split(',').map(Number);
const VIEWS_ONLY = process.env.PROOF_VIEWS ? process.env.PROOF_VIEWS.split(',') : null;
const HEADS_ONLY = !!process.env.PROOF_HEADS_ONLY; // skip the scrolling sections (used for the 360px base measurement)
const ONLY = (process.env.PROOF_ONLY || 'gb,gbbig,cr').split(',');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const M = {}; // every measurement, keyed app|width|theme|view
function report(tag, name, ok, detail = '') {
  if (MEASURE_ONLY) { console.log(`MEAS ${tag}: ${name}${detail ? ' — ' + detail : ''}`); return; }
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const DATASETS = [
  ['gb', 'gbesebook', path.join(SEEDS, 'gbesebook-rich.json')],
  ['gbbig', 'gbesebook', BIG],
  ['cr', 'classregister', path.join(SEEDS, 'classregister-rich.json')],
].filter(([k]) => ONLY.includes(k));

// ---- page-side helpers --------------------------------------------------------------------------------
const CLICK_TEXT = `((text, scope) => {
  const root = document.querySelector(scope || '#view'); if (!root) return false;
  const els = [...root.querySelectorAll('button, a, .sk-option, [role="button"]')];
  const el = els.find((e) => (e.textContent || '').replace(/\\s+/g, ' ').trim() === text) || els.find((e) => (e.textContent || '').replace(/\\s+/g, ' ').trim().includes(text));
  if (!el) return false; el.click(); return true;
})`;
const CLICK_SEL = `((sel) => { const el = document.querySelector(sel); if (!el) return false; el.click(); return true; })`;

// Where the page's content begins, per view (selector inside #view; null = the last child).
const CONTENT = {
  customers: '.sk-list', entries: '#view > div:nth-child(4)', owing: '.sk-list-rows', reports: '.sk-report-statement-section',
  history: '.balance-card, .sk-list-empty', addEntries: '#view > div:nth-child(2)', recordPayment: '#view > div:nth-child(2)',
  pupils: '.sk-list', subjects: '.sk-list', attendance: '.sk-attendance-saved', scores: null,
  customer: '.sk-list, .sk-order-card, .sk-list-rows, .balance-card, .sk-orders', pupil: '.sk-list, .sk-list-rows, .sk-score-line',
};
// The figures recorded for the reported defect (390px, from the base build): the head may not exceed them.
const REPORTED = { history: 453, attendance: 506, pupils: 235, pupil: 414, owing: 274, entries: 141, reports: 550, scores: 307 };
// Always-open chooser blocks owned by a separate piece of work: recorded, not fixed, here.
const CHOOSERS = { 'class-report': '.sk-option-list', 'session-report': '.sk-option-list' };

const MEASURE = `((contentSel, chooserSel) => {
  const view = document.querySelector('#view');
  const vr = view.getBoundingClientRect();
  const vTop = vr.top + scrollY + (parseFloat(getComputedStyle(view).paddingTop) || 0); // the content's own top, below the view's padding
  let c = null;
  if (contentSel) { c = [...view.querySelectorAll(contentSel)].find((e) => e.getClientRects().length) || null; }
  else { const kids = [...view.children].filter((e) => e.getClientRects().length); c = kids[kids.length - 1] || null; }
  const head = c ? Math.round(c.getBoundingClientRect().top + scrollY - vTop) : null;
  // the lowest rendered, in-flow thing in the page content
  let last = 0;
  for (const e of view.querySelectorAll('*')) {
    if (!e.getClientRects().length) continue;
    const cs = getComputedStyle(e);
    if (cs.position === 'absolute' || cs.position === 'fixed' || cs.visibility === 'hidden') continue;
    if (e.closest('[hidden], .sk-print-doc, .sk-disc-menu')) continue;
    let clipped = false; // inside a scrolling box: the box is counted, what it holds scrolls within it
    for (let p = e.parentElement; p && p !== view; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') { clipped = true; break; } }
    if (clipped) continue;
    const r = e.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) continue;
    last = Math.max(last, r.bottom + scrollY);
  }
  const foot = document.querySelector('footer.sk-footer-note');
  const footTop = foot ? foot.getBoundingClientRect().top + scrollY : null;
  const chooser = chooserSel ? view.querySelector(chooserSel) : null;
  const hero = document.querySelector('.app-header').getBoundingClientRect();
  return {
    head, vTop: Math.round(vTop), last: Math.round(last), footTop: footTop === null ? null : Math.round(footTop), gap: footTop === null ? null : Math.round(footTop - last),
    docH: document.documentElement.scrollHeight, vh: innerHeight, iw: innerWidth, sw: document.documentElement.scrollWidth,
    heroBottom: Math.round(hero.bottom + scrollY), slimH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--slim-h')) || 0,
    chooser: chooser ? Math.round(chooser.getBoundingClientRect().height) : null,
    h1: (view.querySelector('h1') || {}).textContent || '', sy: scrollY,
  };
})`;

const BAR = `(() => {
  const bar = document.querySelector('.app-slimbar'); const r = bar.getBoundingClientRect(); const cs = getComputedStyle(bar);
  const m = /rgba?\\(([^)]+)\\)/.exec(cs.backgroundColor); const parts = m ? m[1].split(',').map(Number) : [];
  const alpha = parts.length === 4 ? parts[3] : 1;
  let covered = 0, total = 0, bad = '';
  for (let i = 1; i <= 8; i++) for (let j = 1; j <= 3; j++) {
    const x = r.left + r.width * i / 9, y = r.top + r.height * j / 4; total++;
    const t = document.elementFromPoint(x, y);
    if (t && (bar === t || bar.contains(t) || t.closest('.sk-disc-menu'))) covered++; else bad = t ? t.tagName + '.' + t.className : 'none';
  }
  const view = document.querySelector('#view');
  // elements of the page whose box meets the bar's box
  const meets = [...view.querySelectorAll('*')].filter((e) => { const q = e.getBoundingClientRect(); return q.height && q.width && q.bottom > r.top + 1 && q.top < r.bottom - 1 && getComputedStyle(e).position !== 'fixed'; }).length;
  return { top: r.top, bottom: r.bottom, h: r.height, bg: cs.backgroundColor, alpha, radius: cs.borderBottomLeftRadius, covered, total, bad, meets, pos: cs.position };
})()`;

const server = await startServer();
const browser = await launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- static checks on the kit ----------------------------------------------------------------------
{
  const css = fs.readFileSync(path.join(REPO, 'kit/shell.css'), 'utf8');
  const slim = fs.readFileSync(path.join(REPO, 'kit/slimbar.js'), 'utf8');
  const nav = fs.readFileSync(path.join(REPO, 'kit/nav.js'), 'utf8');
  const apps = ['gbesebook', 'classregister'].map((a) => fs.readFileSync(path.join(REPO, 'apps', a, 'app.js'), 'utf8')).join('\n');
  const kitJs = fs.readdirSync(path.join(REPO, 'kit')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(REPO, 'kit', f), 'utf8')).join('\n');
  report('kit', 'the stylesheet holds no scroll-snap rule', !/scroll-snap-(type|align)\s*:/.test(css));
  report('kit', 'the stylesheet gives the view no minimum height', !/\.view\s*\{[^}]*min-height\s*:\s*calc/.test(css));
  report('kit', 'no snap target element is built', !/app-slimbar-snap/.test(slim + css));
  report('kit', 'the bar has an opaque background colour and a square edge', /\.app-slimbar \{[^}]*background-color: #0D2B52[^}]*border-radius: 0/s.test(css));
  report('kit', 'the router returns every opened view to the top', /window\.scrollTo\(0, 0\)/.test(nav) && /toTop\(\)/.test(nav));
  report('kit', 'no scrollIntoView anywhere in the kit or the apps', !/scrollIntoView/.test(kitJs + apps));
  report('kit', 'no scroll listener anywhere in the kit or the apps', !/addEventListener\(\s*['"]scroll['"]/.test(kitJs + apps));
}

for (const vw of WIDTHS) for (const [key, app, seed] of DATASETS) for (const theme of ['light', 'dark']) {
  if (key === 'gbbig' && vw !== 390) continue;
  const tag = `${key} ${vw}px ${theme}`;
  const ctx = await browser.newContext({ viewport: { width: vw, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: theme });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await sleep(app === 'classregister' ? 4000 : 2200);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(900);
  await page.mouse.move(vw / 2, 400);
  // Screenshots are kept for the 390px runs of the rich seeds only (the others are measured, not photographed).
  const shot = (n) => (vw === 390 && key !== 'gbbig') ? page.screenshot({ path: path.join(SHOTS, `${key}-${theme}-${vw}-${n}.png`) }) : Promise.resolve();
  const sy = () => page.evaluate(() => window.scrollY);
  const click = async (text, scope) => { const ok = await page.evaluate(`${CLICK_TEXT}(${JSON.stringify(text)}, ${JSON.stringify(scope || '#view')})`); await sleep(650); return ok; };
  const clickSel = async (sel) => { const ok = await page.evaluate(`${CLICK_SEL}(${JSON.stringify(sel)})`); await sleep(650); return ok; };
  const toBottom = async () => { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(200); };
  const pivot = (id) => () => clickSel(`.sk-home-pivot[data-view-target="${id}"]`);
  const discRow = (label) => async () => { await clickSel('.app-header .app-header__disc'); return click(label, '.sk-disc-menu'); };
  const goHome = async () => {
    for (let i = 0; i < 8 && !(await page.locator('.sk-home').count()); i++) {
      await toBottom();
      const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); return !!b; });
      if (!ok) break; await sleep(650);
    }
    await page.waitForSelector('.sk-home');
  };

  const RECIPES = app === 'gbesebook' ? [
    ['customers', [pivot('customers')]],
    ['customer', [pivot('customers'), () => clickSel('#view .sk-list-row'), () => clickSel('#view .sk-row-open')]],
    ['statement', [pivot('customers'), () => clickSel('#view .sk-list-row'), () => clickSel('#view .sk-row-open'), () => click('Statement', '#view .detail-actions')]],
    ['addEntries', [pivot('addEntries')]],
    ['recordPayment', [pivot('recordPayment')]],
    ['entries', [pivot('entries')]],
    ['owing', [pivot('owing')]],
    ['reports', [pivot('reports')]],
    ['history', [pivot('history')]],
    ['profile', [discRow('Profile')]],
    ['settings', [discRow('Settings')]],
  ] : [
    ['pupils', [pivot('pupils')]],
    ['pupil', [pivot('pupils'), () => clickSel('#view .sk-list-row'), () => clickSel('#view .sk-row-open')]],
    ['pupil-report', [pivot('pupils'), () => clickSel('#view .sk-list-row'), () => clickSel('#view .sk-row-open'), () => click('View Report')]],
    ['subjects', [pivot('subjects')]],
    ['attendance', [pivot('attendance')]],
    ['scores', [pivot('scores')]],
    ['class-report', [pivot('scores'), () => click('Class Report')]],
    ['summary', [pivot('summary')]],
    ['session-report', [pivot('scores'), () => clickSel('#view button[aria-expanded]'), () => click('Whole Session Report')]],
    ['pupil-annual-report', [pivot('scores'), () => clickSel('#view button[aria-expanded]'), () => click('Whole Session Report'), () => click('— Annual Report')]],
    ['profile', [discRow('Profile')]],
    ['settings', [discRow('Settings')]],
  ];

  // ---- Home first ----
  const views = [['home', []], ...RECIPES];
  for (const [view, steps] of views) {
    if (VIEWS_ONLY && !VIEWS_ONLY.includes(view)) continue;
    await goHome();
    await page.evaluate(() => window.scrollTo(0, 0)); await sleep(150);
    let ok = true;
    for (let i = 0; i < steps.length; i++) {
      if (i === steps.length - 1) { await toBottom(); } // the last step is taken from a scrolled page
      if (!(await steps[i]())) { ok = false; break; }
    }
    const k = `${key}|${vw}|${theme}|${view}`;
    const vtag = `${tag} ${view}`;
    if (!ok) { report(vtag, 'the view can be reached', false, 'navigation step failed'); continue; }
    // (c) at the top at 0 ms, 500 ms, 2000 ms
    const s0 = await sy(); await sleep(500); const s5 = await sy(); await sleep(1500); const s20 = await sy();
    if (view !== 'home') report(vtag, '(c) opens at the top and stays there (0 / 500 / 2000 ms)', s0 === 0 && s5 === 0 && s20 === 0, `${s0} / ${s5} / ${s20}`);
    else report(vtag, '(c) Home opens at the top and stays there (0 / 500 / 2000 ms)', s0 === 0 && s5 === 0 && s20 === 0, `${s0} / ${s5} / ${s20}`);
    const m = await page.evaluate(`${MEASURE}(${JSON.stringify(CONTENT[view] === undefined ? undefined : CONTENT[view])}, ${JSON.stringify(CHOOSERS[view] || null)})`);
    M[k] = { ...m };
    report(vtag, 'no sideways overflow', m.sw <= m.iw, `scrollWidth ${m.sw} / ${m.iw}`);
    // (e) page height
    if (m.gap !== null) report(vtag, '(e) the footer follows the content directly (under 40px)', m.gap >= 0 && m.gap < 40, `gap ${m.gap}px, document ${m.docH}`);
    // (d) heads
    if (m.head !== null && CONTENT[view] !== undefined && view !== 'home') {
      const before = BASE && BASE[k] ? BASE[k].head : null;
      if (before !== null) report(vtag, '(d) the head is no taller than on the base build', m.head <= before, `${m.head}px (base ${before}px)`);
      if (vw === 390 && REPORTED[view]) report(vtag, '(d) the head is no taller than the reported figure', m.head <= REPORTED[view], `${m.head}px (reported ${REPORTED[view]}px)`);
    }
    if (m.chooser !== null) console.log(`NOTE ${vtag}: chooser block recorded separately, ${m.chooser}px tall`);

    // (a) scrolling
    const range = m.docH - m.vh;
    M[k].range = range;
    if (HEADS_ONLY) { /* heads and heights only */ }
    else if (range > 40) {
      await page.mouse.move(2, 420); // the page's own gutter, never over a scrolling list box
      await page.mouse.wheel(0, 200000); await sleep(1300);
      const b1 = await sy(); await sleep(1100); const b2 = await sy();
      const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      report(vtag, '(a) after a wheel to the bottom and release the page rests exactly at the bottom', b1 === b2 && Math.abs(b2 - maxY) <= 1, `${b1} then ${b2} (bottom ${maxY})`);
      M[k].bottom = [b1, b2, maxY];
      // (b) at the bottom the hero is gone when the page is long enough
      const bar = await page.evaluate(BAR);
      const pinned = m.heroBottom <= b2;
      if (pinned) {
        report(vtag, '(b) the bar is pinned at the top, opaque and square-edged', bar.top === 0 && bar.alpha === 1 && /^(0px|0)$/.test(bar.radius) && bar.bg !== 'rgba(0, 0, 0, 0)', `top ${bar.top} bg ${bar.bg} radius ${bar.radius}`);
        report(vtag, '(b) nothing shows through or over the bar (bar topmost across its whole box)', bar.covered === bar.total, `${bar.covered}/${bar.total} ${bar.bad}`);
        if (['customers', 'entries', 'pupils', 'scores', 'owing', 'history'].includes(view) || view === 'home') await shot(`${view}-bottom`);
      } else {
        // A page that cannot carry the hero all the way off is no longer a silent pass: the bar must then be out of the page.
        const engaged = await page.evaluate(() => getComputedStyle(document.querySelector('.app-slimbar')).display !== 'none');
        report(vtag, '(b) a page too short for the hero to clear the bar leaves the bar out, never resting half-way under the hero', !engaged, `bottom ${b2}, hero bottom ${m.heroBottom}, bar engaged ${engaged}`);
      }
      // wheel up in steps
      let prev = b2, follows = true; const trace = [b2];
      for (let i = 0; i < 4 && prev > 0; i++) {
        await page.mouse.wheel(0, -150); await sleep(800);
        const y = await sy(); trace.push(y);
        const want = Math.max(0, prev - 150);
        if (Math.abs(y - want) > 3) follows = false;
        prev = y;
        if (i === 1 && pinned) await shot(`${view}-midscroll`);
      }
      report(vtag, '(a) wheeling up follows the gesture, 150px a step, no snap', follows, trace.join(' > '));
      M[k].up = trace;
      // programmatic scroll lands where it is sent
      const target = Math.min(700, maxY);
      await page.evaluate((t) => window.scrollTo(0, t), target); await sleep(500);
      const pt = await sy();
      report(vtag, '(a) scrollTo lands where it is sent', Math.abs(pt - target) <= 1, `sent ${target}, landed ${pt}`);
      await page.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
    } else {
      report(vtag, '(a) the page fits the screen: nothing to scroll, no forced movement', range <= 40, `range ${range}px`);
      const engagedFit = await page.evaluate(() => getComputedStyle(document.querySelector('.app-slimbar')).display !== 'none');
      report(vtag, '(b) a page that fits the screen leaves the bar out (its pin point is out of reach)', !engagedFit || range >= m.heroBottom, `range ${range}px, hero bottom ${m.heroBottom}, bar engaged ${engagedFit}`);
    }
    // (b) at the pin point the first element clears the bar
    if (!HEADS_ONLY) {
      const pinY = Math.max(0, m.heroBottom - m.slimH);
      if (pinY <= range) {
        await page.evaluate((t) => window.scrollTo(0, t), pinY); await sleep(350);
        const r = await page.evaluate(() => {
          const bar = document.querySelector('.app-slimbar').getBoundingClientRect();
          const first = [...document.querySelector('#view').children].find((e) => e.getClientRects().length && e.getBoundingClientRect().height > 0);
          return { barBottom: bar.bottom, firstTop: first ? first.getBoundingClientRect().top : null };
        });
        if (r.firstTop !== null) report(vtag, '(b) at the pin point the page head sits clear of the bar', r.firstTop >= r.barBottom - 1, `head top ${Math.round(r.firstTop)} / bar bottom ${Math.round(r.barBottom)}`);
        await page.evaluate(() => window.scrollTo(0, 0)); await sleep(200);
      } else {
        const engaged = await page.evaluate(() => getComputedStyle(document.querySelector('.app-slimbar')).display !== 'none');
        report(vtag, '(b) the pin point is out of reach, so the bar must be out of the page', !engaged, `pin point ${pinY}, range ${range}, bar engaged ${engaged}`);
      }
    }
    if (['home', 'history', 'entries', 'customers', 'pupils', 'attendance', 'scores', 'owing', 'reports', 'pupil', 'customer', 'class-report', 'session-report'].includes(view)) await shot(`${view}-top`);
  }
  // (c) going back Home from a scrolled page lands at the top
  if (!VIEWS_ONLY) {
    const first = RECIPES[0];
    await goHome();
    for (const st of first[1]) await st();
    await toBottom();
    await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /^← (Home|Back)$/.test(x.textContent.trim())); if (b) b.click(); });
    await sleep(100); const a = await sy(); await sleep(500); const b = await sy(); await sleep(1500); const c = await sy();
    report(tag, '(c) back to Home from a scrolled page opens Home at the top (0 / 500 / 2000 ms)', a === 0 && b === 0 && c === 0, `${a} / ${b} / ${c}`);
  }
  await ctx.close();
}

await browser.close(); server.close();
if (process.env.PROOF_DUMP) fs.writeFileSync(process.env.PROOF_DUMP, JSON.stringify(M, null, 1));
if (MEASURE_ONLY) { console.log('measure mode: done'); process.exit(0); }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
