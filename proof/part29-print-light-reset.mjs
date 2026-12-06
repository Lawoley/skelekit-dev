// proof/part29-print-light-reset.mjs
//
// Real-browser proof that print resets the design tokens to light on a dark device too, in both apps.
// For each app, each stored theme (Light, Dark, Follow device) and each device colour scheme (light, dark),
// on a fresh profile, it reads the computed tokens and a token-styled probe element:
//   (a)/(b) under print-media emulation, --color-text, --color-bg, --color-surface, --color-accent-tint
//           and --color-border-strong all resolve to their light values in every combination that is
//           dark on screen (explicit Dark; Follow device on a dark device), and in the others;
//   (c) a probe element styled only by var(--color-text) / var(--color-surface) computes a dark text
//       colour on a light surface in print (the probe stands in for the totals figures and table cells,
//       which draw from the same tokens; no seed data is needed);
//   (d) in screen media the effective theme is unchanged: dark where Dark is chosen or Follow device
//       sits on a dark device, light otherwise;
//   (e) no page errors.
//
// Run (repo root):
//   AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-print-light-reset.mjs
//   PROOF_LIVE=https://lawoley.github.io/skelekit-dev/   run against the live build (through PROOF_PROXY,
//                                                         default http://127.0.0.1:18080)
//   PROOF_SHOTS  screenshot folder (default proof/part29-shots)
// Exit 0 only when every check passes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, BASE } = await import(path.join(RIG, 'lib.mjs'));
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

const TOKENS = ['--color-text', '--color-bg', '--color-surface', '--color-accent-tint', '--color-border-strong'];
const LIGHT = { '--color-text': '#000000', '--color-bg': '#ffffff', '--color-surface': '#ffffff', '--color-accent-tint': '#e6f7ee', '--color-border-strong': '#8ca1b3' };
const DARK = { '--color-text': '#f2f5f8', '--color-bg': '#0c1117', '--color-surface': '#161d26', '--color-accent-tint': '#123324', '--color-border-strong': '#4a5d72' };
// Screen light values: --color-text and --color-bg differ from the print reset's, so screen light is read, not assumed.

const readTokens = (page) => page.evaluate((names) => {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const n of names) out[n] = cs.getPropertyValue(n).trim().toLowerCase();
  let probe = document.getElementById('p29-probe');
  if (!probe) {
    probe = document.createElement('div');
    probe.id = 'p29-probe';
    probe.textContent = 'Total owed 1,234.00';
    probe.style.cssText = 'color:var(--color-text);background:var(--color-surface);border:1px solid var(--color-border-strong);padding:8px;position:fixed;top:0;left:0;z-index:99999';
    document.body.appendChild(probe);
  }
  const p = getComputedStyle(probe);
  out.probeColor = p.color; out.probeBg = p.backgroundColor;
  out.attr = document.documentElement.getAttribute('data-theme');
  return out;
}, TOKENS);

const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const same = (got, want) => TOKENS.every((t) => got[t] === want[t]);
const fmt = (got) => TOKENS.map((t) => `${t.replace('--color-', '')}=${got[t]}`).join(' ');

let screenLight = null;
for (const app of ['gbesebook', 'classregister']) {
  for (const theme of ['light', 'dark', 'device']) {
    for (const scheme of ['light', 'dark']) {
      const tag = `${app} theme=${theme} device=${scheme}`;
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 }, serviceWorkers: 'block', colorScheme: scheme,
        ...(LIVE ? { proxy: { server: PROXY }, ignoreHTTPSErrors: true } : {}),
      });
      await ctx.addInitScript(([a, t]) => { try { localStorage.setItem(`skelekit-${a}-theme`, t); } catch (e) {} }, [app, theme]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => { console.error('PAGEERROR', String(e).slice(0, 200)); failed++; });
      await page.goto(`${ORIGIN}/apps/${app}/`, { waitUntil: 'networkidle' });
      await sleep(600);
      const skip = page.getByText('Skip for now').first();
      if (await skip.count()) { await skip.click().catch(() => {}); await sleep(300); }

      const effectiveDark = theme === 'dark' || (theme === 'device' && scheme === 'dark');

      await page.emulateMedia({ media: 'screen', colorScheme: scheme });
      const scr = await readTokens(page);
      if (effectiveDark) report(`${tag}: screen keeps the dark tokens`, same(scr, DARK), fmt(scr));
      else {
        const isLight = TOKENS.every((t) => scr[t] !== DARK[t]) && scr['--color-bg'] !== '#0c1117';
        report(`${tag}: screen keeps the light tokens`, isLight, fmt(scr));
        if (!screenLight) screenLight = scr;
        else report(`${tag}: screen light tokens equal the other light readings`, same(scr, screenLight));
      }
      if (effectiveDark) await page.screenshot({ path: path.join(SHOTS, `p29-f21-${app}-${theme}-${scheme}-screen.png`) });

      await page.emulateMedia({ media: 'print', colorScheme: scheme });
      await sleep(150);
      const pr = await readTokens(page);
      report(`${tag}: print resolves the five tokens to light`, same(pr, LIGHT), fmt(pr));
      const c = contrast(pr.probeColor, pr.probeBg);
      report(`${tag}: token-styled element prints dark on light`, lum(rgb(pr.probeColor)) < 0.2 && lum(rgb(pr.probeBg)) > 0.8 && c >= 7,
        `${pr.probeColor} on ${pr.probeBg}, ${c.toFixed(1)}:1`);
      if (effectiveDark) await page.screenshot({ path: path.join(SHOTS, `p29-f21-${app}-${theme}-${scheme}-print.png`) });
      await ctx.close();
    }
  }
}

await browser.close();
if (server) server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
