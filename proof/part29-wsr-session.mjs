// proof/part29-wsr-session.mjs
//
// Real-browser proof that the ClassRegister Whole Session Report opens on the session being viewed
// (360px, light), on the 170-student register restored through Settings and POLLED to completion before any reading:
//   (d) with no viewing session set, the report opens on the open session, "(so far)" where it applies;
//   (a) after Start New Session (2027/2028) and choosing "2026/2027 — closed, viewing only" in the Profile session
//       chooser, the Scores view reads "First Term · 2026/2027 — past session, viewing only", "942 scores", no Add Scores;
//   (b) the Whole Session Report opened from the term banner reads "Whole Session Report — 2026/2027" (no "(so far)")
//       and holds Johnson Abioye and the saved scores;
//   (c) the report's own Session picker still switches to 2027/2028 and back;
//   (e) no page errors.
//
// Run (repo root, local build):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD PROOF_SEED=/path/to/classregister-170.json node proof/part29-wsr-session.mjs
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
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `p29-f19-${n}.png`) });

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
const viewText = () => page.evaluate(() => document.querySelector('#view').textContent.replace(/\s+/g, ' '));
const openWsrFromBanner = async () => {
  const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find((x) => /Term · \d{4}\/\d{4}/.test(x.textContent)); if (!b) return false; b.click(); return true; });
  await sleep(800);
  const chosen = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button, #view a')].find((x) => x.textContent.trim() === 'Whole Session Report'); if (!b) return false; b.click(); return true; });
  await sleep(1500);
  return opened && chosen;
};
const pickSession = async (name) => {
  const r = await page.evaluate((n) => {
    const root = document.querySelector('#view [aria-label="Session"]');
    if (!root) return 'no Session picker';
    const toggle = root.matches('button') ? root : root.querySelector('button');
    if (toggle && !root.querySelector('[role="option"]')) toggle.click();
    return 'ok';
  }, name);
  await sleep(500);
  const clicked = await page.evaluate((n) => {
    const opts = [...document.querySelectorAll('#view [aria-label="Session"] button, #view [aria-label="Session"] [role="option"], [role="listbox"][aria-label="Session"] *')];
    const o = opts.find((x) => x.textContent.trim() === n || x.textContent.trim().startsWith(n));
    if (!o) return false; o.click(); return true;
  }, name);
  await sleep(1500);
  return r === 'ok' && clicked;
};

try {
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
  const seeded = !!db && db.pupils.length === 170 && db.subjects.length === 6 && db.att.length === 360 && db.scores.length === 942;
  report('seed fully restored (170 students, 6 subjects, 360 attendance, 942 scores)', seeded,
    db ? `students=${db.pupils.length} subjects=${db.subjects.length} attendance=${db.att.length} scores=${db.scores.length}` : 'IDB read failed');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot'); await sleep(900);

  // (d) No viewing session set: the report opens on the open session.
  report('(d) opened the Scores view', await goPivot('Scores'));
  report('(d) Whole Session Report opened from the term banner', await openWsrFromBanner());
  const open0 = await viewText();
  const openTitle = (open0.match(/Whole Session Report — \d{4}\/\d{4}( \(so far\))?/) || [''])[0];
  console.log('  open-session title:', JSON.stringify(openTitle));
  const openSession = (openTitle.match(/(\d{4}\/\d{4})/) || [])[1];
  report('(d) with no viewing session the report opens on the open session, "(so far)" where it applies', openSession === '2026/2027' && /\(so far\)/.test(openTitle), openTitle);
  await shot('d-open-session-report');

  // Start New Session 2027/2028 from Settings.
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Home/.test(x.textContent) && x.textContent.trim().startsWith('←')); if (b) b.click(); });
  await sleep(700);
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings'); await sleep(600);
  await page.evaluate(() => { const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.trim() === 'Session'); if (h) h.scrollIntoView({ block: 'start' }); });
  await page.locator('input[aria-label="New session name"]').fill('2027/2028');
  report('Start New Session tapped', await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Start New Session'); if (!b) return false; b.click(); return true; }));
  await sleep(1200);

  // Choose the closed session in the Profile session chooser.
  await page.locator('.app-header__disc').first().click(); await sleep(350);
  await page.getByText('Profile', { exact: true }).first().click(); await sleep(1000);
  const chose = await page.evaluate(() => {
    const opt = [...document.querySelectorAll('[aria-label="Academic Session"] button, [aria-label="Academic Session"] [role="option"]')].find((o) => o.textContent.includes('2026/2027') && /closed/i.test(o.textContent));
    if (!opt) return false; opt.click(); return true;
  });
  await sleep(1200);
  report('closed session chosen from the Profile session chooser', chose);
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith('←')); if (b) b.click(); });
  await sleep(900);

  // (a) Scores on the closed session.
  report('(a) opened Scores', await goPivot('Scores'));
  const sc = await page.evaluate(() => {
    const txt = document.querySelector('#view').textContent.replace(/\s+/g, ' ');
    return { txt: txt.slice(0, 220), hasAdd: !![...document.querySelectorAll('#view button')].find((x) => x.textContent.trim() === 'Add Scores') };
  });
  report('(a) Scores reads "First Term · 2026/2027 — past session, viewing only"', /First Term · 2026\/2027 — past session, viewing only/.test(sc.txt), sc.txt);
  report('(a) Scores shows "942 scores"', /942 scores/.test(sc.txt));
  report('(a) no Add Scores button', !sc.hasAdd);
  await shot('a-scores-closed-session');

  // (b) The report opened from the term banner is the viewed session's report.
  report('(b) Whole Session Report opened from the term banner', await openWsrFromBanner());
  const w = await viewText();
  const title = (w.match(/Whole Session Report — \d{4}\/\d{4}( \(so far\))?/) || [''])[0];
  console.log('  viewing-session title:', JSON.stringify(title));
  report('(b) the report reads "Whole Session Report — 2026/2027"', title === 'Whole Session Report — 2026/2027', title);
  report('(b) no "(so far)"', !/\(so far\)/.test(title));
  report('(b) the report holds Johnson Abioye', /Johnson Abioye/.test(w));
  report('(b) the report is not the empty report', !/No scores recorded yet/.test(w));
  await shot('b-report-on-viewing-session');

  // (c) The report's own Session picker still switches.
  report('(c) Session picker switched to 2027/2028', await pickSession('2027/2028'));
  const t2 = (((await viewText()).match(/Whole Session Report — \d{4}\/\d{4}( \(so far\))?/)) || [''])[0];
  report('(c) the report reads 2027/2028 (open session, so far)', /^Whole Session Report — 2027\/2028/.test(t2), t2);
  await shot('c-picker-2027');
  report('(c) Session picker switched back to 2026/2027', await pickSession('2026/2027'));
  const w3 = await viewText();
  const t3 = (w3.match(/Whole Session Report — \d{4}\/\d{4}( \(so far\))?/) || [''])[0];
  report('(c) the report reads 2026/2027 again, with Johnson Abioye', t3 === 'Whole Session Report — 2026/2027' && /Johnson Abioye/.test(w3), t3);
  await shot('c-picker-back-2026');

  report('(e) no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  if (server) server.close();
}
console.log(`\nTOTAL pass=${passed} fail=${failed}`);
if (failed) process.exit(1);
