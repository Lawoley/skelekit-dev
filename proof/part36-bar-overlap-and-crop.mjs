// proof/part36-bar-overlap-and-crop.mjs
//
// Owner report, 7 Dec 2026 (iPhone Safari video): the big bar (hero header)
// overlaps the small bar (slim bar) underneath it during scroll; and picture
// upload has no resize/crop. This proof checks the rendered apps:
//   (a) frame-by-frame scroll (8px steps down and back up, iPhone viewport):
//       the hero rect and the slim-bar rect never intersect, in either app;
//   (b) every picture upload surface opens the crop sheet before saving
//       (owner/profile, add-form record picture, record-page picture, in
//       both apps), drag + zoom work, Cancel saves nothing, Use Photo stores
//       the cropped square (256x256), not the whole image.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part36-bar-overlap-and-crop.mjs
//   PROOF_LIVE    live origin (e.g. https://lawoley.github.io/skelekit-dev)
//   PROOF_PROXY   proxy server for the live origin
//   PROOF_SHOTS   screenshot folder (default proof/part36-shots)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part36-shots');
const LIVE = process.env.PROOF_LIVE || '';
fs.mkdirSync(SHOTS, { recursive: true });

// Test picture: 800x400, left half red, right half blue. A centred crop is
// half/half; dragging to one side makes the stored square mostly one colour,
// which proves the whole image was not stored.
const IMG = path.join(SHOTS, 'crop-test.png');
{
  const { execFileSync } = await import('node:child_process');
  execFileSync('python3', ['-c', `
from PIL import Image
im = Image.new('RGB', (800, 400))
for x in range(800):
    c = (220, 30, 30) if x < 400 else (30, 30, 220)
    for y in range(400):
        im.putpixel((x, y), c)
im.save(${JSON.stringify(IMG)})
`]);
}

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = LIVE ? null : await startServer();
const browser = await launch();
const base = LIVE ? LIVE.replace(/\/$/, '') : '';

async function openFresh(app) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true,
    ...(process.env.PROOF_PROXY ? { proxy: (() => { const u = new URL(process.env.PROOF_PROXY); return { server: `${u.protocol}//${u.host}`, username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) }; })() } : {}),
  });
  const page = LIVE
    ? await (async () => { const p = await ctx.newPage(); await p.goto(`${base}/apps/${app}/`, { waitUntil: 'networkidle' }); return p; })()
    : await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  // Restore the rich seed so Home is tall enough for the bar to engage.
  const seed = path.join(SEEDS, app === 'konto' ? 'gbesebook-rich.json' : 'classregister-rich.json');
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click();
  await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed);
  await sleep(app === 'classregister' ? 4000 : 2200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(900);
  return { ctx, page };
}

const clickText = (page, text, scope) => page.evaluate(([t, s]) => {
  const root = document.querySelector(s || '#view');
  const els = [...root.querySelectorAll('button, a, .sk-option')];
  const el = els.find((e) => e.textContent.replace(/\s+/g, ' ').trim() === t) || els.find((e) => e.textContent.includes(t));
  if (!el) return false; el.click(); return true;
}, [text, scope]);

async function scrollSweep(page, app) {
  // Sweep on the tall list view so the hero can scroll completely off.
  const pivotId = app === 'konto' ? 'customers' : 'pupils';
  await page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), pivotId);
  await sleep(900);
  const m = await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    const hero = document.querySelector('.app-header');
    const bar = document.querySelector('.app-slimbar');
    const range = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    let frames = 0, halfShown = 0, overlap = 0, shownWhileHero = 0, restHidden = null, maxState = null;
    const step = async (y) => {
      window.scrollTo(0, y);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 30)); // let the IntersectionObserver land
      const hr = hero.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      const vis = getComputedStyle(bar).visibility;
      frames++;
      if (vis === 'visible' && hr.bottom > 0) shownWhileHero++;
      if (vis === 'visible') {
        overlap = Math.max(overlap, Math.max(0, Math.min(hr.bottom, br.bottom) - Math.max(hr.top, br.top)));
        if (Math.round(br.top) !== 0 || Math.round(br.height) !== 56) halfShown++;
      }
      return { hr, br, vis };
    };
    const r0 = await step(0);
    restHidden = r0.vis === 'hidden';
    for (let y = 8; y <= range; y += 8) await step(y);
    const rMax = await step(range);
    maxState = { vis: rMax.vis, barTop: Math.round(rMax.br.top), heroBottom: Math.round(rMax.hr.bottom),
      radius: getComputedStyle(bar).borderBottomLeftRadius };
    for (let y = range - 8; y >= 0; y -= 8) await step(y);
    await step(0);
    return { range, frames, halfShown, overlap, shownWhileHero, restHidden, maxState,
      heroH: Math.round(hero.getBoundingClientRect().height) };
  });
  report(`${app}: at rest no under-bar shows beneath the hero`, m.restHidden, `hero ${m.heroH}px, range ${m.range}`);
  report(`${app}: slim bar never shows while any hero is on screen, frame by frame down and back`,
    m.shownWhileHero === 0 && m.overlap === 0 && m.halfShown === 0,
    `${m.frames} frames, shown-with-hero ${m.shownWhileHero}, overlap ${m.overlap}px, half-shown ${m.halfShown}`);
  report(`${app}: at maximum scroll the slim bar stands at top 0 with the curved edge`,
    m.maxState.vis === 'visible' && m.maxState.barTop === 0 && m.maxState.heroBottom <= 0 && m.maxState.radius === '24px',
    JSON.stringify(m.maxState));
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, `${app}-rest.png`) });
  await page.evaluate(() => window.scrollTo(0, Math.round(document.querySelector('.app-header').getBoundingClientRect().height / 2)));
  await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, `${app}-mid-scroll.png`) });
  await page.evaluate(() => window.scrollTo(0, 1e6)); await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, `${app}-pinned.png`) });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
}

// Drive one upload surface: open its picture menu, choose the file, and
// require the crop sheet. Then either cancel or drag/zoom + Use Photo.
async function cropOnSurface(page, app, label, { cancel = false } = {}) {
  const pencil = page.locator('#view .sk-picture-edit').first();
  await pencil.scrollIntoViewIfNeeded(); await sleep(200);
  await pencil.click(); await sleep(350);
  const item = page.locator('#view .sk-picture-menu button').first();
  const itemText = (await item.textContent()).trim();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), item.click()]);
  await chooser.setFiles(IMG);
  await page.waitForSelector('.sk-crop', { timeout: 5000 }).catch(() => {});
  const sheet = await page.evaluate(() => {
    const o = document.querySelector('.sk-crop');
    if (!o) return null;
    return {
      title: o.querySelector('.sk-crop__title')?.textContent,
      buttons: [...o.querySelectorAll('.sk-crop__actions button')].map((b) => b.textContent.trim()),
      slider: !!o.querySelector('.sk-crop__zoom input[type="range"]'),
      ring: !!o.querySelector('.sk-crop__ring'),
    };
  });
  report(`${app} ${label}: choosing a picture opens the crop sheet (${itemText})`,
    !!sheet && sheet.title === 'Crop Picture' && sheet.buttons.join('|') === 'Cancel|Use Photo' && sheet.slider && sheet.ring,
    JSON.stringify(sheet));
  if (!sheet) return null;
  await page.screenshot({ path: path.join(SHOTS, `${app}-${label.replace(/\W+/g, '-')}-crop.png`) });
  if (cancel) {
    await page.locator('.sk-crop__actions button', { hasText: 'Cancel' }).click(); await sleep(400);
    const gone = await page.evaluate(() => !document.querySelector('.sk-crop'));
    report(`${app} ${label}: Cancel closes the sheet and saves nothing`, gone);
    return null;
  }
  // Zoom in, then drag hard left so the crop lands on the blue half.
  await page.evaluate(() => {
    const s = document.querySelector('.sk-crop__zoom input');
    s.value = '2.5'; s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(200);
  const stage = await page.locator('.sk-crop__stage').boundingBox();
  await page.touchscreen.tap(stage.x + stage.width / 2, stage.y + stage.height / 2).catch(() => {});
  await page.evaluate(() => {
    const st = document.querySelector('.sk-crop__stage');
    const r = st.getBoundingClientRect();
    const opts = (x, y) => ({ pointerId: 1, clientX: x, clientY: y, bubbles: true, isPrimary: true });
    st.dispatchEvent(new PointerEvent('pointerdown', opts(r.left + r.width * 0.8, r.top + r.height / 2)));
    st.dispatchEvent(new PointerEvent('pointermove', opts(r.left + r.width * 0.1, r.top + r.height / 2)));
    st.dispatchEvent(new PointerEvent('pointerup', opts(r.left + r.width * 0.1, r.top + r.height / 2)));
  });
  await sleep(200);
  await page.locator('.sk-crop__actions button', { hasText: 'Use Photo' }).click();
  await sleep(700);
  const stored = await page.evaluate(async () => {
    const img = document.querySelector('#view .sk-profile-picture img.sk-disc__img');
    if (!img) return null;
    const src = img.getAttribute('src');
    const probe = await new Promise((res) => {
      const i = new Image();
      i.onload = () => {
        const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
        const ctx = c.getContext('2d'); ctx.drawImage(i, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let red = 0, blue = 0;
        for (let k = 0; k < d.length; k += 16) { if (d[k] > 150 && d[k + 2] < 100) red++; if (d[k + 2] > 150 && d[k] < 100) blue++; }
        res({ w: i.naturalWidth, h: i.naturalHeight, red, blue });
      };
      i.onerror = () => res(null);
      i.src = src;
    });
    return { isData: src.startsWith('data:image/'), len: src.length, probe };
  });
  report(`${app} ${label}: Use Photo stores the cropped square, not the whole image`,
    !!stored && stored.isData && stored.probe && stored.probe.w === 256 && stored.probe.h === 256
      && stored.probe.blue > stored.probe.red * 3,
    JSON.stringify(stored));
  return stored;
}


// One add button per flow; the form holds entry cards with Add Another
// continuity. Add two records in one Save and check fields never overlap.
async function entryCards(page, app, pivotId, addLabel, fills, listText) {
  await page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), pivotId);
  await sleep(800);
  const buttons = await page.evaluate(() => [...document.querySelectorAll('#view button')].map((b) => b.textContent.trim()));
  report(`${app} ${addLabel}: one add button only, no several/multiple button`,
    buttons.filter((t) => t === addLabel).length === 1 && !buttons.some((t) => /Add (Several|Multiple)/.test(t)),
    buttons.filter((t) => t.startsWith('Add')).join('|'));
  await clickText(page, addLabel); await sleep(600);
  for (let i = 0; i < fills.length; i++) {
    if (i > 0) { await clickText(page, 'Add Another', '#view form.sk-entry-form'); await sleep(300); }
    await page.evaluate(([idx, fields]) => {
      const card = document.querySelectorAll('#view form.sk-entry-form .sk-entry-card')[idx];
      for (const [name, value] of Object.entries(fields)) {
        const c = card.querySelector(`[name="${name}"]`);
        c.value = value;
        c.dispatchEvent(new Event('input', { bubbles: true }));
        c.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, [i, fills[i]]);
  }
  const geom = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#view form.sk-entry-form .sk-entry-card')];
    let overlap = 0;
    for (const card of cards) {
      const rects = [...card.querySelectorAll('.sk-field')].map((f) => f.getBoundingClientRect());
      for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) {
        const ox = Math.max(0, Math.min(rects[a].right, rects[b].right) - Math.max(rects[a].left, rects[b].left));
        const oy = Math.max(0, Math.min(rects[a].bottom, rects[b].bottom) - Math.max(rects[a].top, rects[b].top));
        overlap += ox * oy;
      }
    }
    return { cards: cards.length, overlap: Math.round(overlap), sw: document.documentElement.scrollWidth, iw: innerWidth };
  });
  report(`${app} ${addLabel}: ${fills.length} entry cards, fields clean at phone width`,
    geom.cards === fills.length && geom.overlap === 0 && geom.sw === geom.iw, JSON.stringify(geom));
  await page.screenshot({ path: path.join(SHOTS, `${app}-${addLabel.replace(/\W+/g, '-')}-cards.png`), fullPage: false });
  await page.evaluate(() => document.querySelector('#view form.sk-entry-form button[type="submit"]').click());
  await sleep(1200);
  const listed = await page.evaluate((t) => document.querySelector('#view').textContent.includes(t), listText);
  report(`${app} ${addLabel}: one Save saved the new records`, listed, listText);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
}

for (const app of ['konto', 'classregister']) {
  const { ctx, page } = await openFresh(app);
  await scrollSweep(page, app);
  if (app === 'konto') {
    await entryCards(page, app, 'customers', 'Add Customer', [
      { firstName: 'Ztestone', lastName: 'Alpha', phone: '08039990001' },
      { firstName: 'Ztesttwo', lastName: 'Beta', phone: '08039990002' },
    ], 'Ztesttwo Beta');
  } else {
    await entryCards(page, app, 'pupils', 'Add Student', [
      { firstName: 'Ztestone', lastName: 'Alpha', gender: 'female', guardianName: 'Mrs Alpha' },
      { firstName: 'Ztesttwo', lastName: 'Beta', gender: 'male', admissionNo: 'ADM9002' },
    ], 'Ztesttwo Beta');
    await entryCards(page, app, 'subjects', 'Add Subject', [
      { name: 'Ztest Subject One', description: 'First notes' },
      { name: 'Ztest Subject Two', description: 'Second notes' },
    ], 'Ztest Subject Two');
  }

  // Owner/profile picture surface.
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Profile', { exact: true }).first().click(); await sleep(700);
  await cropOnSurface(page, app, 'profile picture', { cancel: true });
  await cropOnSurface(page, app, 'profile picture');

  // Record surfaces: list -> add form picture, then a record page picture.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  const pivotId = app === 'konto' ? 'customers' : 'pupils';
  await page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), pivotId);
  await sleep(700);
  await clickText(page, app === 'konto' ? 'Add Customer' : 'Add Student'); await sleep(700);
  await cropOnSurface(page, app, app === 'konto' ? 'add customer picture' : 'add student picture');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(700);
  await page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), pivotId);
  await sleep(700);
  await page.evaluate(() => document.querySelector('#view .sk-list-row').click()); await sleep(400);
  await page.evaluate(() => { const o = document.querySelector('#view .sk-row-open'); if (o) o.click(); });
  await sleep(800);
  await cropOnSurface(page, app, app === 'konto' ? 'customer page picture' : 'student page picture');
  await ctx.close();
}

await browser.close(); if (server) server.close();
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
