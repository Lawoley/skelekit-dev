// proof/part29-section-switch-320.mjs
//
// Real-browser proof that the section switch (kit/pagehead.js createSectionSwitch) keeps every label whole
// at 320, 360 and 1280px in both apps, on the seeded books (138 customers / 196 entries; 170 students /
// 6 subjects / 360 attendance / 942 scores), each restored through Settings and POLLED to completion first.
// For each width, in each app, with each section current in turn:
//   (a) every switch button's scrollWidth is no more than its clientWidth + 1, and its full label is present;
//   (b) the view has no horizontal overflow (document scrollWidth no more than the viewport);
//   (c) tapping the other half changes the section (current marker and the visible pane);
//   (d) no page errors.
//
// Run (repo root; local build via the rig's static server, or the live Pages build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED_GB=... PROOF_SEED_CR=... node proof/part29-section-switch-320.mjs
//   PROOF_LIVE=https://lawoley.github.io/skelekit-dev/   run against the live build (through PROOF_PROXY,
//                                                         default http://127.0.0.1:18080)
//   PROOF_SHOTS  screenshot folder (default proof/part29-shots)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
const SEED_GB = process.env.PROOF_SEED_GB;
const SEED_CR = process.env.PROOF_SEED_CR;
if (!SEED_GB || !SEED_CR) { console.error('set PROOF_SEED_GB and PROOF_SEED_CR to the seeded backups'); process.exit(2); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part29-shots');
const LIVE = process.env.PROOF_LIVE ? process.env.PROOF_LIVE.replace(/\/$/, '') : '';
const PROXY = process.env.PROOF_PROXY || 'http://127.0.0.1:18080';
const ORIGIN = LIVE || BASE;
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = LIVE ? null : await startServer();
const browser = await launch();

const APPS = {
  gbesebook: {
    seed: SEED_GB, pivot: 'Who Owes Me', group: 'Section', labels: ['Who Owes Me', 'Advance Payments'],
    expect: (c) => c.Customer === 138 && c.Entry === 196, short: 'gb',
  },
  classregister: {
    seed: SEED_CR, pivot: 'Reports', group: 'Summary section', labels: ['Class summary', 'Attendance summary'],
    expect: (c) => c.Pupil === 170 && c.Subject === 6 && c.Attendance === 360 && c.Score === 942, short: 'cr',
  },
};

const counts = (page) => page.evaluate(async () => {
  const dbs = (await indexedDB.databases()).filter((d) => /^skelekit-/.test(d.name));
  const out = {};
  for (const d of dbs) {
    await new Promise((res) => {
      const rq = indexedDB.open(d.name);
      rq.onsuccess = () => {
        const db = rq.result;
        const names = [...db.objectStoreNames];
        if (!names.length) { db.close(); return res(); }
        const tx = db.transaction(names);
        let left = names.length;
        for (const n of names) { const c = tx.objectStore(n).count(); c.onsuccess = () => { out[n] = c.result; if (!--left) { db.close(); res(); } }; }
      };
      rq.onerror = () => res();
    });
  }
  return out;
});

async function openSeeded(app, width, mobile) {
  const cfg = APPS[app];
  const ctx = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true,
    ...(LIVE ? { proxy: { server: PROXY } } : {}),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${ORIGIN}/apps/${app}/`, { waitUntil: 'networkidle' });
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(500); }
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(cfg.seed);
  // The restore adds rows one at a time: poll to completion, never a fixed sleep.
  let c = {};
  for (let i = 0; i < 360; i++) { await sleep(500); c = await counts(page); if (cfg.expect(c)) break; }
  report(`${app} @${width}: seed fully restored`, cfg.expect(c), JSON.stringify(c));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(900);
  return { ctx, page, errors };
}

const openView = async (page, label) => {
  const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll('.sk-home-pivot')].find((b) => b.textContent.trim().startsWith(t)); if (!el) return false; el.click(); return true; }, label);
  await sleep(1200);
  return ok && !!(await page.$('.sk-section-switch'));
};
const measure = (page) => page.evaluate(() => {
  const sw = document.querySelector('.sk-section-switch');
  const buttons = [...sw.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect();
    return { text: b.textContent.trim(), scrollWidth: b.scrollWidth, clientWidth: b.clientWidth, left: Math.round(r.left), right: Math.round(r.right),
      current: b.getAttribute('aria-current') === 'true', fontSize: getComputedStyle(b).fontSize };
  });
  const root = document.scrollingElement;
  return { buttons, docScroll: root.scrollWidth, viewport: window.innerWidth,
    visiblePanes: [...document.querySelectorAll('.sk-section-pane')].filter((p) => !p.hidden).length };
});

async function checkWidth(app, page, width, shotName) {
  const cfg = APPS[app];
  report(`${app} @${width}: ${cfg.pivot} view opens with the switch`, await openView(page, cfg.pivot));
  // Both states: the current half is bold, so it is the wider case.
  for (let pass = 0; pass < 2; pass++) {
    const m = await measure(page);
    const tag = `${app} @${width} [${m.buttons.find((b) => b.current)?.text}]`;
    console.log('  ' + m.buttons.map((b) => `${b.text}: ${b.scrollWidth}/${b.clientWidth} @${b.fontSize}`).join(' | '));
    const whole = m.buttons.every((b) => b.scrollWidth <= b.clientWidth + 1);
    report(`(a) ${tag}: no label clipped`, whole && m.buttons.length === 2,
      m.buttons.map((b) => `${b.text} ${b.scrollWidth}/${b.clientWidth}`).join('; '));
    report(`(a) ${tag}: full label text present`, JSON.stringify(m.buttons.map((b) => b.text)) === JSON.stringify(cfg.labels));
    report(`(b) ${tag}: no horizontal overflow`, m.docScroll <= m.viewport + 1, `document ${m.docScroll} in ${m.viewport}`);
    if (pass === 1) { // the second pass holds the second half current, the wider (bold) case
      await page.evaluate(() => document.querySelector('.sk-section-switch').scrollIntoView({ block: 'center' })); await sleep(300);
      const box = await page.locator('.sk-section-switch').boundingBox();
      await page.screenshot({ path: path.join(SHOTS, `p29-f20-${cfg.short}-switch-${width}${shotName}.png`),
        clip: { x: 0, y: Math.max(0, box.y - 40), width, height: box.height + 80 } });
    }
    // (c) tap the half that is not current.
    const before = m.buttons.find((b) => b.current)?.text;
    await page.evaluate(() => { const b = [...document.querySelectorAll('.sk-section-switch button')].find((x) => x.getAttribute('aria-current') !== 'true'); b.click(); });
    await sleep(500);
    const after = await measure(page);
    const now = after.buttons.find((b) => b.current)?.text;
    report(`(c) ${tag}: tapping the other half switches section`, !!now && now !== before && after.visiblePanes === 1, `${before} -> ${now}, visible panes ${after.visiblePanes}`);
  }
}

try {
  for (const app of Object.keys(APPS)) {
    // Phone widths share one mobile context (resized between readings); the desktop width gets its own.
    const mob = await openSeeded(app, 360, true);
    await checkWidth(app, mob.page, 360, '');
    for (const w of [320]) {
      await mob.page.setViewportSize({ width: w, height: 844 }); await sleep(400);
      await mob.page.reload({ waitUntil: 'networkidle' }); await mob.page.waitForSelector('.sk-home-pivot'); await sleep(900);
      await checkWidth(app, mob.page, w, '');
    }
    report(`(d) ${app} phone widths: no page errors`, mob.errors.length === 0, mob.errors.join(' | '));
    await mob.ctx.close();
    const desk = await openSeeded(app, 1280, false);
    await checkWidth(app, desk.page, 1280, '');
    report(`(d) ${app} 1280: no page errors`, desk.errors.length === 0, desk.errors.join(' | '));
    await desk.ctx.close();
  }
} catch (e) {
  report('proof ran to the end', false, String(e).slice(0, 300));
}
await browser.close();
if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
