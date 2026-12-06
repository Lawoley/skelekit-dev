// proof/part29-offline-first-load.mjs
//
// Real-browser proof that a first online load of either app leaves the service-worker cache holding the whole
// static module graph, so the app boots offline durably and does not lean on the browser's HTTP cache.
// (Pages serves files with "Cache-Control: max-age=600", so an HTTP-cache-backed offline boot lasts about ten minutes.)
//
// Per app, a fresh browser profile for each of a+b, c and d, 360px, real Chromium:
//   a  first online load boots; once the service worker is ready, the cache holds EVERY file of the static import
//      graph (the graph is walked here from the served files, then diffed against the cache listing)
//   b  offline straight after the first load, reload: the app boots, 0 page or request errors
//   c  the hard half, in its own fresh profile: after the first load, clear the HTTP cache without touching Cache
//      Storage (CDP Network.clearBrowserCache) before anything else loads, go offline, reload: the app still boots,
//      0 errors (the ten-minutes-later case)
//   d  a second online load boots, then an offline reload after it boots (0 errors)
//
// Targets:
//   TARGET=live  (default)  https://lawoley.github.io/skelekit-dev through the CONNECT forwarder at 127.0.0.1:18080
//   TARGET=local            a static server over REPO (default: this repo) that sends Cache-Control: max-age=600
//                           like Pages, so a scratch copy of an older commit can be run to show check c failing
//
// Run (repo root):  AUDIT_RIG=/path/to/audit-v2/rig node proof/part29-offline-first-load.mjs
//   REPO=/path/to/tree TARGET=local node proof/part29-offline-first-load.mjs
//   SHOTS=/dir sets the screenshot folder (default proof/part29-shots); CACHE_SUFFIX=v2 names the cache to read
//   (default v3, the current name). Exit code 0 only when every check passes.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TARGET = process.env.TARGET || 'live';
const REPO = process.env.REPO || path.join(HERE, '..');
const SHOTS = process.env.SHOTS || path.join(HERE, 'part29-shots');
const SUFFIX = process.env.CACHE_SUFFIX || 'v3';
const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs (it launches the cached Chromium build)'); process.exit(2); }
const { launch } = await import(path.join(RIG, 'lib.mjs'));
const PROXY = 'http://127.0.0.1:18080';
const LIVE = 'https://lawoley.github.io/skelekit-dev';
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

// ---- Target -----------------------------------------------------------------------------------------------------
let server = null;
let BASE = LIVE;
if (TARGET === 'local') {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
  server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(REPO, p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(REPO) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=600' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(8391, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:8391';
}
const basePath = new URL(BASE).pathname.replace(/\/$/, '');

// ---- The static import graph, walked from the served files ----------------------------------------------------------
async function served(rel) {
  const res = TARGET === 'local'
    ? { ok: fs.existsSync(path.join(REPO, rel)), text: async () => fs.readFileSync(path.join(REPO, rel), 'utf8') }
    : await fetch(`${LIVE}/${rel}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('not served: ' + rel);
  return res.text();
}
async function walkGraph(app) {
  const seen = new Set();
  const todo = [`apps/${app}/app.js`];
  while (todo.length) {
    const rel = todo.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const src = (await served(rel)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const specs = [];
    for (const m of src.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) specs.push(m[1]);
    for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const s of specs) if (s.startsWith('.')) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), s)));
  }
  return [...seen].sort();
}

async function cacheKeys(page, name) {
  return page.evaluate(async (n) => {
    if (!(await caches.has(n))) return [];
    const c = await caches.open(n);
    return (await c.keys()).map((r) => new URL(r.url).pathname);
  }, name);
}
async function booted(page) {
  try { await page.waitForSelector('#view > *', { timeout: 15000 }); return true; } catch (_) { return false; }
}


const browser = await launch();

// One fresh browser profile per scenario: an offline reload that is served through the HTTP cache makes the service
// worker's runtime cache store what it was served, so the scenarios must not share a profile.
async function freshFirstLoad(app, prefix, scenario) {
  const cacheName = `${app}-shell-${SUFFIX}`;
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    serviceWorkers: 'allow', colorScheme: 'light', ignoreHTTPSErrors: true,
    ...(TARGET === 'live' ? { proxy: { server: PROXY } } : {}),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + String(e).slice(0, 160)));
  page.on('requestfailed', (r) => errors.push('REQFAIL: ' + r.url().slice(-60) + ' ' + (r.failure()?.errorText || '')));
  const cdp = await ctx.newCDPSession(page);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `p29-f14-${prefix}-${n}.png`) });
  const offlineReload = async () => {
    errors.length = 0;
    await page.reload({ waitUntil: 'commit' }).catch((e) => errors.push('RELOAD: ' + String(e).slice(0, 100)));
    await sleep(3500);
    return booted(page);
  };
  console.log(`\n== ${app} (${TARGET}) — ${scenario} ==`);
  await page.goto(`${BASE}/apps/${app}/`, { waitUntil: 'networkidle' });
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(400); }
  const ok = await booted(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await sleep(1500);
  return { ctx, page, errors, cdp, shot, offlineReload, cacheName, ok };
}

for (const [app, prefix] of [['gbesebook', 'gb'], ['classregister', 'cr']]) {
  const graph = await walkGraph(app);

  // a and b — first load, cache listing diffed against the graph, then offline straight away
  {
    const s = await freshFirstLoad(app, prefix, 'checks a and b');
    report('a', 'first online load boots', s.ok);
    let keys = [];
    for (let i = 0; i < 20; i++) {
      keys = await cacheKeys(s.page, s.cacheName);
      if (graph.every((g) => keys.includes(`${basePath}/${g}`))) break;
      await sleep(500);
    }
    const missing = graph.filter((g) => !keys.includes(`${basePath}/${g}`));
    console.log(`  graph: ${graph.length} files; cache after first load: ${keys.length} entries; missing: ${missing.length}`);
    for (const k of keys.sort()) console.log('    ' + k.slice(basePath.length));
    report('a', `cache holds every file of the static import graph (${graph.length} walked, ${missing.length} missing)`, missing.length === 0, missing.join(', '));
    await s.shot('a-first-online');
    await s.ctx.setOffline(true);
    const b = await s.offlineReload();
    await s.shot('b-offline-after-first');
    report('b', 'offline reload straight after the first load boots with 0 errors', b && s.errors.length === 0, `booted=${b} errors=${s.errors.length} ${s.errors.slice(0, 3).join(' | ')}`);
    await s.ctx.close();
  }

  // c — first load, then the HTTP cache is removed (Cache Storage untouched) before anything else loads; offline reload
  {
    const s = await freshFirstLoad(app, prefix, 'check c (HTTP cache cleared)');
    report('c', 'first online load boots', s.ok);
    const before = (await cacheKeys(s.page, s.cacheName)).length;
    await s.cdp.send('Network.enable');
    await s.cdp.send('Network.clearBrowserCache');
    await s.ctx.setOffline(true);
    const c = await s.offlineReload();
    await s.shot('c-offline-http-cache-cleared');
    report('c', 'offline reload with the HTTP cache cleared boots with 0 errors', c && s.errors.length === 0, `booted=${c} errors=${s.errors.length} ${s.errors.slice(0, 3).join(' | ')} (Cache Storage entries before the clear: ${before})`);
    await s.ctx.close();
  }

  // d — second online load, then offline reload
  {
    const s = await freshFirstLoad(app, prefix, 'check d (second load)');
    await s.page.reload({ waitUntil: 'networkidle' });
    report('d', 'second online load boots', await booted(s.page));
    await sleep(1500);
    await s.ctx.setOffline(true);
    const d = await s.offlineReload();
    await s.shot('d-offline-after-second');
    report('d', 'offline reload after the second load boots with 0 errors', d && s.errors.length === 0, `booted=${d} errors=${s.errors.length} ${s.errors.slice(0, 3).join(' | ')}`);
    await s.ctx.close();
  }
}

await browser.close();
if (server) server.close();
console.log(`\nTOTAL passed=${passed} failed=${failed}`);
process.exit(failed ? 1 : 0);
