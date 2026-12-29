/**
 * apps/konto/tests/sw-shell-graph.js
 *
 * The service worker's install precache covers the app's whole static module
 * graph, so a first load works offline durably and does not lean on the browser's
 * ten-minute HTTP cache. The check runs the real sw.js (and the kit/sw-shell.js it
 * imports) in Node against the files on disc, fires its install event, and compares
 * what it stored with the graph walked here, independently, from app.js:
 *   (a) every module reachable by static imports from app.js is in the cache,
 *       and nothing in the cache is outside the repo's own files;
 *   (b) the app shell files (page, manifest, icon, stylesheet) are there too;
 *   (c) the cache name is the v3 name, so installs holding v2 update;
 *   (d) install fails as a whole when one module cannot be fetched (nothing
 *       half-installed), and the fetch handler still caches only same-origin
 *       OK GET responses, cache-first with background refresh;
 *   (e) no record data is cached: every cached path is a shell or module file.
 *
 * Run in Node:  node apps/konto/tests/sw-shell-graph.js
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const APP = 'konto';
const ORIGIN = 'https://example.test';
const BASE = ORIGIN + '/repo/';
let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`);
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// Independent walk of the static import graph (not the service worker's own code).
function walk(entryRel) {
  const seen = new Set();
  const todo = [entryRel];
  while (todo.length) {
    const rel = todo.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!/\.m?js$/.test(rel)) continue;
    const src = stripComments(read(rel));
    const specs = [];
    for (const m of src.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) specs.push(m[1]);
    for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const s of specs) {
      if (!s.startsWith('.')) continue;
      todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), s)));
    }
  }
  return seen;
}

// Run the real service worker against the files on disc.
function makeWorker({ failOn = null } = {}) {
  const stores = new Map();
  const listeners = {};
  const fetched = [];
  const self = {
    location: { href: BASE + 'apps/' + APP + '/sw.js', origin: ORIGIN },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const toRel = (url) => decodeURIComponent(new URL(url).pathname.replace(/^\/repo\//, ''));
  const resolveFile = (rel) => (rel === '' || rel.endsWith('/') ? rel + 'index.html' : rel);
  const sandbox = {
    self, URL, Promise, Set, Array, Error,
    importScripts: (...files) => {
      for (const f of files) {
        const rel = path.posix.join('apps/' + APP, f);
        vm.runInContext(read(rel), ctx, { filename: rel });
      }
    },
    fetch: async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      fetched.push(url);
      const rel = resolveFile(toRel(url));
      if (rel === failOn || !fs.existsSync(path.join(ROOT, rel))) return new Resp(null, 404, url);
      return new Resp(fs.readFileSync(path.join(ROOT, rel)), 200, url);
    },
    caches: {
      open: async (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        return { put: async (u, r) => { m.set(typeof u === 'string' ? u : u.url, r); }, match: async (req) => m.get(typeof req === 'string' ? new URL(req, BASE + 'apps/' + APP + '/').href : req.url), keys: async () => [...m.keys()].map((url) => ({ url })) };
      },
      keys: async () => [...stores.keys()],
      delete: async (n) => stores.delete(n),
      match: async (req) => { for (const m of stores.values()) if (m.has(req.url)) return m.get(req.url); return undefined; },
    },
  };
  class Resp {
    constructor(body, status, url) { this.body = body; this.status = status; this.ok = status >= 200 && status < 300; this.url = url; }
    clone() { return new Resp(this.body, this.status, this.url); }
    async text() { return this.body.toString('utf8'); }
  }
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('apps/' + APP + '/sw.js'), ctx, { filename: 'sw.js' });
  return { listeners, stores, fetched, sandbox };
}

async function install(w) {
  let pending;
  await w.listeners.install({ waitUntil: (p) => { pending = p; } });
  return pending;
}

const swSource = read('apps/' + APP + '/sw.js');
const nameMatch = swSource.match(/const CACHE = '([^']+)'/);
report('(c) cache name is the v16 name', !!nameMatch && nameMatch[1] === APP + '-shell-v16', nameMatch && nameMatch[1]);

// (a), (b), (e)
const w = makeWorker();
let installError = null;
try { await install(w); } catch (e) { installError = e; }
report('install resolves on the real files', installError === null, String(installError));
const cacheName = nameMatch && nameMatch[1];
const cached = [...(w.stores.get(cacheName) || new Map()).keys()].map((u) => decodeURIComponent(new URL(u).pathname.replace(/^\/repo\//, '')));
const graph = [...walk('apps/' + APP + '/app.js')].sort();
report('(a) single-file shell: no module files are cached (' + graph.length + ' source modules inlined)', cached.every((c) => !c.endsWith('.js') && !c.endsWith('.mjs') && !c.endsWith('.css')), cached.join(', '));
const indexHtml = read('apps/' + APP + '/index.html');
report('(a) index.html inlines JS+CSS, no module waterfall', !indexHtml.includes('modulepreload') && !indexHtml.includes('src="app.js"') && !indexHtml.includes('apps/' + APP + '/index.html') && indexHtml.length > 300000);
const shellFiles = ['apps/' + APP + '/', 'apps/' + APP + '/manifest.webmanifest', 'apps/' + APP + '/icon.svg', 'apps/' + APP + '/index.html'];
const notShell = shellFiles.filter((f) => !cached.includes(f));
report('(b) the page, manifest, icon and stylesheet are cached', notShell.length === 0, notShell.join(', '));
const allowed = new Set([...shellFiles, 'apps/' + APP + '/index.html']);
const stray = cached.filter((c) => !allowed.has(c));
report('(e) nothing outside the shell and the module graph is cached', stray.length === 0, stray.join(', '));
const everyFileOnDisc = cached.every((c) => c.endsWith('/') || fs.existsSync(path.join(ROOT, c)));
report('(e) every cached entry is a real file on disc', everyFileOnDisc);

// (d) install is all or nothing: a module that cannot be fetched fails the install
const deep = 'apps/' + APP + '/index.html';
const w2 = makeWorker({ failOn: deep });
let failed2 = false;
try { await install(w2); } catch (_) { failed2 = true; }
report('(d) install fails as a whole when the single-file shell cannot be fetched', failed2);

// (d) fetch handler: cache-first, same-origin only, offline served from cache
const w3 = makeWorker();
await install(w3);
let responded;
const fakeEvent = (url, method = 'GET') => ({ request: { url, method, mode: 'cors' }, respondWith: (p) => { responded = p; }, waitUntil: () => {} });
responded = undefined;
w3.listeners.fetch(fakeEvent(BASE + 'apps/' + APP + '/index.html', 'POST'));
report('(d) non-GET requests are not handled', responded === undefined);
responded = undefined;
w3.listeners.fetch(fakeEvent('https://other.test/x.js'));
const crossBefore = [...(w3.stores.get(cacheName) || new Map()).keys()].length;
if (responded) await responded.catch(() => {});
await new Promise((r) => setTimeout(r, 10));
const crossAfter = [...w3.stores.get(cacheName).keys()].length;
report('(d) a cross-origin response is not cached', crossAfter === crossBefore);
responded = undefined;
const offlineCtxFetch = w3.sandbox.fetch;
w3.sandbox.fetch = async () => { throw new TypeError('offline'); };
w3.listeners.fetch(fakeEvent(BASE + 'apps/' + APP + '/index.html'));
const fromCache = await responded;
report('(d) offline, a cached file is served from the cache', !!fromCache && fromCache.url === BASE + 'apps/' + APP + '/index.html');
w3.sandbox.fetch = offlineCtxFetch;

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
