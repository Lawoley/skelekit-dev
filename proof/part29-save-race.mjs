// proof/part29-save-race.mjs
//
// Real-browser proof that a second Save Attendance tap cannot race the first (ClassRegister, 360px, light),
// on the 170-student register. Each scenario uses its own fresh date so the register starts empty:
//   (a) Mark All Present, Save, then immediately Mark All Present and Save again with no waiting: Save is
//       disabled while the first save runs, no alert appears, the register settles at exactly 170 rows,
//       counts 170/0/0, "All marks saved.", and a reload reads the same;
//   (b) the same sequence with a Present tap on one row during the save instead of Mark All;
//   (c) a plain single Save commits exactly 170 rows with the right counts, and a reload reads the same;
//   (d) the single-Save duration for 170 rows is recorded (click to settled "All marks saved.").
//
// Run (repo root, local build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED=/path/to/classregister-170.json node proof/part29-save-race.mjs
//   PROOF_SHOTS   screenshot folder (default proof/part29-shots)
//   PROOF_BASE=1  report without asserting (used on the tree before the fix)
//   PROOF_LIVE    live origin (for example https://lawoley.github.io/skelekit-dev); PROOF_PROXY the CONNECT forwarder
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
const SEED = process.env.PROOF_SEED;
if (!SEED) { console.error('set PROOF_SEED to the 170-student ClassRegister backup'); process.exit(2); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part29-shots');
const BASE_ONLY = !!process.env.PROOF_BASE;
const LIVE = process.env.PROOF_LIVE || '';
const PROXY = process.env.PROOF_PROXY || 'http://127.0.0.1:18080';
const ORIGIN = LIVE || BASE;
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (BASE_ONLY) { console.log(`MEAS ${name} = ${ok}${detail ? ' — ' + detail : ''}`); return; }
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
const N = seed.data.Pupil.length;
const server = LIVE ? null : await startServer();
const browser = await launch();
const dialogs = [];

const ctx = await browser.newContext({
  viewport: { width: 360, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  serviceWorkers: 'block', colorScheme: 'light',
  ...(LIVE ? { proxy: { server: PROXY }, ignoreHTTPSErrors: true } : {}),
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('PAGEERROR', String(e).slice(0, 300)));
page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });

const idbRows = (date) => page.evaluate((dt) => new Promise((res) => {
  const rq = indexedDB.open('skelekit-classregister');
  rq.onsuccess = () => {
    const db = rq.result; const out = [];
    const cur = db.transaction('Attendance').objectStore('Attendance').openCursor();
    cur.onsuccess = (e) => { const c = e.target.result; if (c) { if (c.value.date === dt) out.push(c.value); c.continue(); } else { db.close(); res(out); } };
    cur.onerror = () => { db.close(); res([]); };
  };
  rq.onerror = () => res([]);
}), date);
const counts = () => page.evaluate(() => {
  const t = document.querySelector('#view').innerText;
  const m = (l) => { const mm = t.match(new RegExp(l + '\\n(\\d+)')); return mm ? +mm[1] : null; };
  return { present: m('Present'), absent: m('Absent'), unmarked: m('Unmarked'), saved: /All marks saved\./.test(t), draft: (t.match(/Not saved yet[^\n]*/) || [null])[0] };
});
const saveEnabled = () => page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Save Attendance'); return b ? !b.disabled : null; });
const click = (re) => page.evaluate((r) => {
  const rx = new RegExp(r);
  const el = [...document.querySelectorAll('#view button')].find((x) => rx.test(x.textContent.trim()) && x.offsetParent !== null);
  if (!el) return false; el.click(); return true;
}, re.source);
const tapFirstRowPresent = () => page.evaluate(() => {
  const row = document.querySelector('#view .sk-list-row');
  const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Present');
  if (!b) return false; b.click(); return true;
});
const setDate = async (v) => {
  await page.evaluate((val) => {
    const i = document.querySelector('#view input[type="date"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(i, val);
    i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await sleep(1200);
};
const openAttendance = async () => {
  await page.waitForSelector('.sk-home-pivot'); await sleep(500);
  await page.evaluate(() => document.querySelector('.sk-home-pivot[data-view-target="attendance"]').click()); await sleep(1000);
};
async function settle(date, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const c = await counts();
    if (c.saved && !c.draft && (await saveEnabled()) === false && (await idbRows(date)).length === N) return Date.now() - t0;
    await sleep(50);
  }
  return -1;
}
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `p29-f9-${name}.png`) });

// Restore the 170-student seed through Settings, as an owner would.
await page.goto(`${ORIGIN}/apps/classregister/`, { waitUntil: 'networkidle' });
await page.waitForFunction(() => document.body.innerText.includes('Skip for now') || document.querySelector('.sk-home-pivot'), null, { timeout: 60000 });
const skip = page.getByText('Skip for now').first();
if (await skip.count()) { await skip.click(); await sleep(600); }
await page.waitForSelector('.sk-home-pivot'); await sleep(400);
await page.locator('.app-header__disc').first().click(); await sleep(350);
await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
await page.locator('input[type="file"]').first().setInputFiles(SEED);
for (let i = 0; i < 240; i++) {
  await sleep(500);
  const n = await page.evaluate(() => new Promise((res) => { const rq = indexedDB.open('skelekit-classregister'); rq.onsuccess = () => { const db = rq.result; if (!db.objectStoreNames.contains('Pupil')) { db.close(); return res(0); } db.transaction('Pupil').objectStore('Pupil').count().onsuccess = (e) => { db.close(); res(e.target.result); }; }; rq.onerror = () => res(0); }));
  if (n >= N) break;
}
await sleep(1500);
await page.reload({ waitUntil: 'networkidle' });
await openAttendance();

async function reloadAndRead(date) {
  await page.reload({ waitUntil: 'networkidle' }); await openAttendance(); await setDate(date);
  return counts();
}
const alertsSince = (n) => dialogs.slice(n);

// ---- (a) Mark All Present, Save, immediately Mark All Present and Save again ----
{
  const D = '2026-12-21', mark = dialogs.length;
  await setDate(D);
  report('(a) setup: fresh date holds 0 rows', (await idbRows(D)).length === 0);
  await click(/^Mark All Present$/); await sleep(500);
  await click(/^Save Attendance$/);
  await click(/^Mark All Present$/);
  await sleep(150);
  const mid = await saveEnabled();
  report('(a) Save stays disabled while the first save runs', mid === false, `enabled=${mid}`);
  await shot('a-mid-save');
  const second = await click(/^Save Attendance$/);
  const ms = await settle(D);
  const c = await counts(); const rows = await idbRows(D);
  report('(a) no alert appears', alertsSince(mark).length === 0, JSON.stringify(alertsSince(mark)));
  report('(a) settles at exactly 170 rows, one per student', rows.length === N && new Set(rows.map((r) => r.pupil)).size === N, `rows=${rows.length} second-click-found=${second}`);
  report('(a) counts 170/0/0 and "All marks saved."', c.present === N && c.absent === 0 && c.unmarked === 0 && c.saved && !c.draft, JSON.stringify(c));
  await shot('a-settled');
  const r = await reloadAndRead(D);
  report('(a) a reload reads the same', r.present === N && r.unmarked === 0 && r.saved, JSON.stringify(r));
  console.log(`   (a) settled after ${ms}ms`);
}

// ---- (b) Save, then one Present tap during the save instead of Mark All ----
{
  const D = '2026-12-22', mark = dialogs.length;
  await setDate(D);
  await click(/^Mark All Present$/); await sleep(500);
  await click(/^Save Attendance$/);
  await tapFirstRowPresent();
  await sleep(150);
  const mid = await saveEnabled();
  report('(b) Save stays disabled after a Present tap mid-save', mid === false, `enabled=${mid}`);
  await click(/^Save Attendance$/);
  const ms = await settle(D);
  const c = await counts(); const rows = await idbRows(D);
  report('(b) no alert appears', alertsSince(mark).length === 0, JSON.stringify(alertsSince(mark)));
  report('(b) settles at exactly 170 rows', rows.length === N && new Set(rows.map((r) => r.pupil)).size === N, `rows=${rows.length}`);
  report('(b) counts 170/0/0 and "All marks saved."', c.present === N && c.unmarked === 0 && c.saved && !c.draft, JSON.stringify(c));
  const r = await reloadAndRead(D);
  report('(b) a reload reads the same', r.present === N && r.unmarked === 0 && r.saved, JSON.stringify(r));
  console.log(`   (b) settled after ${ms}ms`);
}

// ---- (c) and (d) a plain single Save, timed ----
{
  const D = '2026-12-23', mark = dialogs.length;
  await setDate(D);
  await click(/^Mark All Present$/); await sleep(500);
  const t0 = Date.now();
  await click(/^Save Attendance$/);
  const ms = await settle(D);
  const total = Date.now() - t0;
  const c = await counts(); const rows = await idbRows(D);
  report('(c) a single Save commits exactly 170 rows', rows.length === N && new Set(rows.map((r) => r.pupil)).size === N && alertsSince(mark).length === 0, `rows=${rows.length}`);
  report('(c) counts 170/0/0 and "All marks saved."', c.present === N && c.absent === 0 && c.unmarked === 0 && c.saved, JSON.stringify(c));
  await shot('c-settled');
  const r = await reloadAndRead(D);
  report('(c) a reload reads the same', r.present === N && r.unmarked === 0 && r.saved, JSON.stringify(r));
  report('(d) single-Save duration recorded', ms > 0, `${total}ms for ${N} rows (click to settled)`);
  console.log(`SAVE_MS ${total}`);
}

await browser.close(); if (server) server.close();
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(BASE_ONLY || failed === 0 ? 0 : 1);
