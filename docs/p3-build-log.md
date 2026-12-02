# EARNED P3 — Build Log

Append-only log for the P3 (dashboard) build. Each step is appended below; nothing
earlier is rewritten.

---

## Step 0 — Verify GitHub push tree matches local (2026-12-01, ~23:58 WIB)

**Method:** GitHub API only — `GET /repos/unuserv01-lab/earned/git/trees/c6a8797e633df66093675d32f64e767693d93983?recursive=1`.
No `git fetch`, no `git diff`/`git log`/`git status` against origin/main. Local side:
`git ls-tree -r <ref> --name-only` + `git hash-object <file>` per file (read-only).
Raw remote tree saved as evidence: `out/_meta/remote-tree-c6a8797.json`
(API response: `truncated: false`, tree sha matches the requested commit.)

### Result: ✅ IDENTICAL — remote tree == local HEAD 34646a4

| Tree | Files (blobs) |
|---|---|
| Remote `c6a8797e633df66093675d32f64e767693d93983` | 74 |
| Local HEAD `34646a4` | 74 |
| Local `9af3ad1` | 73 |

- Files only in remote: **none**
- Files only in local `34646a4`: **none**
- Same path, different blob SHA: **none** — all 74 paths match byte-for-byte
  (identical blob SHAs).

### Remote vs local `9af3ad1` — exactly the expected one-file diff

- Only in remote (added): `docs/p2-live-verification-report.md`
- Only in local `9af3ad1`: none
- Same path, different blob SHA: none

Local `34646a4` vs local `9af3ad1` confirms the same single addition. This is the
report file added in commit `34646a4` and uploaded in push batch 1 — exactly as
expected.

### SHA-mismatch note

Commit SHAs differ between local and GitHub (`34646a4` local vs
`c6a8797e633df66093675d32f64e767693d93983` on GitHub) because the web UI creates
new commits when files are uploaded through it. That is expected and harmless:
**content (blob SHAs) is what matters, and all 74 blobs match.** Do not try to
"fix" the commit-SHA difference by force-pushing, amending, or rebasing.

### Starting state (gate for P3)

- Local HEAD: `34646a4` (tree clean)
- Remote main: `c6a8797e633df66093675d32f64e767693d93983` (28 P2 files pushed via
  web UI in 11 commits)
- CI: local `npm run ci` green 180/180; GitHub CI green on final HEAD
  (run 46680786009)
- T-20-real: **GREEN** (live, verified 1 Dec 22:16 WIB)
- Owner decision: R-P1-1 = **MERGED** (1 Dec 23:55 WIB, via Claude)

### P3 scope

Dashboard, tabs in build order: **Licenses → Backtest → Approvals → Reality
Check** (brief §4). Draft UI with Lebrel before the credit expires 3 Dec 22:00.
Only merge what passes `npm run ci`.

### New rules for P3/P4

- (a) Tests use live-shaped data (no P0/skeleton rows in counts; demo via KVS
  demo reset or realistic issues).
- (b) Live verification before any PASS is written — a PASS claim must rest on a
  live check, not on a local run alone.

---

## Tab 1 — Licenses

_Status: not started._

_Work, verification, and result to be appended here._

---

## Tab 2 — Backtest

_Status: not started._

_Work, verification, and result to be appended here._

---

## Tab 3 — Approvals

_Status: not started._

_Work, verification, and result to be appended here._

---

## Tab 4 — Reality Check

_Status: not started._

_Work, verification, and result to be appended here._

---

## Lebrel spend

| Call | Model | Est. tokens | Est. cost |
|---|---|---|---|
| | | | |

## Lebrel spend — P3 UI drafts (2026-12-01)

Model: lebrel/deepseek-v4.1-flash-uncensored ($0.33 in / $1.32 out per 1M tokens). Tokens estimated as chars ÷ 4 (prompt + reply); the helper returns no usage.

| Tab | Est. tokens in | Est. tokens out | Est. cost |
| --- | ---: | ---: | ---: |
| licenses | ~376 | ~2111 | ~$0.0029 |
| backtest | ~323 | ~1587 | ~$0.0022 |
| approvals | ~383 | ~2654 | ~$0.0036 |
| reality-check | ~357 | ~1846 | ~$0.0026 |
| **Total** | **~1439** | **~8198** | **~$0.0113** |

---

## Data layer — dashboard resolvers + smoke check (2026-12-02, ~00:10–01:10 WIB)

Worker: data-layer subagent. No Lebrel calls (code written by hand) — Lebrel $0 for this step.

### What was built

- **Manifest indexes (new — KVS entity queries REQUIRE an index):**
  `license/by-category` (partition categoryId, range updatedAt),
  `license-event/by-category` (partition categoryId, range createdAt),
  `gate-decision/by-decision` (partition decision, range createdAt).
  The `license` entity had NO index at all, so no list was possible before.
  These take effect only after deploy; whether Forge backfills the new
  indexes over pre-existing rows is UNVERIFIED — the live check below must
  show the TD-4 row, or the fallback (direct key read) is what saves the tab.
- **`src/adapters/storage/kvsLicenseStore.ts`**: `listLicenses(categoryId)`,
  `listEventsByCategory(categoryId, limit)` (evidence parsed back from its
  JSON string, id = row key), `listEventsByAgent`. `LicenseStore` interface
  + `InMemoryLicenseStore` extended the same way. (Name `listEventsByCategory`:
  the older test helper `listEvents(agentId, categoryId)` already exists.)
- **`src/adapters/storage/gateDecisionStore.ts` (new):** `KvsGateDecisionStore`
  + `InMemoryGateDecisionStore` — `save` + `listDecisions` (one `by-decision`
  partition per value, merged newest-first). NOTE: no handler persists gate
  decisions yet (`gate()` is pure and never called in production), so the
  live Approvals list is EMPTY until a writer lands — that is the current
  truth, not a bug in this layer.
- **`src/adapters/datasource/sampleFixtureData.ts` (generated):** the SAMPLE
  fixture embedded as a TS module — Forge has no `fs`, so the backtest
  resolver cannot read `fixtures/sample-project/issues.json` at runtime.
  Single source of truth stays the JSON file; T-76 asserts deep equality.
- **`src/core/dashboard/data.ts` (new):** pure data functions
  `getLicensesData`, `getBacktestData`, `getApprovalsData`,
  `getRealityCheckData` + `computeBacktestMetrics`, `computeRealityCheck`,
  `isPendingDecision` (HOLD/SHADOW_ONLY = pending). `toResolved` (resolve.ts)
  is exported and reused — no duplicated row mapping.
- **`src/index.ts`:** resolvers `getLicenses`, `getBacktest`, `getApprovals`,
  `getRealityCheck` (exact contract names). **`src/handlers/smoke.ts`:**
  `check=dashboard-data` returns the SAME four payloads via the same
  functions (`liveDashboardDeps()` in `src/handlers/dashboard.ts`).

### Decisions / assumptions (for the coordinator)

- Backtest result carries `nTotal` and NO `nLive` field on purpose; ECE is
  computed directly (not via `computeEvidence`, whose n>=30 gate would null
  it for the 8-row fixture). The replay writes into an in-memory collector,
  never into KVS — reading the dashboard creates no forecast rows.
- Reality Check counts RESOLVED + live-origin (mode live/shadow) + HIDDEN
  rows with an outcome only — the same conservative rule as licensing
  (`toResolved` defaults a missing mode to 'backtest', so P0 rows with no
  mode are excluded; VISIBLE rows are excluded too). Pinned by T-78b.
- `getLicensesData` falls back to a direct `getLicense` for earned-estimator
  when the index list misses it (T-84) — insurance against a non-backfilled
  index after deploy.
- SAMPLE backtest goldens (T-75): nTotal 8, hitRate 0.75, naiveHitRate 0.875,
  brier 0.1925625, wilsonLow = wilsonLower(0.75, 8, 1.64), bss ≈ -0.027,
  ece = ece(goldens).

### Verification (local only — NOT live)

- `npm run ci` green: **197/197 tests** (180 prior + 17 new T-70–T-84).
- Tests: `tests/p3-dashboard-data.test.ts` — T-70 live T-20-real row
  (SHADOW, n=2, nLive=1, naiveHit=1, 'need 18 more', brier 0.0925, hitRate 1,
  lastDemotionAt ABSENT); T-71 earned-estimator first; T-72 events newest-first;
  T-73 decisions merge + pending classification; T-74/75 SAMPLE metrics finite;
  T-76 fixture copy == JSON file; T-77/77b/78/78b reality check incl. hand-computed
  spearman 0.8; T-79 P0 row (no mode/visibility) resolves + counts, no NaN;
  T-80 S4 bug #2 regression (live key 'done' resolves; 'new' does not);
  T-81 exact resolver contracts; T-83 smoke returns identical payloads;
  T-83b wrong token → 403; T-84 index-miss fallback.

### UNVERIFIED-live — coordinator to run after deploy

All four methods are UNVERIFIED-live. Command (replace URL + token with the
deployed smoke webtrigger values):

```
curl '<smoke-webtrigger-url>?token=<SMOKE_TOKEN>&check=dashboard-data'
```

Correct response: HTTP 200, `{ "ok": true, "licenses": {...}, "backtest": {...},
"approvals": {...}, "realityCheck": {...} }` with:
- `licenses.licenses[0].agentId` = `earned-estimator`, `level` = `SHADOW`,
  `n` = 2, `nLive` = 1, `reason` = `need 18 more`, `brier` = 0.0925,
  `hitRate` = 1, `lastDemotionAt` key ABSENT (not null), `updatedAt` an ISO string;
- `licenses.events[0]` the TD-4 event (newest first);
- `backtest.source` = `SAMPLE`, `backtest.result.nTotal` = 8, no `nLive` key,
  all rates finite;
- `approvals.decisions` = `[]` (expected — no gate-decision writer exists yet);
- `realityCheck.enabled` = true, `n` = number of resolved live forecasts
  (live: TD-2 + TD-4 = 2, if both still RESOLVED), `spearman` a number or null
  with a one-sentence `note` — never a fabricated number.
- If `licenses.licenses` is EMPTY live, the new `by-category` index did not
  backfill: check `check=license&agent=earned-estimator` (direct key read)
  — if that returns the row, the fallback path is what needs confirming, and
  the index needs investigation before the tab can be trusted.

### Commits (local only — NO push, NO deploy)

- `d4c1afa` manifest indexes + list stores + SAMPLE fixture module
  (note: this commit also swept in the other worker's in-progress files —
  `docs/p3-build-log.md`, `docs/p3-ui-drafts/*`, `out/_meta/remote-tree-c6a8797.json`
  — because `git add -A` ran while that worker was creating them and a piped
  `npm run ci | tail` masked the first typecheck failure; the red state was
  fixed in the next commit, history was NOT rewritten per §0)
- `fb608f7` fix listEvents name clash + unused import — CI green (180/180)
- `e6bed30` dashboard data functions + 4 resolvers + smoke check=dashboard-data
- `610935f` dashboard data tests T-70–T-84 — CI green (197/197)

---

## Step 3 — Frontend: @forge/bridge install (2026-12-02, ~00:10 WIB)

**Task 1 result: SUCCESS — no stop needed.** `npm install @forge/bridge`
succeeded on the first try (network available). Installed version
**7.4.0**, pinned EXACT in package.json (`"@forge/bridge": "7.4.0"`,
no caret) + package-lock.json. No other package installed.

## Step 4 — Real build + shell + four tabs (2026-12-02, ~00:15 WIB)

**Build (F8).** `scripts/build-ui.mjs` now ACTUALLY builds: esbuild
bundles `src/dashboard-ui/main.ts` (incl. the real `@forge/bridge`
`invoke`) into `static/dashboard/app.js` as a browser IIFE, then
verifies the output exists, is > 10 KB (actual **256,420 bytes**),
contains the four tab ids and the four resolver method names, and that
the shell loads it. Why esbuild and not `tsc`: `@forge/bridge` 7.4.0
ships CommonJS, which a browser `<script>` cannot load as a bare
specifier — `tsc` cannot bundle it. The esbuild binary used is the
one already in node_modules as a transitive dependency of vitest
(`node_modules/.bin/esbuild` resolves); **no new package installed**.
`tsconfig.ui.json` (DOM lib, bundler module resolution) type-checks
`src/dashboard-ui/`; the root tsconfig excludes it, and
`npm run typecheck` now runs both configs.

**Bridge 7.x quirk (found by typecheck, fixed in code):**
`invoke<T>` returns `Promise<T | { body: T; metadata? }>`
(`InvokeResponse` in `@forge/bridge/out/types`, NOT re-exported from
the package index). At runtime the bridge returns the body directly
unless metadata was requested — we never request it — so `main.ts`
unwraps only the `{ body }` shape. None of the four resolver payloads
has a top-level `body` key, so the check is unambiguous.

**Build stamp is a content hash, not a timestamp:** the header is
`/* EARNED dashboard build <sha256(main.ts + render.ts)[:12]> */`.
A timestamp stamp made every CI run rewrite `app.js` and leave the
tree dirty; the hash stamp is byte-reproducible (verified: two
consecutive builds produce identical sha256
`0511fa83…`). The stamp changes exactly when UI source changes.

**Structure (testability design).** `src/dashboard-ui/render.ts` is
pure functions returning HTML strings (`renderLicenses`,
`renderBacktest`, `renderApprovals`, `renderRealityCheck`, plus
`loadingHtml`/`errorHtml`) — tested in node with NO DOM. Only the
thin `src/dashboard-ui/main.ts` touches `document`/`invoke` (tab
switching, lazy load per tab, loading/error states). Source `.ts`
lives only under `src/dashboard-ui/`; `static/dashboard/` holds the
shell + the built `app.js` (committed — the resource dir is deployed
as-is). Tab order: Licenses, Backtest, Approvals, Reality Check.
Copy follows the Lebrel drafts in `docs/p3-ui-drafts/`.

**Assumptions / deviations (recorded, not hidden):**
- **Reality Check display heuristic (coordinator decision):** show
  Spearman whenever n >= 2 (mathematically defined); when n < 10 add
  a "Weak signal — fewer than 10 resolved points" note. This is a
  DISPLAY heuristic, NOT a policy gate — the UI never presents it as
  a spec rule.
- **Backtest has NO per-ticket table.** The `getBacktest` payload
  carries aggregate metrics only — no per-ticket rows — and T-81 pins
  the exact result keys, so the frontend worker did NOT extend the
  resolver contract. The tab shows the SAMPLE banner, the five metric
  cards (Brier, Wilson low, BSS, ECE, hit rate vs naive), the replay
  counts, and an honest note where the table would go ("The
  getBacktest payload carries aggregate metrics only — no per-ticket
  rows"). A per-ticket table needs a resolver field the data layer
  does not provide yet — P4 follow-up, not fabricated here.
- **Licenses demotion cell:** an absent `lastDemotionAt` renders as
  "—" (task rule), not the draft's "never demoted". `updatedAt` is
  always shown with every row.
- **Approvals empty state:** honest copy — no gate decisions exist
  live because the gate writer does not exist yet (planned for P4).

**Tests (T-85–T-92, `tests/p3-dashboard-ui.test.ts`, 13 tests):**
live T-20-real row (reason + updatedAt render, demotion "—", no
"null"); row WITH `lastDemotionAt` renders the date; SAMPLE banner
exact copy; no fabricated per-ticket rows; Approvals empty copy names
the missing gate writer + P4; pending/decided split + claim vs
proven + gap; Reality Check spearman-null shows "—" (never a
fabricated number) + weak-signal note; n >= 10 drops the note;
disabled + n = 0 states; loading/error states carry the message.
T-90 is the S4 bug #2 regression: a payload polluted with a Jira
`statusCategory: 'Done'` renders byte-identical, and no tab output
contains `statusCategory`.

### Verification (local only — NOT live)

- `npm run ci` green: **210/210 tests** (197 prior + 13 new
  T-85–T-92). Build output 256,420 bytes, stamp `875522e9300b`.
- The rendered UI is **UNVERIFIED-live** (see list below).

### UNVERIFIED-live — coordinator to run after deploy

Browser check needed (this worker has no live browser): open the
deployed dashboard and verify, with screenshots per tab:
- All four tabs render; no blank tab on load or on tab switch.
- SAMPLE banner visible on the Backtest tab.
- Licenses tab shows the live SHADOW row (earned-estimator, n=2,
  nLive=1, reason "need 18 more", brier 0.0925, hitRate 1,
  `lastDemotionAt` cell "—", `updatedAt` shown).
- Approvals tab shows the honest empty state (live decisions are
  empty until P4's gate writer exists).
- Reality Check shows the live value (n = resolved live forecasts)
  or the correct null/empty state — never a fabricated number.
- A resolver failure (e.g. with the bridge unreachable) shows the
  error message in the tab, not a blank pane.

### Commits (local only — NO push, NO deploy)

- `7e18da3` install @forge/bridge 7.4.0 (exact pin) — CI green (197/197)
- `1552f39` real build (esbuild bundle, 256 KB) + shell + 4-tab renderers — CI green (197/197)
- `268c6d3` dashboard UI tests T-85–T-92 + deterministic build stamp — CI green (210/210)

---

## Step 5 — Index-CREATING dashboard fallback (2026-12-02, ~00:20–00:35 WIB)

### The live failure (verified by the coordinator, not a guess)

- Deployed v2.9.0 to development. `curl '...?check=dashboard-data'`
  returned:
  `{"ok": false, "error": "Cannot query index [by-category] yet because it is still being created. Try again later"}`.
- Index status at the time (`forge storage entities indexes list -e
  development`): the three NEW indexes were CREATING —
  `license/by-category`, `license-event/by-category`,
  `gate-decision/by-decision`. All older indexes (incl.
  `license-event/by-agent`, `gate-decision/by-forecast`, all `by-key`)
  were ACTIVE.

### Root cause (verified in the code before fixing)

`getLicensesData` / `getApprovalsData` in
`src/core/dashboard/data.ts` called the indexed list methods with no
`try/catch`, so an index-readiness throw failed the whole dashboard
payload. The T-84 fallback only handled the case where the index
query SUCCEEDED but returned no primary row (backfill miss) — it
never ran when the query itself threw. Same shape in all three call
sites: `listLicenses` and `listEventsByCategory` (by-category
indexes) and `listDecisions` (by-decision index, one query per
decision value).

### Fix (`src/core/dashboard/data.ts`; `src/adapters/storage/licenseWriter.ts`)

- New `isIndexNotReadyError(error)`: matches ONLY the KVS
  index-readiness shape — `/cannot query index/i`, plus the
  `index [name] is still being created` / `index [name] not found`
  wordings. Any other error still throws; the fallback never masks a
  genuine failure.
- `licenses`: on an index error, `listLicenses` degrades to `[]` and
  the EXISTING T-84 direct-key fallback recovers the primary row via
  `getLicense('earned-estimator', category)`. Other agents' rows stay
  unavailable until `license/by-category` is ACTIVE.
- `events` (shared helper `listEventsForDashboard`, used by both
  `getLicensesData` and `getApprovalsData`): on an index error, fall
  back to `listEventsByAgent('earned-estimator', limit)` — the
  `by-agent` index is ACTIVE, so the TD-4 event is still reachable.
  Other agents' events stay unavailable until `by-category` is ACTIVE.
- `decisions`: on an index error, fall back to `[]` — no gate writer
  exists yet, so live decisions are empty anyway; `[]` is honest, not
  a fabrication.
- Seam change (genuinely belongs there): `listEventsByAgent` added to
  the `LicenseStore` interface + `InMemoryLicenseStore`
  (`licenseWriter.ts`). `KvsLicenseStore` already had the method; the
  fallback must go through the injected seam, not around it. The T-84
  stub store was updated for interface conformance (mechanical only).
- Freeze untouched. No deploy, no push, no new tokens, no Rovo chats,
  no Lebrel calls.

### Tests (T-93–T-96, `tests/p3-dashboard-data.test.ts`, 4 new tests)

Stub stores throw the EXACT live error string
(`Cannot query index [by-category] yet because it is still being
created. Try again later`):

- T-93: throw on `listLicenses` → primary license still returned
  (SHADOW, n=2, nLive=1, reason `'need 18 more'`) via direct key read,
  events present.
- T-94: throw on `listEventsByCategory` → events come from the
  by-agent fallback (TD-4 event present).
- T-95: throw on `listDecisions` (+ `listEventsByCategory`) →
  decisions `[]`, no throw, TD-4 event present via by-agent fallback.
- T-96: a NON-index error (`Error('boom')`) from `listLicenses`,
  `listEventsByCategory`, and `listDecisions` each still throws.

### Verification (local only — NOT live)

- `npm run ci` green: **214/214 tests** (210 prior + 4 new T-93–T-96).
  Build output 256,420 bytes, stamp `875522e9300b` (unchanged).

### UNVERIFIED-live — coordinator to run after redeploy

Curl `check=dashboard-data` against the redeployed development app:

- **While the three indexes are still CREATING** (expected now):
  `{"ok": true, ...}` — `licenses.licenses` contains ONLY the
  earned-estimator SHADOW row (n=2, nLive=1, reason `"need 18 more"`,
  brier 0.0925, hitRate 1); `licenses.events` and `approvals.events`
  contain the TD-4 event (`le_earned-estimator_1796082929000_a1b2c3`);
  `approvals.decisions` is `[]`; backtest + realityCheck unchanged.
- **Once the indexes are ACTIVE**: the same `{"ok": true, ...}`
  response, with `licenses.licenses` now also listing any other-agent
  rows and events covering all agents (live: only earned-estimator
  rows exist, so the payload should look the same as the CREATING
  case — the difference is the rows now come from the index, not the
  fallbacks).
- **Must NOT happen in either case:** `{"ok": false, "error":
  "Cannot query index ..."}`.

### Commits (local only — NO push, NO deploy)

- `fec5072` p3: index-creating dashboard fallback — KVS 'Cannot query
  index' degrades, non-index errors still throw — CI green (210/210)
- (tests T-93–T-96 + this log entry — see `git log` for the SHA; CI
  green 214/214)

---

## Step 6 — Live verification of the data layer (coordinator, 2026-12-02 ~00:40 WIB)

**Deploy:** v2.10.0 to development (after v2.9.0 deploy + the index fallback fix).
Deploy notes: the first `forge deploy` attempt failed on the analytics
prompt (non-TTY; fixed with `forge settings set usage-analytics false
--non-interactive` — must be re-run after a VM replacement because
`/tmp/forge-config` is fresh). The second attempt hit Forge's
"continue deployment while reindexing?" confirm prompt
(`promptToContinueDeploymentWhileReindexing`), which also cannot render
in non-TTY. Waited until all three new indexes were ACTIVE, then the
deploy went through clean (lint clean).

**Live smoke `check=dashboard-data` — VERIFIED (curl, v2.10.0):**
`{"ok": true, ...}` — all four methods return live data:
- Licenses: earned-estimator SHADOW, n=2, nLive=1, reason `'need 18 more'`,
  brier 0.0925, hitRate 1, `lastDemotionAt` key ABSENT (never null),
  updatedAt `2026-12-01T15:15:28.691Z`. Events: 2 (`'need 18 more'`,
  `'need 20 more'`).
- Backtest: source `'SAMPLE'`, nTotal 8, hitRate 0.75, naiveHitRate 0.875,
  brier 0.1925625, wilsonLow 0.46097, bss -0.027, ece 0.16875,
  replayed 8, skipped 1. No `nLive` key. Matches T-75 exactly.
- Approvals: decisions `[]` (expected — no gate writer exists yet),
  events 2.
- Reality Check: enabled true, spearman null, n=1, note "Only 1 resolved
  live forecast exists, and at least 2 are needed for a rank
  correlation." — n=1 (not 2) because TD-2 is a P0 row: mode-less, so
  `toResolved` defaults it to `'backtest'` and it is excluded from the
  live pairs (T-78b rule, working as designed). Only TD-4 counts as live.
- Regression: `check=license&agent=earned-estimator` still green —
  same row, `hasLastDemotionAt: false`, `lastDemotionAtIsNull: false`.

**Still UNVERIFIED-live — the rendered UI itself.** The data layer is
proven live; what the user SEES in the Jira global page is not. A
browser check (parent's job) must cover: all four tabs render with no
blank tab on load or switch; SAMPLE banner visible on Backtest; Licenses
shows the live SHADOW row (n=2, nLive=1, "need 18 more", brier 0.0925,
hitRate 1, demotion "—", updatedAt shown); Approvals shows the honest
empty state; Reality Check shows the live null state (never fabricated);
a resolver failure shows the error message, not a blank pane.
Screenshots per tab, for the demo video.

### Commits (local only — NO push)

- `fec5072` + `1f69948` index-creating fallback fix + tests T-93–T-96
  (CI green 214/214)
- (this log entry — see `git log` for the SHA)

### Styling fix — 2 Dec 2026 ~10:05–10:20 WIB (deploy v2.13.0)

**Evidence (Tuan's review, 2 Dec 10:04, of the four dashboard
screenshots delivered 10:00):** data live OK on all four tabs, BUT the
CSS is not applied — default serif font, plain tab buttons, Backtest
metric cards stacked vertically instead of in a grid. The Licenses
header "Last demotion · Updated" renders as one merged cell, and the
Reality Check line reads "— Spearman (provisional)".

**ASSUMPTION (UNVERIFIED — recorded, not proven):** Forge Custom UI
blocks the inline `<style>` block in `static/dashboard/index.html`.
The fix below follows from that assumption; if the re-check still
shows unstyled UI, the assumption is wrong and the cause must be
re-investigated (e.g. resource path, CSP, or a stale deploy).

**Fix:**
- CSS moved verbatim from `index.html` into
  `static/dashboard/style.css`, loaded with
  `<link rel="stylesheet" href="./style.css" />`. `scripts/build-ui.mjs`
  now verifies `style.css` exists (>1 KB, carries the Licenses column
  widths) and the `<link>` is present in `index.html`, failing the
  build otherwise; `style.css` also joined the build-stamp hash inputs.
- Licenses table: "Last demotion" and "Updated" are now two separate
  columns (header + row cells), with explicit per-column widths scoped
  to `.lic-table--main` (12% each for the two date columns, so a
  "2026-12-01 15:15" timestamp fits).
- Reality Check: the metric line is now label-first —
  "Spearman (provisional): —" (was "— Spearman (provisional)").
- Tests: T-85/T-86 updated in place to the split cells, T-91 pins the
  label-first order (no new tests; count stays 238/238).

**CI + deploy:** `npm run ci` green, **238/238 tests**, build OK
(258987 bytes, stamp `756fddc40f7e`), check-manifest OK. Deployed to
development as **v2.13.0** (lint clean, no reindexing). Commits:
`2fc78a1` (UI code) + `4f4b52e` (rebuilt bundle).

**Styling PASS: NOT WRITTEN.** The fix is deployed but styling is
UNVERIFIED-live until browser screenshots after this deploy show the
styling applied. The re-check is the parent's browser capture, NOT a
request to Tuan. Do not claim the styling works before then.

## Truncation regression + fix (2 Dec ~10:24 WIB, deploy v2.14.0)

**Found:** browser re-capture 2 Dec 10:16 showed the styling applied
on all four tabs, BUT the Licenses main table truncated values with
ellipsis ("earned...", "SHADC", "0...."). Cause (verified by reading
the CSS, not guessed): v2.13.0 combined `table-layout: fixed` + 12
explicit per-column widths + `overflow: hidden; text-overflow:
ellipsis; white-space: nowrap` on every cell.

**Fix:** `.lic-table` is now `table-layout: auto` (columns size to
content); cells use `white-space: normal; overflow-wrap: anywhere;
vertical-align: top`; the fixed widths are removed. The split "Last
demotion" / "Updated" columns are untouched. `scripts/build-ui.mjs`
now fails the build if `text-overflow: ellipsis` or `table-layout:
fixed` ever returns to the CSS. New regression test T-92 pins the
fix (CSS must contain `.lic-table--main` and `overflow-wrap:
anywhere`, and must not contain `text-overflow: ellipsis`,
`table-layout: fixed`, or `white-space: nowrap`).

**Check:** headless Chromium layout measurement on the real
`renderLicenses` output + real `style.css`: old CSS 4 overflowing
cells, new CSS 0, table still 960px wide (fits the pane, no
horizontal overflow).

**CI + deploy:** `npm run ci` green, **239/239 tests**, build OK
(258987 bytes, stamp `b1735eab1bd9`), check-manifest OK. Deployed to
development as **v2.14.0**. Commits: `67108e0` (fix + test) +
`ddaac08` (rebuilt bundle).

**Styling PASS: WRITTEN 2 Dec 10:26.** Browser re-capture after
v2.14.0 (hard refresh, 4 tabs) shows the styling applied on all
four tabs and all 12 Licenses values fully readable, no ellipsis.
One cosmetic note: narrow headers wrap mid-word ("Wilso n low",
"Bri er") — readable, no information hidden. No version string is
displayed on the dashboard itself, so the version is inferred from
the fix being present after the hard refresh, not read off the page.

## Polish round (2 Dec ~10:35 WIB, deploy v2.15.0)

**Trigger:** Tuan re-verified the dashboard live from his own
screenshot 2 Dec 10:31 (all four tabs; Approve/Reject buttons not
yet seen live) and asked for small polish. The styling PASS from
10:26 stands; this round is polish only — no new PASS is written
here. The parent re-captures after this deploy to confirm it.

**Fix 1 — Licenses headers break mid-word:** the 10:26 re-capture
showed "Wilso n low", "Bri er", "BS S", "Reaso n", "demotio n",
"SHA DOW" — `overflow-wrap: anywhere` on narrow auto-sized
columns. Fix: header `th` nowrap (`.lic-table--main th`),
table wrapped in `.lic-table-wrap` (`overflow-x: auto`, so a
too-wide table scrolls instead of breaking), min-width 64px on
the Level column (`.col-level` on th + td, SHADOW fits on one
line). **T-92 updated in place** (it used to forbid all
`white-space: nowrap`): it now REQUIRES the th-nowrap rule and
the wrapper, while still forbidding ellipsis truncation and
fixed table layout and requiring cells to wrap. The guard is not
weakened silently — the change and its reason are recorded here,
and `scripts/build-ui.mjs` now also fails the build if the
wrapper or the th-nowrap rule disappears.

**Fix 2 — tagline repeated 2-3x per screen:** "Every agent
starts in SHADOW..." appeared in the shell header (index.html)
AND in the Licenses lede, the Backtest pane-sub, the Approvals
subtitle, and the Reality Check footer. It now appears ONLY in
the shell header. Tab-specific copy replaces it: Licenses "One
row per agent: its level, its record, and what it still needs.";
Backtest "Historical replay of agent points against resolved
outcomes."; Approvals "Decisions awaiting a human, and decisions
already made."; the Reality Check footer is removed. New test
T-125 pins this (zero copies in any tab render, exactly one in
the shell).

**Fix 3 — Backtest hit definition:** per-ticket table now states
"Hit = within 1 step on the Fibonacci scale of the final value."
Verified against the code before adding: `isHit()` in
`src/core/domain/fibonacci.ts` (tolerance default 1) with the
default policy `tolerance: 1` (`src/config/policy.default.ts:8`).
New test T-126 pins the wording.

**CI + deploy:** `npm run ci` green, **241/241 tests** (239 + T-125
+ T-126), build OK (258779 bytes, stamp `8db2a9428c58`),
check-manifest OK. Deployed to development as **v2.15.0**.
Note: deploy output again mentioned "eligible for Runs on
Atlassian" — recorded only as an unconfirmed observation, NOT
used in Devpost.

**Assumption recorded:** the mid-word breaks were caused by
`overflow-wrap: anywhere` on narrow auto-sized columns (verified
by reading the CSS + the re-capture pixels, not guessed). If the
parent's re-capture still shows mid-word breaks, the cause must
be re-investigated (e.g. pane narrower than 960px, stale deploy).

## Licenses values split mid-word + fix (2 Dec ~10:44 WIB, deploy v2.16.0)

**Found:** after the polish round (headers nowrap, Level min-width
64px, tagline once, Backtest hit note), the parent's re-capture
showed headers fixed BUT values still split mid-word: "SHAD / OW",
"earne / d- / estim / ator", "story_poi / nt_estima / tion",
"0.09 / 25". Reproduced headless before the fix: at the 816px
re-capture width (one-page US-Letter PDF = 1275px at 150dpi) the
Range-based break detector found 4 split words; the badge was
squeezed to 54px (natural 62px) and the Level td to 70px.
Mechanism: `.lic-table { width: 100% }` + `table-layout: auto` +
`overflow-wrap: anywhere` let auto layout crush a column below its
content width — `anywhere` makes a word's min-content ~1 character,
so the table never outgrew the pane and never scrolled; columns
squeezed and words broke instead.

**Fix:** main-table cells are nowrap (`.lic-table--main td {
white-space: nowrap; }`) — a cell's min-content is now its whole
unbroken value, so the table grows past the pane and scrolls inside
`.lic-table-wrap` instead of squeezing. The scoped
`overflow-wrap: anywhere` rule on `.lic-table--main` is removed
(the shared `.lic-table` rule still wraps the events and
per-ticket tables, which carry long prose and have no scroll
wrapper). Level min-width raised 64px -> 84px: badge 62px + 16px
cell padding = 78px, natural td 82px measured headless at 1280px
viewport — 84px keeps 2px headroom. Headers stay nowrap, wrapper
stays `overflow-x: auto`. T-92 updated in place for the new regime
(th nowrap + td nowrap, no ellipsis, no fixed layout, no scoped
overflow-wrap rule, min-width 84px); `scripts/build-ui.mjs` now
also fails the build if the cell-nowrap rule disappears.

**Check:** headless Chromium 159, real `renderLicenses` output +
real `style.css`, Range-based mid-word detector (a word split
across 2+ baselines counts as split — DOM text alone is not
trusted after last round's false "SHADOW (on one line)"):
at 816px — 0 overflowing cells, 0 split words, badge 62px, Level
td 84px, table 925px scrolling in a 784px wrapper; at 1280px — 0
overflowing, 0 split, table 960px fitting the pane exactly.
Screenshots viewed by the fixer (`/tmp/lic-check2/fixed-816.png`,
`fixed-1280.png`): every value whole on one line at both widths.
Note: at 816px the "Updated" column sits off-screen until the
wrapper is scrolled — inherent to the scroll-wrapper design, not
a defect (same as the polish round's re-capture).

## Promotion demo fixture (2 Dec ~11:00 WIB, deploy v2.17.0)

Stage 1 (Tuan's Rovo-automation decision, 2 Dec 10:45): the
Backtest tab needed a fixture demonstrating a SHADOW → ASSISTED
promotion — a judge must be able to follow the promotion path
without touching live data or T-20 evidence.

**Fixture:** `fixtures/sample-project/promotion.json` (25 tickets,
`SAMPLE-P-A1` … `SAMPLE-P-A25`) + generated runtime copy
`src/adapters/datasource/promotionFixtureData.ts` (deep-equal
pinned by T-129). Three interleaved regimes, one ticket per day
in round-robin order: `alpha bravo` login tickets resolve to 3,
`echo foxtrot` search to 8, `india juliett` export to 21. The
naive median (8) sits between regimes and misses both extremes,
while the kNN estimator finds same-text neighbours: the first 9
tickets miss 7 times while the estimator is still learning, then
the last 15 all hit. Design documented in
`fixtures/sample-project/README.md`.

**Gate numbers (real replay, `runBacktest` + `evaluateLicense`,
default policy — never hand-written):** 24 replayed, 1 skipped
(`SAMPLE-P-A1`, NO_HISTORY); hit rate 17/24 = 0.708, naive hit
rate 7/24 = 0.292, mean Brier 0.146, Wilson low 0.542, BSS 0.295.
Gate checks: n 24 ≥ 20; Wilson low 0.542 ≥ naive 0.292; BSS 0.295
≥ 0 — all pass with margin. `evaluateLicense` from SHADOW returns
ASSISTED, reason `PROMOTION_ASSISTED`. The Backtest tab shows the
gate table + would-be license + a `<details>` per-ticket table,
every label SAMPLE/simulated; the section never touches the
Licenses tab or live KVS data.

**Rejected shapes (same replay, recorded so nobody re-tries them
blindly):** grouped 5×5 clusters (finals 3/5/8/13/21) DID promote
but with a Wilson−naive margin of only 0.002; unbalanced grouped
clusters (3/4/5/6/7) FAILED the Wilson check (0.630 < 0.667)
because the rising median started hitting the 13-point tickets
too. The interleaved shape won because the median cannot follow
alternating regimes while text similarity can.

**Tests:** T-127 (24 replayed, 1 skipped, round-robin order),
T-128 (license ASSISTED / PROMOTION_ASSISTED, gate numbers with
margin), T-129 (runtime copy deep-equal), T-130 (per-ticket
goldens, last 15 all hit), T-131/T-132 (render: SAMPLE/simulated
labels, gate table, would-be license, details rows); T-81
contract updated for the new `promotion` field on BacktestData.
CI 247/247. Deployed to development as **v2.17.0**.

**Assumption:** the promotion demo is a computed hypothetical
(the license is what evaluateLicense WOULD write), not a stored
row — its `updatedAt` is wall-clock from the resolver call and is
deliberately not displayed. No new styling PASS is written for
this round; the parent re-captures after deploy.
