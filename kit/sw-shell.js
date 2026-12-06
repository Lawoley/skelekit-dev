// kit/sw-shell.js — the service-worker precache, derived from the module graph.
//
// A classic script loaded by each app's sw.js through importScripts. It defines
// self.skPrecacheShell(cache, files, entry): fetch the listed files and every module
// the entry module reaches through static imports (and literal dynamic imports),
// store each one in the cache, and fail as a whole if any one cannot be fetched.
// Because the list of modules is read from the import statements themselves, adding a
// kit module needs no edit to any service worker, and the two apps cannot drift.
//
// The cache only ever receives the app's own files. Record data lives in IndexedDB.

(function () {
  // import x from './a.js'; import { x } from "./a.js"; export { x } from './a.js'; import './a.js'
  const STATIC_RE = /(?:^|[\n;])[ \t]*(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\n;])[ \t]*import\s*['"]([^'"]+)['"]/g;
  const DYNAMIC_RE = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

  function specifiersOf(source) {
    const found = [];
    for (const re of [STATIC_RE, DYNAMIC_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(source))) found.push(m[1] || m[2]);
    }
    // Only the app's own files: relative specifiers. Bare names never occur offline.
    return found.filter((s) => s.startsWith('./') || s.startsWith('../'));
  }

  async function skPrecacheShell(cache, files, entry) {
    const base = self.location.href;
    const seen = new Set();
    let level = [...files, entry].map((f) => new URL(f, base).href);
    while (level.length) {
      const fresh = level.filter((u) => !seen.has(u));
      fresh.forEach((u) => seen.add(u));
      const next = await Promise.all(fresh.map(async (url) => {
        // 'reload' skips the HTTP cache so the precache holds one consistent release.
        const res = await fetch(url, { cache: 'reload' });
        if (!res.ok) throw new Error('precache: ' + res.status + ' ' + url);
        await cache.put(url, res.clone());
        if (!/\.m?js$/.test(new URL(url).pathname)) return [];
        return specifiersOf(await res.text()).map((s) => new URL(s, url).href);
      }));
      level = next.flat();
    }
    return [...seen];
  }

  self.skPrecacheShell = skPrecacheShell;
  self.skSpecifiersOf = specifiersOf;
})();
