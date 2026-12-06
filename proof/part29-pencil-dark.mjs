// proof/part29-pencil-dark.mjs
//
// Real-browser proof that the picture pencil reads in dark theme as well as light, in both apps (360px, fresh profile):
//   (a) on the first-run setup screen the pencil's rendered stroke colour contrasts at least 4.5:1 with the button's own background;
//   (b) the same on a record-picture surface: a customer page (GbeseBook) and a student page (ClassRegister), reached from
//       the seeded books (seed restore POLLED to completion before any reading);
//   (c) the pencil menu still opens from the button in dark theme (and its rows are legible);
//   (d) sibling sweep: every icon-only control on the screens visited (setup, Home, list, detail page, Settings, disc menu)
//       has a glyph colour at least 3:1 against its own background in the current theme;
//   (e) no page errors.
//
// Run (repo root, local build; set AUDIT_REPO to the tree to serve):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEEDS=/path/to/part29-seeds node proof/part29-pencil-dark.mjs
//   PROOF_LIVE live origin (uses the CONNECT forwarder PROOF_PROXY, default http://127.0.0.1:18080); PROOF_SHOTS screenshot folder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.PROOF_SEEDS;
if (!SEEDS) { console.error('set PROOF_SEEDS to the folder holding gbesebook-138.json and classregister-170.json'); process.exit(2); }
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
    seed: path.join(SEEDS, 'gbesebook-138.json'), dbName: 'skelekit-gbesebook', pivot: 'Customers',
    done: (db) => db.Customer && db.Entry && db.Customer.length === 138 && db.Entry.length === 196,
  },
  classregister: {
    seed: path.join(SEEDS, 'classregister-170.json'), dbName: 'skelekit-classregister', pivot: 'Students',
    done: (db) => db.Pupil && db.Subject && db.Attendance && db.Score && db.Pupil.length === 170 && db.Subject.length === 6 && db.Attendance.length === 360 && db.Score.length === 942,
  },
};

const idb = (page, dbName) => page.evaluate((name) => new Promise((res) => {
  const rq = indexedDB.open(name);
  rq.onsuccess = () => {
    const db = rq.result; const names = [...db.objectStoreNames]; const tx = db.transaction(names);
    const all = (s) => new Promise((r2) => { const out = []; const cur = tx.objectStore(s).openCursor(); cur.onsuccess = (e) => { const c = e.target.result; if (c) { out.push(c.value); c.continue(); } else r2(out); }; });
    Promise.all(names.map(all)).then((rows) => { db.close(); const o = {}; names.forEach((n, i) => { o[n] = rows[i]; }); res(o); });
  };
  rq.onerror = () => res(null);
}), dbName);

// Read the pencil: the rendered stroke of its SVG path (resolved from currentColor) against the button's own background.
const readPencil = (page) => page.evaluate(() => {
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const btn = [...document.querySelectorAll('.sk-picture-edit')].find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!btn) return null;
  const path = btn.querySelector('svg path');
  const stroke = parse(getComputedStyle(path).stroke), bg = parse(getComputedStyle(btn).backgroundColor);
  const L1 = Math.max(lum(stroke), lum(bg)), L2 = Math.min(lum(stroke), lum(bg));
  return { stroke: getComputedStyle(path).stroke, bg: getComputedStyle(btn).backgroundColor, color: getComputedStyle(btn).color, ratio: Math.round(((L1 + 0.05) / (L2 + 0.05)) * 100) / 100 };
});

// Sibling sweep: every visible icon-only control (an svg and no text, or a glyph of one or two characters).
const sweepIcons = (page) => page.evaluate(() => {
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
  const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const cs = getComputedStyle(n); const c = parse(cs.backgroundColor); if (c && c.a > 0.5) return c; if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; } return dark() ? { r: 12, g: 17, b: 23 } : { r: 255, g: 255, b: 255 }; };
  const out = [];
  for (const el of document.querySelectorAll('button, a, [role="button"]')) {
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden' || el.hasAttribute('disabled')) continue;
    const text = el.textContent.trim();
    const svg = el.querySelector('svg');
    if (!(svg && !text) && !(text && text.length <= 2 && !/[A-Za-z0-9]/.test(text))) continue;
    let fgs = getComputedStyle(el).color;
    if (svg) { const p = svg.querySelector('path, circle, rect, line'); const cs = p && getComputedStyle(p); fgs = cs && cs.stroke && cs.stroke !== 'none' ? cs.stroke : (cs ? cs.fill : fgs); }
    const fg = parse(fgs), bg = bgOf(el);
    if (!bg) { out.push({ label: el.getAttribute('aria-label') || text || el.className, cls: '', glyph: fgs, ratio: null }); continue; }
    const L1 = Math.max(lum(fg), lum(bg)), L2 = Math.min(lum(fg), lum(bg));
    out.push({ label: el.getAttribute('aria-label') || text || el.className, cls: String(el.className).slice(0, 40), glyph: fgs, ratio: Math.round(((L1 + 0.05) / (L2 + 0.05)) * 100) / 100 });
  }
  return out;
});

// Signature of the fault: any visible control still drawing in the browser's default black while the theme is dark.
const blackControls = (page) => page.evaluate(() => [...document.querySelectorAll('button, input, select, textarea, a, summary')]
  .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).color === 'rgb(0, 0, 0)' && !el.hasAttribute('disabled') && !/^(checkbox|radio)$/.test(el.type || ''); })  // a native checkbox or radio draws its own box (white, visible on dark), not with the text colour
  .map((el) => (el.getAttribute('aria-label') || el.textContent.trim() || el.className).slice(0, 30) + ' <' + el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 30) + '>'));
const blackAll = [];
const sweepAll = [];
async function sweep(page, where, theme) {
  if (theme === 'dark') for (const b of await blackControls(page)) blackAll.push(`${where}: ${b}`);
  const rows = await sweepIcons(page);
  for (const r of rows) sweepAll.push({ where, theme, ...r });
  return rows;
}

async function run(app, theme) {
  const cfg = APPS[app];
  const tag = `${app} ${theme}`;
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', colorScheme: theme, ignoreHTTPSErrors: true,
    ...(LIVE ? { proxy: { server: PROXY } } : {}),
  });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `p29-f18-${app}-${n}-${theme}.png`) });
  try {
    await page.goto(`${ORIGIN}/apps/${app}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.sk-picture-edit'); await sleep(500);
    report(`${tag}: theme applied`, (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === theme);

    // (a) first-run setup screen
    const a = await readPencil(page);
    console.log(`  ${tag} setup pencil: stroke ${a && a.stroke}, button bg ${a && a.bg}, button colour ${a && a.color}, ratio ${a && a.ratio}`);
    report(`${tag}: (a) setup pencil stroke contrasts >= 4.5:1 with its button`, !!a && a.ratio >= 4.5, a ? `${a.ratio}:1` : 'no pencil');
    await shot('setup-pencil');
    await sweep(page, 'setup', theme);

    // (c) the menu opens from the button
    await page.locator('.sk-picture-edit').first().click(); await sleep(400);
    const menu = await page.evaluate(() => { const m = document.querySelector('.sk-picture-menu'); if (!m) return null; const r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('button')].map((b) => b.textContent.trim()), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; });
    report(`${tag}: (c) setup pencil menu opens, offers Add Picture, sits inside the viewport`, !!menu && menu.items.includes('Add Picture') && menu.inside, JSON.stringify(menu));
    await shot('setup-menu');

    // restore the seed from the setup screen's Settings route
    await page.reload({ waitUntil: 'networkidle' }); await sleep(500);
    const skip = page.getByText('Skip for now').first();
    if (await skip.count()) { await skip.click(); await sleep(600); }
    await sweep(page, 'home', theme);
    await page.locator('.app-header__disc').first().click(); await sleep(350);
    await sweep(page, 'disc menu', theme);
    await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings'); await sleep(500);
    await sweep(page, 'settings', theme);
    await page.locator('input[type="file"]').first().setInputFiles(cfg.seed);
    let db = null;
    for (let i = 0; i < 360; i++) { await sleep(500); db = await idb(page, cfg.dbName); if (db && cfg.done(db)) break; }
    report(`${tag}: seed fully restored`, !!db && cfg.done(db), db ? Object.entries(db).map(([k, v]) => `${k}=${v.length}`).join(' ') : 'IDB read failed');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.sk-home-pivot'); await sleep(900);

    // (b) a record-picture surface: open the first person from the list
    const went = await page.evaluate((t) => { const el = [...document.querySelectorAll('.sk-home-pivot')].find((b) => b.textContent.trim().startsWith(t)); if (!el) return false; el.click(); return true; }, cfg.pivot);
    report(`${tag}: opened the ${cfg.pivot} list`, went); await sleep(1200);
    await sweep(page, 'list', theme);
    await page.evaluate(() => { const row = document.querySelector('.sk-list-row .sk-row-inner'); if (row) row.click(); }); await sleep(600);
    const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('.sk-row-open')].find((x) => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; });
    report(`${tag}: opened a person's page`, opened); await sleep(1200);
    await page.waitForSelector('.sk-picture-edit', { timeout: 8000 }).catch(() => {});
    const b = await readPencil(page);
    console.log(`  ${tag} record pencil: stroke ${b && b.stroke}, button bg ${b && b.bg}, button colour ${b && b.color}, ratio ${b && b.ratio}`);
    report(`${tag}: (b) record-page pencil stroke contrasts >= 4.5:1 with its button`, !!b && b.ratio >= 4.5, b ? `${b.ratio}:1` : 'no pencil');
    await shot('record-pencil');
    await sweep(page, 'detail page', theme);
    await page.locator('.sk-picture-edit').first().click(); await sleep(400);
    const menu2 = await page.evaluate(() => { const m = document.querySelector('.sk-picture-menu'); return m ? [...m.querySelectorAll('button')].map((x) => x.textContent.trim()) : null; });
    report(`${tag}: (c) record-page pencil menu opens with Add Picture`, !!menu2 && menu2.includes('Add Picture'), JSON.stringify(menu2));
    await shot('record-menu');
    // one more surface: the first action on the page (the entry or score form) opens a form of fields and icon buttons
    await page.evaluate(() => document.body.click());
    const form = await page.evaluate(() => { const b = [...document.querySelectorAll('.detail-actions button')].find((x) => x.getBoundingClientRect().width > 0); if (!b) return null; b.click(); return b.textContent.trim(); });
    await sleep(1200); await sweep(page, `form (${form})`, theme);
  } catch (e) {
    report(`${tag}: run completed`, false, String(e).slice(0, 200));
  }
  report(`${tag}: (e) no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

for (const app of ['gbesebook', 'classregister']) for (const theme of ['light', 'dark']) await run(app, theme);

// (d) the sibling sweep: print the table and judge it
console.log('\nIcon-only controls found (where, theme, label, glyph colour, contrast):');
const seen = new Set();
for (const r of sweepAll) { const k = `${r.theme}|${r.where}|${r.label}|${r.glyph}`; if (seen.has(k)) continue; seen.add(k); console.log(`  ${r.theme.padEnd(5)} ${r.where.padEnd(11)} ${String(r.label).slice(0, 28).padEnd(28)} ${r.glyph.padEnd(20)} ${r.ratio === null ? 'on gradient' : r.ratio + ':1'}`); }
const onGradient = sweepAll.filter((r) => r.ratio === null);
console.log(`  (${onGradient.length} readings sit on the header's gradient, not a flat surface: the profile disc, translucent white on the deep ink hero in both themes; judged by eye on the screenshots, not counted)`);
const blackUniq = [...new Set(blackAll)];
report('(d) sibling sweep: no visible control draws in default black in dark theme (all screens visited)', blackUniq.length === 0, blackUniq.slice(0, 6).join('; '));
const weak = sweepAll.filter((r) => r.ratio !== null && r.ratio < 3);
report('(d) sibling sweep: icon-only controls found on the visited screens', sweepAll.length > 0, `${sweepAll.length} readings`);
report('(d) sibling sweep: every icon-only control glyph is at least 3:1 against its background, both themes', weak.length === 0, weak.slice(0, 6).map((r) => `${r.theme}/${r.where}/${r.label} ${r.ratio}:1`).join('; '));

await browser.close();
if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
