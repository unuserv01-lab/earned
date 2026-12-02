// P3 dashboard — real build (F8).
//
// `tsc` alone cannot ship this UI: @forge/bridge is CommonJS, and a
// browser <script> cannot load a bare CJS specifier. The build therefore
// bundles src/dashboard-ui/main.ts with esbuild — the esbuild binary
// already present in node_modules as a transitive dependency of vitest
// (no new package installed, no bundler config beyond this file).
// Type-checking is separate: `npm run typecheck` runs the root
// tsconfig plus tsconfig.ui.json (DOM lib for main.ts).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

const TAB_IDS = ['tab-licenses', 'tab-backtest', 'tab-approvals', 'tab-reality-check'];
const RESOLVER_METHODS = ['getLicenses', 'getBacktest', 'getApprovals', 'getRealityCheck'];
const MIN_BYTES = 10 * 1024;

// Build stamp: sha256 of the UI sources (first 12 hex chars), NOT a
// timestamp — a timestamp would make every CI run rewrite app.js with
// a new stamp and leave the tree dirty forever. The stamp changes
// exactly when the UI source changes. style.css is a UI source too
// (2 Dec 2026: the CSS moved out of index.html into its own file),
// so a CSS-only change also re-stamps the bundle.
const stampHash = createHash('sha256');
for (const f of ['src/dashboard-ui/main.ts', 'src/dashboard-ui/render.ts', 'static/dashboard/style.css']) {
  stampHash.update(readFileSync(new URL(`../${f}`, import.meta.url)));
}
const stamp = stampHash.digest('hex').slice(0, 12);
await build({
  entryPoints: ['src/dashboard-ui/main.ts'],
  bundle: true,
  outfile: 'static/dashboard/app.js',
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  banner: { js: `/* EARNED dashboard build ${stamp} */` },
  logLevel: 'silent',
});

// Verify the output: exists, non-trivial, carries the four tab ids and
// the four resolver method names (i.e. the real @forge/bridge invoke
// calls survived bundling), and the shell references it.
const outPath = new URL('../static/dashboard/app.js', import.meta.url);
const out = readFileSync(outPath, 'utf8');
const size = statSync(outPath).size;
if (size <= MIN_BYTES) {
  throw new Error(`dashboard build too small: ${size} bytes (expected > ${MIN_BYTES})`);
}
for (const id of TAB_IDS) {
  if (!out.includes(id)) throw new Error(`dashboard build missing tab id: ${id}`);
}
for (const method of RESOLVER_METHODS) {
  if (!out.includes(method)) throw new Error(`dashboard build missing resolver call: ${method}`);
}
const shell = readFileSync(new URL('../static/dashboard/index.html', import.meta.url), 'utf8');
for (const id of TAB_IDS) {
  if (!shell.includes(id)) throw new Error(`dashboard shell missing tab id: ${id}`);
}
if (!shell.includes('app.js')) throw new Error('dashboard shell does not load app.js');
// The dashboard CSS lives in its own file, linked from the shell:
// Forge Custom UI does not apply the inline <style> block that used
// to live in index.html (2 Dec 2026 — Tuan's screenshot review:
// default serif font, plain tab buttons, Backtest cards stacked).
// The build fails if the file or the link is missing.
const cssPath = new URL('../static/dashboard/style.css', import.meta.url);
const css = readFileSync(cssPath, 'utf8');
if (css.length <= 1024) {
  throw new Error(`dashboard style.css too small: ${css.length} bytes (expected > 1024)`);
}
if (!shell.includes('<link rel="stylesheet" href="./style.css" />')) {
  throw new Error('dashboard shell does not link style.css');
}
if (!css.includes('.lic-table--main')) {
  throw new Error('dashboard style.css missing the Licenses table rules');
}
// 2 Dec 2026: nowrap + ellipsis on .lic-table truncated Licenses
// values in the v2.13.0 re-capture ("earned...", "SHADC", "0....").
// The table wraps instead — fail the build if truncation returns.
// Polish round (2 Dec 2026, Tuan's 10:31 review): headers are
// nowrap (T-92) and the table scrolls inside .lic-table-wrap —
// fail the build if either rule disappears.
// Mid-word fix round (2 Dec 2026): wrapping split values mid-word
// at 816px ("SHADOW" -> "SHAD OW"), so main-table CELLS are nowrap
// too (T-92) — fail the build if the cell-nowrap rule disappears.
if (css.includes('text-overflow: ellipsis') || css.includes('table-layout: fixed')) {
  throw new Error('dashboard style.css truncates table cells (ellipsis / fixed layout)');
}
if (!css.includes('.lic-table-wrap') || !css.includes('.lic-table--main th')) {
  throw new Error('dashboard style.css missing the Licenses table wrap / header-nowrap rules');
}
if (!css.includes('.lic-table--main td { white-space: nowrap; }')) {
  throw new Error('dashboard style.css missing the Licenses table cell-nowrap rule (values split mid-word, T-92)');
}
if (!out.startsWith('/* EARNED dashboard build ')) {
  throw new Error('dashboard build missing build stamp header');
}
console.log(`dashboard build OK: ${size} bytes, stamp ${stamp}`);
