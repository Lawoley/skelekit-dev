// proof/part29-scores-summary.mjs
//
// Real-browser proof that the ClassRegister Scores lists state their own summary strip (360px, light),
// on the 170-student register (1472 rows, restored through Settings and POLLED to completion before any reading):
//   (a) the Scores view strip reads "942 scores" unfiltered, with 50 rows shown (the list cap);
//   (b) filtering the Scores view to one student reads "X of 942 scores" with exactly X rows shown, X read from IndexedDB;
//   (c) clearing the filter restores "942 scores" and 50 rows;
//   (d) the student page Scores section for Johnson Abioye reads "23 scores", the count read from IndexedDB;
//   (e) no page errors.
//
// Run (repo root, local build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED=/path/to/classregister-170.json node proof/part29-scores-summary.mjs
//   PROOF_SHOTS screenshot folder (default proof/part29-shots); PROOF_LIVE live origin; PROOF_PROXY the CONNECT forwarder
//   (the forwarder is used for the live origin only; default http://127.0.0.1:18080)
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
const ctx = await browser.newContext({
  viewport: { width: 360, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true,
  ...(LIVE ? { proxy: { server: PROXY } } : {}),
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
page.on('dialog', (d) => d.accept());
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `p29-f16-${n}.png`) });

const idb = () => page.evaluate(() => new Promise((res) => {
  const rq = indexedDB.open('skelekit-classregister');
  rq.onsuccess = () => {
    const db = rq.result;
    const names = ['Pupil', 'Subject', 'Attendance', 'Score'];
    if (!names.every((n) => db.objectStoreNames.contains(n))) { db.close(); return res(null); }
    const tx = db.transaction(names);
    const all = (s) => new Promise((r2) => { const out = []; const cur = tx.objectStore(s).openCursor(); cur.onsuccess = (e) => { const c = e.target.result; if (c) { out.push(c.value); c.continue(); } else r2(out); }; });
    Promise.all(names.map(all)).then(([pupils, subjects, att, scores]) => { db.close(); res({ pupils, subjects, att, scores }); });
  };
  rq.onerror = () => res(null);
}));
const strips = () => page.evaluate(() => [...document.querySelectorAll('#view .sk-stats')].map((s) => s.textContent.replace(/\s+/g, ' ').trim()));
const rows = () => page.evaluate(() => document.querySelectorAll('#view .sk-list-row').length);
const goPivot = async (label) => {
  const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll('.sk-home-pivot')].find((b) => b.textContent.trim().startsWith(t)); if (!el) return false; el.click(); return true; }, label);
  await sleep(1200); return ok;
};

await page.goto(`${ORIGIN}/apps/classregister/`, { waitUntil: 'networkidle' });
const skip = page.getByText('Skip for now').first();
if (await skip.count()) { await skip.click(); await sleep(500); }
await page.locator('.app-header__disc').first().click(); await sleep(350);
await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
await page.locator('input[type="file"]').first().setInputFiles(SEED);
// The restore adds rows one at a time: poll to completion, never a fixed sleep.
let db = null;
for (let i = 0; i < 360; i++) {
  await sleep(500); db = await idb();
  if (db && db.pupils.length === 170 && db.subjects.length === 6 && db.att.length === 360 && db.scores.length === 942) break;
}
report('seed fully restored (170 students, 6 subjects, 360 attendance, 942 scores)', !!db && db.pupils.length === 170 && db.subjects.length === 6 && db.att.length === 360 && db.scores.length === 942,
  db ? `students=${db.pupils.length} subjects=${db.subjects.length} attendance=${db.att.length} scores=${db.scores.length}` : 'IDB read failed');
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.sk-home-pivot'); await sleep(900);

try {
  // ---- (a) Scores view, unfiltered ----
  report('opened the Scores view', await goPivot('Scores'));
  let s = await strips(); let n = await rows();
  console.log(`  unfiltered: strips=${JSON.stringify(s)} rows=${n}`);
  report('(a) Scores view strip reads "942 scores"', s.length === 1 && s[0] === '942 scores', JSON.stringify(s));
  report('(a) 50 rows shown (the list cap)', n === 50, `rows=${n}`);
  await shot('scores-unfiltered');

  // ---- (b) filter to one student ----
  const JOHNSON = db.pupils.find((p) => `${p.firstName} ${p.lastName}` === 'Johnson Abioye');
  const X = db.scores.filter((r) => r.pupil === (JOHNSON && JOHNSON.id)).length;
  report('Johnson Abioye found in the store', !!JOHNSON && X > 0, JOHNSON ? `id=${JOHNSON.id} scores=${X}` : 'missing');
  await page.locator('#view .sk-ref-picker-button').first().click(); await sleep(400);
  await page.locator('#view .sk-ref-picker-search').first().fill('Johnson Abioye'); await sleep(600);
  await page.locator('#view .sk-ref-picker-option', { hasText: 'Johnson Abioye' }).first().click(); await sleep(1500);
  s = await strips(); n = await rows();
  console.log(`  filtered: strips=${JSON.stringify(s)} rows=${n}`);
  report(`(b) filtered strip reads "${X} of 942 scores"`, s.length === 1 && s[0] === `${X} of 942 scores`, JSON.stringify(s));
  report(`(b) exactly ${X} rows shown (from IDB)`, n === X, `rows=${n}`);
  await shot('scores-filtered');

  // ---- (c) clear the filter ----
  await page.locator('#view .sk-ref-picker-button').first().click(); await sleep(400);
  await page.locator('#view .sk-ref-picker-option', { hasText: 'All students' }).first().click(); await sleep(1500);
  s = await strips(); n = await rows();
  console.log(`  cleared: strips=${JSON.stringify(s)} rows=${n}`);
  report('(c) clearing the filter restores "942 scores"', s.length === 1 && s[0] === '942 scores', JSON.stringify(s));
  report('(c) 50 rows shown again', n === 50, `rows=${n}`);

  // ---- (d) student page ----
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(800);
  await goPivot('Students');
  await page.locator('#view input[type="search"], #view input[placeholder*="Search"]').first().fill('Johnson Abioye'); await sleep(800);
  await page.getByText('Johnson Abioye').first().click(); await sleep(900);
  let h1 = await page.evaluate(() => { const h = document.querySelector('h1.detail-name'); return h ? h.textContent.trim() : null; });
  if (!h1) {
    const openBtn = page.getByRole('button', { name: 'Open', exact: true }).first();
    if (await openBtn.count()) { await openBtn.click(); await sleep(1200); }
    h1 = await page.evaluate(() => { const h = document.querySelector('h1.detail-name'); return h ? h.textContent.trim() : null; });
  }
  report('student page reached (Johnson Abioye)', h1 === 'Johnson Abioye', `h1=${JSON.stringify(h1)}`);
  s = await strips();
  console.log(`  student page: strips=${JSON.stringify(s)} (IDB scores=${X})`);
  report(`(d) student page Scores section reads "${X} scores"`, s.some((t) => t === `${X} scores`), JSON.stringify(s));
  await shot('student-page');

  report('(e) no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  report('proof completed without exception', false, String(e).slice(0, 300));
}
console.log(`TOTAL pass=${passed} fail=${failed}`);
await ctx.close(); await browser.close();
if (server) server.close();
process.exit(failed ? 1 : 0);
