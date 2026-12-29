#!/usr/bin/env node
/**
 * Build Konto as ONE HTML file: minified JS + CSS inlined into index.html.
 * Same URL, same origin, same IndexedDB. No module waterfall on bad networks.
 * Run after any Konto/kit change:  node apps/konto/build-single.mjs
 * Uses esbuild via npx (pinned).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const tmp = mkdtempSync(join(tmpdir(), 'konto-bundle-'));
const jsOut = join(tmp, 'bundle.js');
const cssOut = join(tmp, 'bundle.css');

const esbuild = (args) =>
  execFileSync('npx', ['-y', 'esbuild@0.28.2', ...args], { stdio: 'inherit' });

esbuild([join(here, 'app.js'), '--bundle', '--minify', '--format=iife',
  '--target=es2020', '--legal-comments=none', `--outfile=${jsOut}`]);
esbuild([join(root, 'kit', 'shell.css'), '--minify', `--outfile=${cssOut}`]);

const js = readFileSync(jsOut, 'utf8').replaceAll('</script', '<\\/script');
const css = readFileSync(cssOut, 'utf8').replaceAll('</style', '<\\/style');
const icon = 'data:image/svg+xml;base64,' +
  readFileSync(join(here, 'icon.svg')).toString('base64');

const html = readFileSync(join(here, 'index.template.html'), 'utf8')
  .replace('__ICON_DATA_URI__', icon)
  .replace('__KONTO_CSS__', () => css)
  .replace('__KONTO_JS__', () => js);

if (html.includes('__KONTO_') || html.includes('__ICON_')) {
  throw new Error('unreplaced placeholder in generated index.html');
}
writeFileSync(join(here, 'index.html'), html);
console.log(`index.html ${html.length} bytes, gzip ${gzipSync(html, { level: 9 }).length} bytes`);
