// proof/part29-attendance-race.mjs
//
// Real-browser proof that the uniqueness check is atomic at the data layer (ClassRegister, 360px, light),
// on the 170-student register, through the shipped kit/db.js served to the page:
//   (a) two Attendance adds for one (student, date) fired in the same tick: exactly one row is stored and the
//       loser is rejected with the plain-words uniqueness message a sequential duplicate gets;
//   (b) two updates moving two rows onto one (student, date) in the same tick: one winner, the loser rejected
//       and left on its own date;
//   (c) sequential controls: duplicate add rejected, colliding update rejected, self-update allowed,
//       delete then re-add allowed, the same date for another student allowed;
//   (d) the real Save Attendance button driven twice: the register settles at exactly 170 rows, no alert.
//
// Run (repo root, local build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED=/path/to/classregister-170.json node proof/part29-attendance-race.mjs
//   PROOF_SHOTS screenshot folder (default proof/part29-shots); PROOF_LIVE live origin; PROOF_PROXY the CONNECT forwarder
//   PROOF_BASE=1 report without asserting (used on a pre-fix tree)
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
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `p29-f13-${name}.png`) });
// Run a snippet against the shipped data layer (the page's own generated/db.js, which imports kit/db.js).
const dbq = (src, arg) => page.evaluate(async ([s, a]) => {
  const { db } = await import(new URL('apps/classregister/generated/db.js', location.origin + (location.pathname.startsWith('/skelekit-dev') ? '/skelekit-dev/' : '/')).href);
  return (new Function('db', 'a', `return (async () => { ${s} })()`))(db, a);
}, [src, arg]);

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
await page.waitForSelector('.sk-home-pivot'); await sleep(500);
await shot('home-seeded');

const MSG = (p, d) => `"Attendance" must be unique on (pupil, date): a record with pupil = ${p}, date = ${d} already exists`;
const pupils = await dbq(`return (await db.Pupil.list()).map(p => p.id).sort((x, y) => x - y).slice(0, 8);`);
const [p1, p2, p3, p4, p5] = pupils;

// ---- (a) concurrent duplicate adds ----
{
  const D = '2027-02-01';
  const r = await dbq(`
    const [r1, r2] = await Promise.allSettled([
      db.Attendance.add({ pupil: a.p, date: a.d, status: 'present' }),
      db.Attendance.add({ pupil: a.p, date: a.d, status: 'present' }) ]);
    const rows = (await db.Attendance.list()).filter(x => String(x.pupil) === String(a.p) && x.date === a.d);
    return { s: [r1.status, r2.status], reasons: [r1, r2].filter(x => x.status === 'rejected').map(x => x.reason), rows: rows.length };`, { p: p1, d: D });
  report('(a) two same-tick adds: exactly one fulfils, one is rejected', r.s.filter((s) => s === 'fulfilled').length === 1, r.s.join('/'));
  report('(a) exactly one row is stored', r.rows === 1, `rows=${r.rows}`);
  report('(a) the loser carries the sequential uniqueness message', r.reasons.length === 1 && Array.isArray(r.reasons[0]) && r.reasons[0].length === 1 && r.reasons[0][0] === MSG(p1, D), JSON.stringify(r.reasons));
}

// ---- (b) concurrent colliding updates ----
{
  const D3 = '2027-02-04';
  const r = await dbq(`
    const x = await db.Attendance.add({ pupil: a.p, date: '2027-02-02', status: 'present' });
    const y = await db.Attendance.add({ pupil: a.p, date: '2027-02-03', status: 'present' });
    const [u1, u2] = await Promise.allSettled([ db.Attendance.update(x, { date: a.d }), db.Attendance.update(y, { date: a.d }) ]);
    const rows = (await db.Attendance.list()).filter(q => String(q.pupil) === String(a.p) && q.date === a.d);
    const loserId = u1.status === 'rejected' ? x : y;
    return { s: [u1.status, u2.status], reasons: [u1, u2].filter(q => q.status === 'rejected').map(q => q.reason),
      rows: rows.length, loserDate: (await db.Attendance.get(loserId)).date, loserWas: loserId === x ? '2027-02-02' : '2027-02-03' };`, { p: p2, d: D3 });
  report('(b) two same-tick colliding updates: one winner, one rejected', r.s.filter((s) => s === 'fulfilled').length === 1, r.s.join('/'));
  report('(b) exactly one row sits on the target date', r.rows === 1, `rows=${r.rows}`);
  report('(b) the loser carries the uniqueness message and keeps its date', r.reasons.length === 1 && r.reasons[0][0] === MSG(p2, D3) && r.loserDate === r.loserWas, JSON.stringify(r.reasons) + ' ' + r.loserDate);
}

// ---- (c) sequential controls ----
{
  const D = '2027-02-10', D2 = '2027-02-11';
  const r = await dbq(`
    const msg = (e) => Array.isArray(e) ? e[0] : String(e);
    const out = {};
    const id = await db.Attendance.add({ pupil: a.p, date: a.d, status: 'present' });
    try { await db.Attendance.add({ pupil: a.p, date: a.d, status: 'absent' }); out.dup = null; } catch (e) { out.dup = msg(e); }
    const other = await db.Attendance.add({ pupil: a.p, date: a.d2, status: 'present' });
    try { await db.Attendance.update(other, { date: a.d }); out.clash = null; } catch (e) { out.clash = msg(e); }
    try { await db.Attendance.update(id, { status: 'absent' }); out.self = (await db.Attendance.get(id)).status; } catch (e) { out.self = 'rejected'; }
    await db.Attendance.remove(id);
    try { await db.Attendance.add({ pupil: a.p, date: a.d, status: 'present' }); out.readd = true; } catch (e) { out.readd = false; }
    try { await db.Attendance.add({ pupil: a.q, date: a.d, status: 'present' }); out.cross = true; } catch (e) { out.cross = false; }
    return out;`, { p: p3, q: p4, d: D, d2: D2 });
  report('(c) sequential duplicate add rejected, same message', r.dup === MSG(p3, D), r.dup);
  report('(c) sequential colliding update rejected, same message', r.clash === MSG(p3, D), r.clash);
  report('(c) self-update allowed', r.self === 'absent', r.self);
  report('(c) delete then re-add allowed', r.readd === true);
  report('(c) the same date for another student allowed', r.cross === true);
}

// ---- (d) the real Save Attendance button, twice ----
await openAttendance();
{
  const D = '2027-02-21', mark = dialogs.length;
  await setDate(D);
  report('(d) setup: fresh date holds 0 rows', (await idbRows(D)).length === 0);
  await click(/^Mark All Present$/); await sleep(500);
  await click(/^Save Attendance$/);
  await click(/^Mark All Present$/);
  await sleep(150);
  await shot('d-mid-save');
  await click(/^Save Attendance$/);
  const ms = await settle(D);
  const c = await counts(); const rows = await idbRows(D);
  report('(d) no alert appears', dialogs.length === mark, JSON.stringify(dialogs.slice(mark)));
  report('(d) settles at exactly 170 rows, one per student', rows.length === N && new Set(rows.map((x) => x.pupil)).size === N, `rows=${rows.length}`);
  report('(d) counts 170/0/0 and "All marks saved."', c.present === N && c.absent === 0 && c.unmarked === 0 && c.saved && !c.draft, JSON.stringify(c));
  await shot('d-settled');
  console.log(`   (d) settled after ${ms}ms`);
}

await browser.close(); if (server) server.close();
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(BASE_ONLY || failed === 0 ? 0 : 1);
