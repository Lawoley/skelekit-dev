// proof/part25-blue-tab.mjs
//
// Part 25 — real-browser proof for the blue tab (the dark blue header band).
// The tab is checked in both forms (expanded hero, pinned slim/collapsed bar),
// in both apps, light and dark, at 360px, 320px and 1280px.
//
// Target state (the former layout, restored, with only border and spacing
// corrected on it):
//   * Collapsed bar, every width: ONE row, in order left to right — the name
//     at the left, the two figure blocks side by side in the middle in their
//     own bordered sections, the status dot and the profile picture at the
//     right end. The name is NOT centred. Arrangement, order and sectioning
//     are the same at every width; only the scale changes.
//   * Each figure's title sits CENTRED under its figure (measured: the
//     title's centre against the figure's centre, within 1px), in the hero
//     and in the collapsed bar, in both apps.
//   * Figure sections are clearly bordered/separated: each figure block
//     carries a visible border on at least one side, neighbouring sections
//     never touch, nothing overlaps, nothing spills outside the bar.
//   * The figures themselves, the copy, the Part 16 shortening in the slim
//     bar and the native sticky collapse are unchanged.
//
// Run (repo root): AUDIT_REPO=/path/to/build-run-copy AUDIT_RIG=/path/to/audit-v2/rig node proof/part25-blue-tab.mjs
// PROOF_SHOTS sets the screenshot folder (default proof/part25-shots).
// Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part25-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const today = new Date().toISOString().slice(0, 10);
const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
cr.data.Attendance = cr.data.Pupil.map((p, i) => ({ id: i + 1, pupil: p.id, date: today, status: 'present' }));
const crFile = path.join(os.tmpdir(), 'p25-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));
const apps = [
  ['gbesebook', path.join(SEEDS, 'gbesebook-p16.json')],
  ['classregister', crFile],
];

const R = `(e) => { const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), cx: +(r.left + r.width / 2).toFixed(1), cy: +(r.top + r.height / 2).toFixed(1) }; }`;

// Hero: title, dot, disc, and each headline unit's value/label centres.
const MEASURE_HERO = `(() => {
  const R = ${R};
  const header = document.querySelector('.app-header');
  const title = header.querySelector('.app-header__title');
  const dot = header.querySelector('.offline-indicator');
  const disc = header.querySelector('.app-header__disc');
  const units = [...header.querySelectorAll('.app-hero__unit, .app-hero__second')].map((u) => {
    const v = u.querySelector('.app-hero__headline-value, .app-hero__second-value');
    const l = u.querySelector('.app-hero__headline-label, .app-hero__second-label');
    return { value: v ? R(v) : null, label: l ? R(l) : null, text: v ? v.textContent.trim() : '' };
  });
  const headline = header.querySelector('.app-hero__headline');
  return { header: R(header), title: title ? R(title) : null, dot: dot ? R(dot) : null, disc: disc ? R(disc) : null, units,
    headline: headline ? R(headline) : null, wide: window.innerWidth >= 601,
    titleAlign: title ? getComputedStyle(title).textAlign : null };
})()`;

// Collapsed bar: one row, order, borders, title centring, no overlap/spill.
const MEASURE_BAR = `(() => {
  const R = ${R};
  const bar = document.querySelector('.app-slimbar');
  const cs = getComputedStyle(bar);
  const bb = bar.getBoundingClientRect();
  const name = bar.querySelector('.app-slimbar__name');
  const figs = [...bar.querySelectorAll('.app-slimbar__figure')].map((f) => {
    const v = f.querySelector('.app-slimbar__value');
    const l = f.querySelector('.app-slimbar__label');
    const fc = getComputedStyle(f);
    return { box: R(f), value: v ? R(v) : null, label: l ? R(l) : null,
      borderL: parseFloat(fc.borderLeftWidth), borderR: parseFloat(fc.borderRightWidth),
      text: f.textContent.trim() };
  });
  const dot = bar.querySelector('.app-slimbar__dot');
  const disc = bar.querySelector('.app-header__disc');
  const els = [['name', name], ...figs.map((f, i) => ['figure' + (i + 1), null]), ['dot', dot], ['disc', disc]];
  const boxes = [];
  if (name) boxes.push(['name', R(name)]);
  figs.forEach((f, i) => boxes.push(['figure' + (i + 1), f.box]));
  if (dot) boxes.push(['dot', R(dot)]);
  if (disc) boxes.push(['disc', R(disc)]);
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i][1], b = boxes[j][1];
    if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) overlaps.push(boxes[i][0] + 'x' + boxes[j][0]);
  }
  return { bar: { l: +bb.left.toFixed(1), r: +bb.right.toFixed(1), t: +bb.top.toFixed(1), b: +bb.bottom.toFixed(1), w: +bb.width.toFixed(1), h: +bb.height.toFixed(1) },
    padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight),
    name: name ? R(name) : null, nameAlign: name ? getComputedStyle(name).textAlign : null,
    figs, dot: dot ? R(dot) : null, disc: disc ? R(disc) : null, overlaps,
    docScrollW: document.documentElement.scrollWidth, vw: window.innerWidth };
})()`;

const server = await startServer();
const browser = await launch();
try {
  for (const vw of [360, 320, 1280]) for (const [app, seed] of apps) for (const theme of ['light', 'dark']) {
    const tag = `${app} ${vw}px ${theme}`;
    const phone = vw <= 480;
    const ctx = await browser.newContext({ viewport: { width: vw, height: phone ? 740 : 800 }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
    await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
    const page = await openApp(ctx, `/apps/${app}/`);
    page.on('dialog', (d) => d.accept());
    const skip = page.getByText('Skip for now').first();
    if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
    await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
    await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
    await page.locator('input[type="file"]').first().setInputFiles(seed); await page.waitForTimeout(app === 'classregister' ? 4000 : 2000);
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await page.waitForTimeout(900);

    // --- Hero (unscrolled) ---
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
    const hero = await page.evaluate(MEASURE_HERO);
    await page.screenshot({ path: path.join(SHOTS, `${app}-${vw}-${theme}-hero.png`) });
    // Title at the left of the hero.
    report(tag, 'hero: title starts at the hero left padding', !!hero.title && hero.title.l <= hero.header.l + 26,
      hero.title ? `title.l=${hero.title.l} header.l=${hero.header.l}` : 'no title');
    // Disc and dot share the hero's top row, disc to the right of the dot.
    // (Wide: the grid's third column is widened by the spanning headline, so
    // the disc does not touch the right padding; the headline's right edge
    // does. That is the former layout, measured at e8cd7e7's CSS.)
    report(tag, 'hero: disc sits in the top row, right of the dot', !!hero.disc && !!hero.dot &&
      hero.disc.l > hero.dot.r && Math.abs(hero.disc.t - hero.dot.t) <= 12,
      hero.disc && hero.dot ? `dot=[${hero.dot.l},${hero.dot.r}] disc=[${hero.disc.l},${hero.disc.r}]` : 'no disc/dot');
    if (hero.wide) {
      report(tag, 'hero: headline ends at the hero right padding', !!hero.headline && hero.headline.r >= hero.header.r - 26,
        hero.headline ? `headline.r=${hero.headline.r} header.r=${hero.header.r}` : 'no headline');
    } else {
      report(tag, 'hero: disc ends at the hero right padding', !!hero.disc && hero.disc.r >= hero.header.r - 18,
        hero.disc ? `disc.r=${hero.disc.r} header.r=${hero.header.r}` : 'no disc');
    }
    // Each hero figure title centred under its figure.
    for (const [i, u] of hero.units.entries()) {
      if (!u.value || !u.label) { report(tag, `hero: figure ${i + 1} has value and label`, false, JSON.stringify(u)); continue; }
      const off = Math.abs(u.label.cx - u.value.cx);
      report(tag, `hero: figure ${i + 1} title centred under its figure (${u.text})`, off <= 1, `offset=${off.toFixed(1)}px value.cx=${u.value.cx} label.cx=${u.label.cx}`);
    }

    // --- Collapsed bar (scroll past the hero, settled) ---
    const W = vw; const H0 = phone ? 740 : 800; let usedH = H0; let pinned = false;
    for (const h of [H0, 640, 560, 480, 420]) {
      await page.setViewportSize({ width: W, height: h }); await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, document.querySelector('.app-header').offsetHeight + 120));
      await page.waitForTimeout(900); usedH = h;
      pinned = await page.evaluate(() => Math.abs(document.querySelector('.app-slimbar').getBoundingClientRect().top) < 1);
      if (pinned) break;
    }
    const m = await page.evaluate(MEASURE_BAR);
    await page.screenshot({ path: path.join(SHOTS, `${app}-${vw}-${theme}-bar.png`) });
    report(tag, 'bar: pinned at the top after scroll', pinned, `usedH=${usedH}`);
    // One row: every section shares one centre line.
    const centres = [m.name, ...m.figs.map((f) => f.box), m.dot, m.disc].filter(Boolean).map((b) => b.cy);
    const rowSpread = centres.length ? Math.max(...centres) - Math.min(...centres) : 999;
    report(tag, 'bar: one row, all sections on one centre line', rowSpread <= 2, `spread=${rowSpread.toFixed(1)}px`);
    // Order left to right: name, figure 1, figure 2, dot, disc.
    const order = [m.name, ...m.figs.map((f) => f.box), m.dot, m.disc].filter(Boolean);
    let inOrder = true; for (let i = 1; i < order.length; i++) if (order[i].l < order[i - 1].r - 0.5) inOrder = false;
    report(tag, 'bar: order is name, figures, dot, picture left to right', inOrder,
      order.map((b) => `[${b.l},${b.r}]`).join(' '));
    // Name at the left, not centred.
    report(tag, 'bar: name at the left, not centred', !!m.name && m.nameAlign === 'left' && m.name.l <= m.bar.l + m.padL + 1,
      m.name ? `name.l=${m.name.l} bar.l=${m.bar.l} padL=${m.padL} align=${m.nameAlign}` : 'no name');
    // Dot and picture at the right end.
    report(tag, 'bar: picture ends at the bar right padding', !!m.disc && m.disc.r >= m.bar.r - m.padR - 1,
      m.disc ? `disc.r=${m.disc.r} bar.r=${m.bar.r} padR=${m.padR}` : 'no disc');
    // Figure sections bordered and separated, nothing touching.
    for (const [i, f] of m.figs.entries()) {
      report(tag, `bar: figure ${i + 1} carries a visible border`, f.borderL >= 1 || f.borderR >= 1,
        `borderL=${f.borderL} borderR=${f.borderR} (${f.text})`);
    }
    for (let i = 1; i < m.figs.length; i++) {
      const gap = m.figs[i].box.l - m.figs[i - 1].box.r;
      report(tag, `bar: figure ${i} and ${i + 1} separated, not touching`, gap >= 1, `gap=${gap.toFixed(1)}px`);
    }
    report(tag, 'bar: no two sections overlap', m.overlaps.length === 0, m.overlaps.join(',') || 'none');
    report(tag, 'bar: nothing spills outside the bar or the viewport',
      m.figs.every((f) => f.box.l >= m.bar.l - 0.5 && f.box.r <= m.bar.r + 0.5) && m.docScrollW <= m.vw + 0.5,
      `scrollW=${m.docScrollW} vw=${m.vw}`);
    // Each bar figure title centred under its figure (measured, not eyeballed).
    for (const [i, f] of m.figs.entries()) {
      if (!f.value || !f.label) { report(tag, `bar: figure ${i + 1} has value and label`, false, f.text); continue; }
      const off = Math.abs(f.label.cx - f.value.cx);
      report(tag, `bar: figure ${i + 1} title centred under its figure (${f.text})`, off <= 1, `offset=${off.toFixed(1)}px value.cx=${f.value.cx} label.cx=${f.label.cx}`);
    }
    await ctx.close();
  }
} finally {
  await browser.close(); server.close();
}
console.log(`\nPart 25 blue tab: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
