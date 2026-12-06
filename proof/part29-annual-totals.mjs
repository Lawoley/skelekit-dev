// proof/part29-annual-totals.mjs
//
// Real-browser proof that the ClassRegister annual report totals read as one cell per figure (360px, light),
// on the 170-student register (1472 rows, restored through Settings and POLLED to completion before any reading):
//   (a) Johnson Abioye's annual report shows separate .sk-pd-totals__cell cells for the average, the grade and the position,
//       each holding one figure; the average and the position are recomputed here from the stored scores (IndexedDB);
//   (b) no .sk-pd-totals__value element joins figures with " · " (screen copy and print copy);
//   (c) the attendance and promotion cells are still there, one figure each;
//   (d) the three cells sit inside the totals block and inside the 360px viewport, and no value is clipped;
//   (e) no page errors.
//
// Run (repo root, local build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED=/path/to/classregister-170.json node proof/part29-annual-totals.mjs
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
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `p29-f17-${n}.png`) });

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
const goPivot = async (label) => {
  const ok = await page.evaluate((t) => { const el = [...document.querySelectorAll('.sk-home-pivot')].find((b) => b.textContent.trim().startsWith(t)); if (!el) return false; el.click(); return true; }, label);
  await sleep(1200); return ok;
};
const ordinal = (n) => { const v = n % 100; const s = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); return n + s; };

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

// Expected figures, recomputed from the stored scores: a student's subject percentage is the sum of scores over the
// sum of maxima; the overall is the mean over subjects with scores; the position is the standard competition rank.
const overall = new Map();
for (const p of db.pupils) {
  const by = new Map();
  for (const s of db.scores.filter((r) => r.pupil === p.id)) { const a = by.get(s.subject) || [0, 0]; a[0] += s.score; a[1] += s.maxScore; by.set(s.subject, a); }
  if (by.size) overall.set(p.id, [...by.values()].reduce((t, a) => t + 100 * a[0] / a[1], 0) / by.size);
}
const JOHNSON = db.pupils.find((p) => `${p.firstName} ${p.lastName}` === 'Johnson Abioye');
const avg = overall.get(JOHNSON.id);
const rank = 1 + [...overall.values()].filter((v) => v > avg).length;
const expAvg = `Annual Average: ${Math.round(avg * 10) / 10}%`;
const expPos = `${ordinal(rank)} in class`;
console.log(`  expected from IndexedDB: ${expAvg} | ${expPos}`);

const read = () => page.evaluate(() => {
  const view = document.querySelector('#view') || document.body;
  const blocks = [...view.querySelectorAll('.sk-pd-totals')].map((b) => ({
    cells: [...b.querySelectorAll('.sk-pd-totals__cell')].map((c) => ({
      text: c.textContent.replace(/\s+/g, ' ').trim(),
      values: [...c.querySelectorAll('.sk-pd-totals__value')].map((v) => v.textContent.replace(/\s+/g, ' ').trim()),
      scrollOk: [...c.querySelectorAll('.sk-pd-totals__value')].every((v) => v.scrollWidth <= v.clientWidth + 1),
      right: Math.round(c.getBoundingClientRect().right), left: Math.round(c.getBoundingClientRect().left),
    })),
    right: Math.round(b.getBoundingClientRect().right),
  }));
  const values = [...view.querySelectorAll('.sk-pd-totals__value')].map((v) => v.textContent.replace(/\s+/g, ' ').trim());
  return { blocks, values, vw: document.documentElement.clientWidth };
});

try {
  report('opened the Scores view', await goPivot('Scores'));
  const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /Term · \d{4}\/\d{4}/.test(x.textContent)); if (!b) return false; b.click(); return true; });
  report('term banner opened', opened); await sleep(800);
  report('Whole Session Report chosen', await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Whole Session Report'); if (!b) return false; b.click(); return true; }));
  await sleep(1500);
  const pickerOpen = await page.evaluate(() => { const root = document.querySelector('[aria-label="Individual annual reports"]'); if (!root) return false; (root.querySelector('button') || root).click(); return true; });
  report('Individual annual reports picker opened', pickerOpen); await sleep(1000);
  const first = await page.evaluate(() => { const o = [...document.querySelectorAll('.sk-ref-picker-option')]; if (!o.length) return null; const t = o[0].textContent.trim(); o[0].click(); return t; });
  report('first option picked is Johnson Abioye', !!first && first.includes('Abioye'), JSON.stringify(first));
  await sleep(1500);

  const r = await read();
  console.log('  totals blocks:', JSON.stringify(r.blocks.map((b) => b.cells.map((c) => c.values))));
  const screen = r.blocks[0];
  const vals = screen ? screen.cells.map((c) => c.values.join('|')) : [];
  const iAvg = vals.findIndex((v) => v.startsWith('Annual Average'));
  report('(a) average cell reads the stored average, one figure', iAvg >= 0 && vals[iAvg] === expAvg, JSON.stringify(vals[iAvg]));
  const iGrade = vals.findIndex((v) => /^[A-F] — /.test(v));
  report('(a) grade cell is its own cell and reads "B — Very Good"', iGrade >= 0 && iGrade !== iAvg && vals[iGrade] === 'B — Very Good', JSON.stringify(vals[iGrade]));
  const iPos = vals.findIndex((v) => / in class$/.test(v));
  report('(a) position cell is its own cell and reads the stored rank', iPos >= 0 && iPos !== iAvg && iPos !== iGrade && vals[iPos] === expPos, JSON.stringify(vals[iPos]));
  report('(a) the three figures sit in three different cells, in the order average, grade, position', iAvg >= 0 && iAvg < iGrade && iGrade < iPos, `indexes ${iAvg},${iGrade},${iPos}`);
  report('(a) each of those cells holds exactly one value element', [iAvg, iGrade, iPos].every((i) => i >= 0 && screen.cells[i].values.length === 1));
  report('(b) no .sk-pd-totals__value joins figures with " · " (every totals value on the page)', r.values.length > 0 && r.values.every((v) => !v.includes(' · ')), JSON.stringify(r.values.filter((v) => v.includes(' · '))));
  report('(c) attendance cell unchanged', vals.some((v) => /^Attendance for the session: \d+ of \d+ days \(\d+(\.\d+)?%\)$|^Attendance for the session: no register days yet$/.test(v)), JSON.stringify(vals.find((v) => v.startsWith('Attendance'))));
  report('(c) promotion cell unchanged', vals.includes('Promotion: not recorded'), JSON.stringify(vals.find((v) => v.startsWith('Promotion'))));
  report('(c) the block holds exactly five cells', vals.length === 5, `cells=${vals.length}`);
  report('(d) every cell sits inside the block and the 360px viewport; no value is clipped',
    screen && screen.cells.every((c) => c.left >= 0 && c.right <= r.vw && c.scrollOk) && screen.right <= r.vw, `viewport=${r.vw} block right=${screen && screen.right}`);
  await page.evaluate(() => { const t = document.querySelector('.sk-pd-totals'); if (t) t.scrollIntoView({ block: 'center' }); });
  await sleep(300);
  await shot('annual-totals-360');
  // Print copy: under print media the totals block of the printed document lays its cells out in one row.
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.emulateMedia({ media: 'print' }); await sleep(600);
  const pr = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.sk-pd-totals')].find((x) => x.getBoundingClientRect().width > 0);
    if (!b) return null;
    const cells = [...b.querySelectorAll('.sk-pd-totals__cell')].map((c) => {
      const v = c.querySelector('.sk-pd-totals__value'); const r = c.getBoundingClientRect();
      return { text: v.textContent.trim(), w: Math.round(r.width), top: Math.round(r.top), over: v.scrollWidth > v.clientWidth + 1 };
    });
    const br = b.getBoundingClientRect();
    return { cells, blockW: Math.round(br.width), left: Math.round(br.left), right: Math.round(br.right) };
  });
  console.log('  print totals block:', JSON.stringify(pr));
  report('(d) print: five cells drawn, none overflowing its box, all within the page width',
    !!pr && pr.cells.length === 5 && pr.cells.every((c) => !c.over) && pr.right <= 794, pr ? `block ${pr.left}..${pr.right}px, cell widths ${pr.cells.map((c) => c.w).join('/')}, tops ${[...new Set(pr.cells.map((c) => c.top))].join('/')}` : 'no printed totals block');
  await page.emulateMedia({ media: 'screen' }); await page.setViewportSize({ width: 360, height: 844 });
  report('(e) no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  report('proof completed without exception', false, String(e).slice(0, 300));
}
console.log(`TOTAL pass=${passed} fail=${failed}`);
await ctx.close(); await browser.close();
if (server) server.close();
process.exit(failed ? 1 : 0);
