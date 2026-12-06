// proof/part29-silent-drive-window.mjs
//
// Real-browser proof that the automatic backup's silent Drive route never opens a window.
// Fresh browser profile per app, 360px, Chromium. For BOTH apps:
//   (a) automatic backup is off by default, at 18:00
//   (b) enabled and due on an empty book: no window, no stamp, no Home prompt
//   (c) enabled and due with one record, on reload: zero windows, the "Back up now" prompt appears
//       on Home with the needs-sign-in wording, no stamp is set
//   (d) no page errors
// The script can fail: against a build whose silent route asks Google with prompt=none, (c) counts
// the accounts.google.com window and fails.
//
// Run (repo root):
//   AUDIT_RIG=/path/to/audit-v2/rig PROOF_PROXY=http://127.0.0.1:18080 node proof/part29-silent-drive-window.mjs
//   PROOF_BASE  origin to test (default: serve PROOF_REPO, or this repo, on a local port)
//   PROOF_REPO  folder to serve when PROOF_BASE is not set (a scratch copy of any tree)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder (it holds playwright-core)'); process.exit(2); }
const { chromium } = createRequire(path.join(RIG, 'lib.mjs'))('playwright-core');
const EXE = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PROXY = process.env.PROOF_PROXY || 'http://127.0.0.1:18080';
const REPO = path.resolve(process.env.PROOF_REPO || path.join(HERE, '..'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

let server = null;
let BASE = (process.env.PROOF_BASE || '').replace(/\/$/, '');
if (!BASE) {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
}
console.log(`target ${BASE}${server ? ' (serving ' + REPO + ')' : ''}`);

const brief = (u) => { try { const x = new URL(u.replace(/^-> /, '')); const q = x.searchParams; return x.host + x.pathname + (q.get('prompt') ? ' prompt=' + q.get('prompt') : '') + (q.get('client_id') ? ' client_id=' + q.get('client_id').slice(0, 12) + '…' : ''); } catch (_) { return u.slice(0, 80); } };
let passed = 0, failed = 0;
const report = (n, ok, d = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openSettings(page) {
  await page.locator('.app-header__disc:visible').first().click(); await sleep(600);
  await page.getByText('Settings', { exact: true }).first().click(); await sleep(900);
}
async function goHome(page) {
  const back = page.locator('button', { hasText: '← Home' }).first();
  if (await back.count()) { await back.click(); await sleep(700); }
  else { await page.reload({ waitUntil: 'networkidle' }); await sleep(800); }
}

for (const app of ['gbesebook', 'classregister']) {
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 360, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true, proxy: { server: PROXY, bypass: '127.0.0.1,localhost' } });
  const errors = []; let popups = 0; const urls = [];
  const page = await ctx.newPage();
  page.on('popup', (p) => {
    popups++;
    urls.push(p.url());
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) urls.push('-> ' + f.url()); });
  });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  page.on('dialog', async (d) => { await d.accept(); });
  await page.goto(`${BASE}/apps/${app}/`, { waitUntil: 'networkidle' }); await sleep(1000);
  await page.getByRole('button', { name: 'Skip for now' }).click({ timeout: 15000 }); await sleep(1000);
  await openSettings(page);
  const s = await page.evaluate(() => {
    const t = document.querySelector('.sk-auto-backup input[type="checkbox"]');
    const tm = document.querySelector('.sk-auto-backup input[type="time"]');
    return { toggle: t ? t.checked : null, time: tm ? tm.value : null };
  });
  report(`${app} (a) automatic backup off by default, 18:00`, s.toggle === false && s.time === '18:00', `toggle=${s.toggle} time=${s.time}`);

  await page.evaluate(() => {
    const t = document.querySelector('.sk-auto-backup input[type="checkbox"]');
    t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true }));
    const tm = document.querySelector('.sk-auto-backup input[type="time"]');
    tm.value = '00:01'; tm.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(4000);
  const stampKey = `skelekit-${app}-last-backup`;
  const empty = await page.evaluate((k) => localStorage.getItem(k), stampKey);
  await goHome(page);
  const homeEmpty = await page.evaluate(() => !!document.querySelector('.sk-backup-prompt'));
  report(`${app} (b) enabled and due on an empty book: no window, no stamp, no Home prompt`,
    popups === 0 && empty === null && !homeEmpty, `popups=${popups} stamp=${empty} prompt=${homeEmpty}`);

  if (app === 'gbesebook') {
    await page.locator('.sk-home-pivot', { hasText: 'Customers' }).first().click(); await sleep(700);
    await page.getByText('Add Customer', { exact: true }).click(); await sleep(700);
    const form = page.locator('.sk-form').first();
    await form.locator('input[aria-label="First Name"], input[name="firstName"]').first().fill('Test');
    await form.locator('input[aria-label="Last Name"], input[name="lastName"]').first().fill('Drive');
    await form.locator('input[aria-label="Phone"], input[name="phone"]').first().fill('08000000001');
    await form.locator('button[type="submit"]').first().click(); await sleep(900);
  } else {
    await page.locator('.sk-home-pivot', { hasText: 'Students' }).first().click(); await sleep(700);
    await page.getByText('Add Student', { exact: true }).click(); await sleep(700);
    const form = page.locator('.sk-form').first();
    await form.locator('input[aria-label="First Name"], input[name="firstName"]').first().fill('Test');
    await form.locator('input[aria-label="Last Name"], input[name="lastName"]').first().fill('Drive');
    const g = form.locator('select').first();
    await g.selectOption({ label: 'Female' }).catch(async () => { await g.selectOption('Female'); });
    await form.locator('button[type="submit"]').first().click(); await sleep(900);
  }
  popups = 0; urls.length = 0;
  await page.reload({ waitUntil: 'networkidle' }); await sleep(1000);
  await goHome(page);
  let prompt = '';
  for (let i = 0; i < 16; i++) {
    prompt = await page.evaluate(() => document.querySelector('.sk-backup-prompt')?.innerText || '');
    if (prompt) break;
    await sleep(1000);
  }
  await sleep(2000); // let any late window appear before counting
  const after = await page.evaluate((k) => ({
    stamp: localStorage.getItem(k),
    btn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Back up now'),
  }), stampKey);
  const google = urls.filter((u) => /accounts\.google\.com/.test(u));
  report(`${app} (c) due + one record, on reload: zero windows`, popups === 0,
    `popups=${popups}${google.length ? ' google=' + google.map(brief).join(' ; ') : ''}`);
  report(`${app} (c) Back up now prompt on Home with the needs-sign-in wording`,
    !!prompt && after.btn && /not run|sign in|signed in|Google/i.test(prompt), prompt.replace(/\n/g, ' | '));
  report(`${app} (c) no stamp is set`, after.stamp === null, `stamp=${after.stamp}`);
  report(`${app} (d) no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close(); await browser.close();
}
if (server) server.close();
console.log(`TOTAL ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
