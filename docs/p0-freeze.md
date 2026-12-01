# EARNED P0 — Frozen Interfaces

**Status: P0 FROZEN, awaiting Owner approval.**
**Freeze date:** 30 Nov 2026 (WIB). **Freeze document version:** 2
(1 Dec 2026 — License R-P1-1, approved by the Owner per
`BRIEF_MUSE_EARNED_P2.md` §2, Rev 2 TWO-STORED-ONE-COMPUTED).
**App version:** `0.1.0` (`package.json`); the resolver reports `0.1.0-p0`
(`src/index.ts:22`, hardcoded — see §7 flag F12).

> A frozen interface may not be changed silently. Any change requires the
> reopen procedure in §8 (Owner approval → change → full regression →
> re-freeze with a new freeze-document version).

## 1. Baseline — commit SHAs and version

| Baseline | SHA | What it is |
|---|---|---|
| Local code baseline | `22ad42521a4d47a3f72377a19864a74919a74dc3` | `P0: EARNED Forge app — smoke test S1-S5 PASS, S1 verified log+KVS, S6 MCP cut, S7 pending`. 31 tracked files. This is the CODE baseline: no code file has changed since it. |
| Local docs HEAD | `12d1978` | `docs: S7 PASS (tenant isolation verified), S6 cut recorded, browser steps updated`. Docs-only commit on top of 22ad425; the only file it changes is `docs/p0-smoke-report.md`. |
| GitHub HEAD (`main`) | `e264c8c` (2026-11-30T16:28:53Z) | 20 commits total (oldest `86bd04b` initial commit). Same 31 files as the local baseline. |
| Freeze document | `docs/p0-freeze.md` (this file) | Committed docs-only on top of `12d1978`; see `git log` for its SHA. |

**Why the SHAs differ:** the GitHub API push was blocked (403
"Resource not accessible by integration"), so the code was uploaded through
the GitHub web UI, one commit per directory batch (20 commits). A browser
upload creates different commit SHAs than the local commit `22ad425`, but
the file set is identical (31 files). The local commit `22ad425` remains
the canonical code baseline; `e264c8c` is the GitHub mirror of the same
tree. Local backup: `~/workspace/earned-backups/earned-p0-2026-11-30-backup2.tar.gz`
(162,278 bytes, 201 entries incl. `.git`; verified by listing only, not extracted).

**Evidence for the GitHub baseline (observed by the freeze coordinator):**
20 commits listed via the GitHub read tool, HEAD `e264c8c` at
2026-11-30T16:28:53Z; a single-pass presence check of all 31 files at
`main` returned **31 PRESENT, 0 MISSING** (30 Nov ~23:35 WIB). GitHub
Actions run #18 on `e264c8c` PASSED (`npm ci` + `npm run ci`, 23 s, one
warning: Node.js 20 deprecated, actions forced to node24) — verified by the
parent agent, https://github.com/unuserv01-lab/earned/actions/runs/46462374248.
The freeze coordinator could NOT independently re-verify the Actions log
(no MCP workflow tools exist; a browser fetch of the run page failed) — see
§7 limitation L1. Run #16 on `8259cfa` failed only on `build:ui` with
ENOENT on `static/dashboard/index.html` (that file had not been uploaded
yet at that partial commit; typecheck, lint and the 6 golden tests passed
in the same run). Run #17 on `168fb8c` also passed.

**Evidence for the local baseline (observed by the freeze coordinator):**
- `git log`: HEAD `12d1978`, parent `22ad425`; `git status` clean; 31 files.
- Local CI re-run by the freeze coordinator, 30 Nov ~23:21 WIB:
  `npm ci` (317 packages, 18 s) then `npm run ci` → **exit 0**:
  typecheck (`tsc --noEmit`) ✓, lint (`eslint src tests scripts`) ✓,
  `vitest run` 6/6 golden tests ✓, `build:ui` "dashboard entry OK: 745 bytes" ✓,
  `check:manifest` "6 handlers, 2 actions, 2 agent actions, 1 MCP tools" ✓.
- Forge logs re-verified by the freeze coordinator (30 Nov ~23:21 WIB,
  `forge logs --environment development`):
  - S1: `actionPropose recorded fc_earned-estimator_TD-2_1796051261965
    points=3 confidence=0.75 contract=7d2d93cec89b` (2026-11-30T15:07:42Z).
  - S7: `actionPropose recorded fc_earned-estimator_CLSD-6_1796055046841
    points=1 confidence=0.75 contract=6b6cb5e71ff1` (2026-11-30T16:10:46Z).
  - 2 `actionPropose` lines total in the window from 12:00Z.
- Manifest, `actions.ts`, `smoke.ts`, `index.ts`, `ledger.ts`,
  `policy.default.ts`, `package.json` and the P1 stubs read in full by the
  freeze coordinator; the smoke report `docs/p0-smoke-report.md` read in full.
  An interface-inventory subagent independently inventoried the same code;
  its findings matched these reads and are folded into §2–§4 below.

**Smoke status at freeze (per `docs/p0-smoke-report.md`, re-verified lines
noted above):** S1 PASS, S2 PASS, S3 PASS, S4 PASS, S5 PASS,
S6 FAILED (MCP bonus, CUT — see §7), S7 PASS. P0 done-gate
(S1–S3 + S7 + CI green) is met.

## 2. Frozen interface list

### 2.1 Manifest (`manifest.yml`) — frozen as written

| Module | Key | Frozen details |
|---|---|---|
| `jira:globalPage` | `earned-dashboard` | Title `EARNED`, resource `dashboard`, resolver function `resolver` (lines 7-12). |
| `trigger` | `trigger-issue-updated` | Function `on-issue-updated`, event `avi:jira:updated:issue` (lines 14-18). |
| `scheduledTrigger` | `nightly-sweep` | Function `sweep`, `interval: hour` (lines 20-23). |
| `action` | `propose-estimate` | Name `Propose estimate`, function `action-propose`, `actionVerb: CREATE`. Inputs: `issueKey` (string, required), `storyPoints` (number, required, scale 1, 2, 3, 5, 8, 13, 21), `confidence` (number, required), `rationale` (string, optional, ≤ 2 sentences) (lines 25-51). |
| `action` | `earned-get-license` | Name `Get license status`, function `action-license`, `actionVerb: GET`. Input: `agentLabel` (string, optional, defaults to `earned-estimator`) (lines 52-62). |
| `rovo:agent` | `earned-estimator` | Name `EARNED Estimator`, description "Estimates story points and states calibrated confidence. Never writes estimates directly.", prompt `resource:prompts;estimator.md`, starter `Estimate this issue`, actions `propose-estimate` + `earned-get-license` (lines 64-74). |
| `rovo:mcp` | `earned-mcp` | Name `EARNED MCP`, tools: **only `earned-get-license`** — no propose tool is exposed via MCP (lines 76-80). NOTE: S6/MCP is CUT from P0, but the module stays in the manifest; P1 must decide to keep or remove it (§7 flag F13). |
| `webtrigger` | `smoke-trigger` | Function `smoke`, `urlFormat: v2`, response `type: dynamic` (lines 82-87). **P0-only test harness — REMOVED before submission** (header comment lines 4-5). |
| `function` | 6 handlers | `resolver`→`index.resolver`, `on-issue-updated`→`index.onIssueUpdated`, `sweep`→`index.sweep`, `action-propose`→`index.actionPropose`, `action-license`→`index.actionLicense`, `smoke`→`index.smoke` (lines 89-101). |
| `resources` | — | `dashboard` → `static/dashboard`; `prompts` → `prompts` (lines 103-107). |
| `permissions.scopes` | — | `read:jira-work`, `write:jira-work`, `storage:app`. No egress declared (lines 109-113). NOTE: `write:jira-work` is present although no P0 handler writes estimates except the smoke harness — P1 must confirm it is still required. |
| `app.runtime` | — | `nodejs24.x` (lines 115-117). |
| `app.rovo` | — | **PRESENT** (lines 118-124): `tag: earned`, `description: Autonomy licence for AI agents on Jira — estimate story points, earn trust.`, `keywords: [story-points, estimation, license]`. This is the `app.rovo` metadata subsection under `app:` (not a module). Its presence was flagged UNVERIFIED by the DeepSeek audit; it is now verified present by direct read. No manifest addition is needed. |
| `app.storage.entities` | — | See §2.4. |
| `app.id` | — | `ari:cloud:ecosystem::app/7483259f-da0c-424c-a346-e02e2595d902` (line 168). |

### 2.2 API contract — `actionPropose` (`src/handlers/actions.ts`)

Constants: `AGENT_LABEL = 'earned-estimator'` (line 11); `SCALE` from
`defaultPolicy.category.scale` (line 12) = `[1, 2, 3, 5, 8, 13, 21]`.

**Validation, in this order (frozen):**
1. Missing/non-numeric `issueKey`/`storyPoints`/`confidence` →
   `{status:'REJECTED', reasons:['MISSING_INPUT']}` (lines 54-56).
2. Points not on scale → `REJECTED / NOT_ON_SCALE` (lines 57-59).
   Exact membership, NOT log-distance snapping (blueprint §3.1 `idx()`
   snapping is not implemented here).
3. Confidence outside `[0.01, 0.99]` → `REJECTED / CONFIDENCE_OUT_OF_RANGE`
   (lines 60-62).
4. Ticket must exist: `getIssue(issueKey)` throws →
   `REJECTED / ISSUE_NOT_FOUND` (lines 65-70).
5. No estimate yet: `findEstimateFieldId()` (lines 34-46) searches fields
   matching `listFields('Story Point')` present on the issue; a non-null
   value → `REJECTED / ALREADY_ESTIMATED` (lines 71-74).
6. Repeat forecast: `listForecastsByIssue(issueKey)`; if any row has
   `agentLabel === 'earned-estimator'` and `status !== 'SUPERSEDED'`, the
   new row is saved with `status: 'SUPERSEDED'` and the call returns
   `{status:'RECORDED_UNSCORED', reasons:['SUPERSEDED']}` (lines 77-90).
   NOTE the key-format inconsistency (frozen as-is, flag F6): the superseded
   row key uses hyphens (`fc-${AGENT_LABEL}-${issueKey}-${Date.now()}`),
   the first-forecast key uses underscores
   (`fc_${AGENT_LABEL}_${issueKey}_${Date.now()}`).

**First-forecast write (lines 92-110):** key
`fc_earned-estimator_<issueKey>_<epoch-ms>`; row
`{agentLabel, issueKey, points, confidence, status:'PENDING', created}`
via `saveForecast`. The stored row contains **no `rationale`, no
`contractHash`, no `visibility`, no `mode`** — rationale is only truncated
into the log line (line 103, `rationale.slice(0,120)`).

**Log line (frozen format, line 103):**
`` `actionPropose recorded ${forecastId} points=${points} confidence=${confidence} contract=${hash.slice(0, 12)} rationale=${rationale.slice(0, 120)}` ``
This is the exact string the S1/S7 verifications grep in `forge logs`.

**Return value (lines 104-110, frozen):**
`{status:'RECORDED_SHADOW', forecastId, licenseLevel:'SHADOW',
reasons:['LICENSE_LEVEL'], message:'Forecast recorded and hidden. Evidence: 0/20.'}`
**"Evidence: 0/20" is a hardcoded string** — it is not computed from KVS
(flag F2).

**`actionLicense` (lines 112-125, frozen):** counts rows for `agentLabel`
(default `earned-estimator`) with status `PENDING` or `RESOLVED`
(limit 100) and always returns `licenseLevel:'SHADOW'` plus
`minForAssisted` / `minLiveForAutonomous` from policy. It never reads a
`license` entity (none exists in P0). NOTE: `n` counts `PENDING` rows but
the message calls them "scored forecasts"; PENDING rows are by definition
unscored (flag F3).

**Contract hash (frozen as two divergent definitions — flag F4, P1 must
reconcile to one):**
- `contractHash()` (`actions.ts:23-32`): `sha256(JSON.stringify(
  {categoryId, createdAt: now, issueKey, scale, tolerance}))`. Because
  `createdAt` is the per-call timestamp, every forecast gets a unique hash
  — it is not a stable contract id, and it does not cover `version`,
  `resolution`, `finalValueSource`, `ttlDays`, or `requireEmptyFieldAtLock`
  as blueprint §3.3/§7 requires. Only the first 12 hex chars are logged;
  the full hash is never stored.
- `OutcomeContract` type (`src/core/domain/types.ts:37-44`):
  `{forecastId, categoryId, scale, tolerance, createdAt, hash}` — but no
  code constructs it in P0 (`lockContract` is a stub, §2.5).

### 2.3 Event schema — `onIssueUpdated` + `sweep` (`src/handlers/trigger.ts`)

- `onIssueUpdated` (lines 19-36): reads `event.issue.key` (default
  `'unknown'`) and `event.changelog.items` (default `[]`); finds the status
  item (`field === 'status'` or `fieldId === 'status'`); builds marker
  `{at, issueKey, itemCount, statusFrom, statusTo, eventKeys}`; logs
  `onIssueUpdated ${issueKey}: ${JSON.stringify(marker)}`; saves it as a
  `smoke` row with key `trigger-${issueKey}-${Date.now()}`, `kind:'trigger'`,
  `ref: issueKey`. **No resolution scoring, no license evaluation, no
  Done-category check** — P2 work (header comment lines 1-5).
- `sweep` (lines 38-41): lists the 5 most recent `trigger` markers and logs
  `sweep tick: ${n} recent trigger markers in KVS`. No TTL/void handling.

### 2.4 Database schema — KVS entities (`manifest.yml:125-167` + `src/adapters/storage/ledger.ts`)

**`forecast` entity** (manifest lines 127-151): attributes `agentLabel`
(string), `issueKey` (string), `points` (integer), `confidence` (float),
`status` (string), `created` (float). Indexes: `by-agent` (partition
`agentLabel`, range `created`), `by-issue` (partition `issueKey`, range
`created`). **There is no `by-key` index** — the smoke report's header line
("KVS indexes ACTIVE (forecast by-agent, by-issue, by-key; smoke by-kind,
by-key)") overstates the manifest; key lookup is native to KVS, not a
declared index (flag F7).

**`smoke` entity** (manifest lines 152-167): attributes `kind`, `ref`,
`payload` (all string), `created` (float). Index: `by-kind` (partition
`kind`, range `created`).

**No other entities exist in P0:** no `agent`, `license`, `licenseEvent`,
`gateDecision`, `contract`, `reference`, or `settings` entity (blueprint §6
table is aspirational; P1/P2 must add them).

**Ledger API (`ledger.ts`, frozen signatures):**
- `saveForecast(key, row)` (lines 21-23).
- `listForecastsByAgent(agentLabel, limit=100)` via `by-agent`, ASC
  (lines 25-36).
- `listForecastsByIssue(issueKey, limit=100)` via `by-issue`, ASC
  (lines 38-49).
- `saveSmokeMarker(key, row)` (lines 51-53).
- `listSmokeMarkers(kind, limit=100)` via `by-kind`, **DESC** (lines 55-65).
- `queryForecastsCreatedAfter(agentLabel, createdAfter, limit=100)` via
  `by-agent` + `WhereConditions.greaterThan(createdAfter)` (lines 67-81).
- Row types: `ForecastRow {agentLabel, issueKey, points, confidence,
  status, created}` (lines 7-14); `SmokeRow {kind, ref, payload, created}`
  (lines 16-21). No `getForecast` by key, no update/delete helpers.
- **Per-installation tenancy:** KVS is per-installation by platform design;
  the code stores no tenant/site identifier in any row. Isolation was
  verified behaviourally in S7 (site-2 agent reported `0/20`; forecast
  keys were site-2 issue keys).

### 2.5 Core — implemented functions and frozen P1 stubs

**Implemented (pure TypeScript, no `@forge/*` imports):**
- `src/core/scoring/brier.ts`: `brier(p: number, y: 0 | 1): number` =
  `(p-y)**2`; `bss(bs, ref): number` = `1 - bs/ref`, with
  `ref===0 → bs===0 ? 0 : -Infinity`. Golden values in comments.
- `src/core/scoring/wilson.ts`: `wilsonLower(phat, n, z = 1.64): number`;
  `n<=0 → 0`. Golden: `wilsonLower(0.7, 20, 1.64) ≈ 0.516745`.
- `src/core/domain/types.ts`: `Mode = 'shadow' | 'backtest' |
  'live'` (note: blueprint §6 says `'live' | 'backtest' | 'fixture'` —
  P0 uses `shadow` instead of `fixture`); `Visibility`, `ForecastStatus`,
  `Level`; `Reason = 'DEMOTION_BRIER' | 'PROMOTION_ASSISTED' |
  'PROMOTION_AUTONOMOUS' | 'NO_CHANGE' | 'COOLDOWN_14D' | 'need N more'`
  (template literal, N = the evidence deficit; R-P1-1, freeze v2 — a typo
  literal is a compile error); `Agent {id, label, kind:
  'rovo'|'mcp'|'programmatic'|'human', accountId?}`; `Forecast` (includes
  `contractHash`, `mode`, `visibility` — fields the KVS `ForecastRow` does
  NOT store, flag F5); `OutcomeContract`; `HumanReference`; `License` —
  v2 shape (R-P1-1): the P0/P1 fields plus `lastDemotionAt?: string` (ISO
  8601 UTC of the most recent demotion; absent when never demoted) and
  `reason?: string` (denormalised copy of the latest `LicenseEvent.reason`;
  the event log is the source of truth). `status` is NEVER stored on
  `License`; it is computed by `licenseStatus(license, policy)` (see the
  v2 block below); `LicenseEvent`;
  `GateDecisionValue = 'ALLOW'|'HOLD'|'SHADOW_ONLY'|'REJECT'`;
  `GateDecision`.
- `src/core/estimators/types.ts`: `Estimator {id: string; label: string;
  estimate(snapshot: unknown): Promise<{points: number; confidence: number}>}`
  — no implementations exist.

**P1 stubs — frozen signatures, they throw on call (do NOT call them from
P1 code paths until implemented):**
- `src/core/backtest/snapshot.ts`: `snapshot(issue: unknown, t: string):
  unknown` → throws `'snapshot is a P1 stub (see blueprint §2)'`.
- `src/core/contract/lock.ts`: `lockContract(cfg: unknown, now: Date):
  OutcomeContract` → throws `'lockContract is a P1 stub (see blueprint §2)'`.
- `src/core/licensing/evaluate.ts`: `EvaluateInput {current: License;
  resolved: unknown; policy: unknown; now: Date}`;
  `evaluateLicense(input: EvaluateInput): License` and
  `gate(forecast: unknown, license: License, proven: unknown): GateDecision`
  — both throw P1-stub errors. NOTE signature drift vs blueprint §7:
  blueprint's `evaluateLicense` takes `{current: Level; resolved:
  ResolvedForecast[]; policy: Policy; now: Date}` and returns
  `{level, status, evidence, reason}`; P0's takes a full `License` and
  returns a `License`. P1 must pick one (flag F14).

**Freeze v2 — License R-P1-1 (1 Dec 2026, Owner-approved per
`BRIEF_MUSE_EARNED_P2.md` §2, Rev 2 TWO-STORED-ONE-COMPUTED):**
- `License` (see `types.ts` above): +2 optional fields `lastDemotionAt?:
  string` and `reason?: string`; `status` is never stored.
- `nextLicense` (`evaluate.ts`, module-local, not a frozen signature)
  gains a 5th parameter `reason: Reason`; a level decrease stamps
  `lastDemotionAt = now.toISOString()`, otherwise the previous value is
  preserved; `reason` is set from the parameter, never derived.
- `evaluateLicense` (signature unchanged) now enforces the §3.6 14-day
  rule internally: at the AUTONOMOUS branch it calls
  `passesNoDemotionWindow(current.lastDemotionAt, now,
  policy.evidence.noDemotionDaysForAutonomous)`; a demotion inside the
  window holds at ASSISTED with reason `'COOLDOWN_14D'` (D-OPEN-5,
  deliberate divergence from the blueprint `'NO_CHANGE'` literal — the
  clock-vs-evidence diagnostic is kept). The five return paths pass
  `'DEMOTION_BRIER'` / `'PROMOTION_ASSISTED'` /
  `'PROMOTION_AUTONOMOUS'` / `'NO_CHANGE'` / `'need N more'` (N = the
  deficit). The old "caller MUST check passesNoDemotionWindow" comment is
  deleted; the precondition is now enforced here.
- `licenseStatus(license, policy): 'OK' | 'NOT_ENOUGH_EVIDENCE'`
  (exported from core, pure): D-OPEN-1 (ii) per-level minima — SHADOW /
  ASSISTED: `n < minForAssisted` → NEE; AUTONOMOUS: `nLive <
  minLiveForAutonomous` → NEE. Callers must display `updatedAt` with the
  result (proposal A7).
- `narrowPolicy` validates `noDemotionDaysForAutonomous` as an integer ≥
  1 (T-23); `narrowLicense` rejects null / non-string / non-date
  `lastDemotionAt` and non-string `reason` (D-OPEN-3).
- Two-step license writer (`src/adapters/storage/licenseWriter.ts`):
  `LicenseStore` seam + `writeLicenseChange` (event first, then License)
  with a fault-injection hook; in-memory implementation for tests. The
  real Forge KVS implementation is P2 work (T-20 against real KVS is a
  P2 gate, UNVERIFIED).
- M6 reconciliation (proposal §3.2): in P0 `evaluateLicense` was a stub
  that threw on call, so no demotion could occur in P0; in P1 it is
  implemented, with `lower()` as the sole demotion path
  (`evaluate.ts:287` at this HEAD; `:328` at P1 HEAD `5e8f51d`) — the two
  versions must not be conflated. Hence every pre-change license
  correctly carries `lastDemotionAt: undefined` (never demoted).

**Jira client (`src/adapters/jira/client.ts`, all via `api.asApp().requestJira`):**
`listProjects()`, `getIssue(issueKey)`, `getChangelog(issueKey)`
(`maxResults=100`), `listFields(query)` (`/field/search`, `maxResults=50`),
`listTransitions(issueKey)`, `doTransition(issueKey, transitionId)`,
`createIssue(projectKey, summary)` — hardcodes `issuetype: {name:'Task'}`,
`createTeamProject(key, name)` — hardcodes `projectTypeKey:'software'`
and template `com.pyxis.greenhopper.jira:gh-simplified-kanban`,
`setIssueField(issueKey, fieldId, value)` (PUT). HTTP 204 handled for all
methods (S4 bug fix). `JiraIssue {id, key, fields: Record<string, unknown>}`.

**Policy (`src/config/policy.default.ts`, frozen values — blueprint
Lampiran A):** `category {id:'story_point_estimation', version:1,
scale:[1,2,3,5,8,13,21], tolerance:1, ttlDays:90}`; `evidence
{minForAssisted:20, minLiveForAutonomous:15, wilsonZ:1.64, eceMinN:30,
bssMinForAssisted:0, bssMinForAutonomous:0.05, naiveMarginAutonomous:0.05,
demotionWindow:10, noDemotionDaysForAutonomous:14}`; `gate
{minConfidence:0.6, overclaimMargin:0.15, holdoutRate:0.2}`; `naive
{lookbackClosedIssues:50}`; `reality {enabled:true}`.

**Other frozen surfaces:**
- `src/index.ts` (35 lines): exports `resolver`, `onIssueUpdated`,
  `sweep`, `actionPropose`, `actionLicense`, `smoke`. Resolver defines
  `getStatus` (returns `{app:'earned', version:'0.1.0-p0', forecasts:
  count}`) and `getIssue` (returns key/summary/status). **Nothing in P0
  calls these resolver methods** — the dashboard is static HTML with no
  JS/`@forge/bridge`.
- `prompts/estimator.md` (12 lines, Indonesian): scale 1–21; confidence =
  probability of being within one scale step of the final team value; use
  0.55–0.85 unless strong evidence; call `propose-estimate` exactly once
  per ticket; "Kamu TIDAK menulis estimasi ke tiket"; if the ticket
  already has an estimate, say so; rationale ≤ 2 sentences.
- `static/dashboard/index.html` (18 lines): static page only — heading, a
  banner "P0 skeleton — the full dashboard (Licenses, Backtest, Approvals,
  Reality Check) lands in P3", and "Every agent starts in SHADOW…". No data
  fetching, no licence table.
- `scripts/check-manifest.ts` (48 lines): regex-based structural check —
  (1) every `handler: index.<export>` must be exported by `src/index.ts`;
  (2) every `rovo:agent` action must be declared under `action:`; (3) every
  `rovo:mcp` tool must be declared under `action:`. Exits 1 on failure.
  It does NOT verify `app.rovo`, scopes, KVS entities, or prompt resources.
- `scripts/build-ui.mjs` (7 lines): P0 placeholder — only `statSync`s
  `static/dashboard/index.html` and prints its size. It is NOT a real
  build (no Vite/React despite blueprint §8) — flag F8.
- `scripts/mcp-smoke-client.mjs` (107 lines): independent MCP client for
  S6 — OAuth discovery → dynamic client registration → consent URL → code
  from stdin or `MCP_AUTH_CODE` → token exchange → `listTools` → calls
  `earned-get-license` with `{agentLabel:'earned-estimator'}`. Constants:
  `APP_ID = '7483259f-…'`, `SERVER_URL =
  https://mcp.atlassian.com/forge/${APP_ID}`,
  `REDIRECT_URL = 'http://localhost:3000/callback'`, state file
  `/tmp/earned-mcp-smoke-state.json`. **S6 is CUT**; this script is the
  artefact of the three failed attempts.
- `package.json`: name `earned`, version `0.1.0`, `private: true`,
  license MIT, `engines.node >= 22`, deps `@forge/api ^5.0.0`,
  `@forge/kvs ^1.0.0`, `@forge/resolver ^1.0.0`; devDeps include
  `@modelcontextprotocol/sdk ^1.32.2`, `vitest ^3`, `tsx ^4`,
  `typescript ^5`, `eslint ^9`, `prettier ^3`. Scripts: `ci` =
  `npm run typecheck && npm run lint && npm test && npm run build:ui &&
  npm run check:manifest`; `deploy:dev` = `npm run build:ui && forge
  deploy --environment development`.
- `.github/workflows/ci.yml`: on push/PR to `main`, `ubuntu-latest`,
  Node 24 (`setup-node@v4`, npm cache), `npm ci`, then `npm run ci`.

## 3. Security invariants and SHADOW behaviour (as implemented)

1. **Licence gate SHADOW → ASSISTED → AUTONOMOUS:** the levels exist
   only as the `Level` type (`domain/types.ts:7`) and policy thresholds
   (`policy.default.ts`). **No evaluation code runs in P0** —
   `evaluateLicense` and `gate` are stubs; `actionLicense` hardcodes
   `SHADOW` (`actions.ts:117`). Every agent starts and stays SHADOW in P0
   regardless of evidence. Promotion/demotion rules (n≥20, Wilson vs
   naive, BSS, 10-forecast demotion window, 14-day no-demotion) are policy
   numbers only.
2. **Never write estimates in SHADOW:** enforced structurally —
   `actions.ts` contains no Jira write call; the only write path in the
   whole app is the smoke harness `write` check (`smoke.ts:152-181`),
   which is token-gated and P0-only. The Rovo prompt reinforces it in
   prose (`prompts/estimator.md`). The S1/S7 verifications confirmed the
   issue was NOT edited after Confirm.
3. **Confirm-before-action:** platform behaviour of Rovo actions (review
   card → "Confirm selected"). There is NO code in the repo implementing
   or checking confirmation; the S1/S7 regression tests must preserve this
   as a *procedure*, not a unit test. The agent's chat reply alone proves
   nothing — before confirmation the logs and KVS are empty (0 rows).
4. **Per-installation tenant storage:** KVS entities are per-installation
   by platform; the code stores no tenant/site identifier in any row.
   Isolation was verified behaviourally in S7: the site-2 agent reported
   licence status SHADOW (0/20 forecasts assessed) — it does NOT see site
   1's TD-2 forecast; forecast IDs are keyed to the site-2 issue
   (CLSD-6); the site-2 dashboard shows the generic P0 skeleton, no
   site-1 data. KVS webtrigger corroboration was NOT possible
   (SMOKE_TOKEN unreadable — see §7 L2); the forge log is the
   authoritative record.
5. **Smoke webtrigger + SMOKE_TOKEN (temporary, MUST be removed before
   submission):** `smoke-trigger` (`manifest.yml:82-87`) is guarded only
   by `process.env.SMOKE_TOKEN` set via `forge variables` in the
   development environment (`smoke.ts:61-64`; token never committed).
   Header comments (`smoke.ts:1-7`, `manifest.yml:4-5`) state it is
   REMOVED before submission. Removal must cover the `webtrigger` module,
   the `smoke` function entry, and `src/handlers/smoke.ts`. While
   deployed it can create projects/issues, write estimates and transition
   issues to Done (`smoke.ts:85-99, 152-181, 204-224`), protected only by
   that one token.
6. **Other invariants present in code:** no egress declared; no ticket
   text stored in KVS (only keys/points/confidence/status; rationale is
   logged, not stored — though the log line DOES include up to 120 chars
   of rationale, `actions.ts:103`); `asApp()` identity for all Jira calls
   (`client.ts:38`); scopes are minimal-ish (`read:jira-work`,
   `write:jira-work`, `storage:app`).
7. **What is NOT enforced in code:** agent identity is a hardcoded label
   (`actions.ts:11`) — any caller of `propose-estimate` (Rovo or MCP) is
   recorded as `earned-estimator`; there is no `(callerAccountId,
   agentLabel)` identity as blueprint §3.9/§11.3 requires. MCP exposes
   only the read-only `earned-get-license`, so the MCP propose path does
   not exist in P0.

## 4. Regression tests — S1, S2, S3, S7 (re-runnable)

### 4.1 Local CI (runs now; re-run by the freeze coordinator 30 Nov ~23:21 WIB — exit 0)

From `~/workspace/earned`: `npm ci && npm run ci`.

| CI step | Covers | Does NOT cover |
|---|---|---|
| `typecheck` (`tsc --noEmit`) | Signature drift in stubs, `ForecastRow`/`Forecast` mismatch, manifest-handler wiring types | Any runtime behaviour |
| `lint` (`eslint src tests scripts`) | Style/typing hygiene | Behaviour |
| `test` (`vitest run`) — `tests/golden.test.ts` (6 tests: brier goldens, bss, `wilsonLower(0.7, 20, 1.64) ≈ 0.516745`) | Scoring math only (brier/bss/wilson) | Actions, triggers, KVS, Rovo, Jira |
| `build:ui` (`scripts/build-ui.mjs`) | Only that `static/dashboard/index.html` exists | Any real UI build |
| `check:manifest` (`scripts/check-manifest.ts`) | Handler exports exist; agent actions ⊆ `action:`; MCP tools ⊆ `action:` | Scopes, KVS entities, `app.rovo`, prompt resource |

GitHub Actions runs the same (`npm ci` + `npm run ci`, Node 24) on every
push/PR to `main`. Run #18 on `e264c8c` PASSED (parent-verified, §1).

### 4.2 S1 — Rovo agent + action from chat (NOT covered by CI; live procedure)

1. Deploy + install the dev environment on the demo site (site 1:
   `one-atlas-gyfi.atlassian.net`).
2. Create a test issue with no estimate (e.g. TD-2).
3. In Rovo chat on that issue, invoke agent "EARNED Estimator" →
   "Estimate this issue".
4. Agent proposes points + confidence in chat.
5. Click **"Confirm selected"** on the "Please review" card — the action
   does NOT run before this.
6. Verify independently in `forge logs --environment development` for
   `actionPropose recorded fc_earned-estimator_<ISSUE>_<ts> points=N
   confidence=C contract=<12 hex>`.
7. Verify via smoke webtrigger
   `?check=kvs-query&agent=earned-estimator&token=<SMOKE_TOKEN>` → count 1,
   `sampleKeys` contains the issue. (Needs the token — see §7 L2.)
8. Verify the Jira issue itself was NOT edited (estimate field still empty).
   Trap: the chat reply alone proves nothing (pre-confirmation logs/KVS are
   empty). Historical evidence: TD-2, 3 points, 0.75, log line 15:07:42Z,
   KVS count 1 [TD-2] — S1 log line re-verified by the freeze coordinator.

### 4.3 S2 — Read a ticket changelog via asApp() (live procedure)

Smoke webtrigger `?check=changelog&issueKey=<KEY>&token=<SMOKE_TOKEN>`
after an S3 write; expect items with `field:"Story point estimate"`,
`from:null`, `to:"5"`, `author:"earned"`. Note: a brand-new issue returns
an empty changelog (creation is not a change event). Historical evidence:
TD-1 changelog after the S3 write (smoke report S2). Token prerequisite:
see §7 L2.

### 4.4 S3 — Write an estimate via asApp() (live procedure)

Smoke webtrigger `?check=write&issueKey=<KEY>&points=5&token=<SMOKE_TOKEN>`;
expect `confirmed: 5` and changelog `changeAuthor:"earned"`. The only
production write path this exercises is the smoke harness itself — the real
ASSISTED/AUTONOMOUS write path does not exist yet (P4). Historical
evidence: wrote 5 to `customfield_10016` ("Story point estimate") on TD-1,
read-back 5, changelog author = app "earned" (smoke report S3). Token
prerequisite: see §7 L2.

### 4.5 S7 — Install from another site/account (NOT covered by CI; live procedure)

Contributor path (no distribution link exists — see §7 L5):
1. Add the second account (`achrival007@gmail.com`) as app contributor
   (Viewer) in the developer console.
2. `forge install --site <site-2>.atlassian.net --environment development`
   while logged in as that account. WARNING: the Forge CLI holds ONE
   global login (`~/.local/share`, not per-XDG) — logging in as account 2
   replaces account 1's login (smoke report S7 note, 23:12).
3. In a browser signed in as account 2 on site 2, open the EARNED
   dashboard (P0 skeleton loads), create a test issue, run the S1 Rovo
   flow, click Confirm.
4. Verify in `forge logs` for the site-2 `actionPropose recorded …` line.
5. Tenant-isolation check: the site-2 agent's licence status must report
   `0/20` (must NOT see site-1's forecast) and the site-2 dashboard must
   show no site-1 data. Historical evidence: site 2
   `one-atlas-fytu.atlassian.net`, issue CLSD-6, 1 point, 0.75, log line
   16:10:46Z — S7 log line re-verified by the freeze coordinator.
   Caveat: KVS corroboration via the smoke webtrigger may be impossible if
   the CLI login no longer holds the SMOKE_TOKEN owner session — the forge
   log is then the authoritative record.

### 4.6 S4 / S5 / S6 (for completeness; S4/S5 are live-only, S6 is cut)

- S4 (trigger): move an issue to Done, check `forge logs` for
  `onIssueUpdated … statusFrom/statusTo` and `?check=trigger-markers`.
  Historical: TD-1 To Do → Done (transition id 31), trigger fired 3×.
- S5 (KVS 1,000 rows): `?check=kvs-write&rows=100` ×10, then `kvs-query`
  (expect ~47 ms) and `kvs-count` (expect 1,000). Historical: 1,000 rows,
  indexed query 47 ms, full count 549 ms.
- S6 (MCP): **CUT.** The script `scripts/mcp-smoke-client.mjs` exists but
  all 3 exchange attempts failed (`authorization_code is invalid`). Any
  revisit needs a fresh browser consent round and must use the SDK `auth()`
  flow or MCP Inspector — do not ask Tuan for a 4th consent round without
  explicit approval.

## 5. Evidence index

| Claim | Evidence (observed by) |
|---|---|
| Code baseline 22ad425, 31 files, tree clean | `git log` / `git status` / `git ls-files` (freeze coordinator) |
| Docs HEAD 12d1978 (smoke-report only) | `git log`, `git diff 22ad425 --stat` (freeze coordinator) |
| Local CI green, exit 0 | `npm ci` + `npm run ci` run by the freeze coordinator 30 Nov ~23:21 WIB (full output in §1) |
| GitHub HEAD e264c8c, 20 commits, 31/31 files present | GitHub read tools, single-pass presence check (freeze coordinator); parent agent also verified the tree |
| GitHub Actions run #18 green on e264c8c | Parent agent verification; run URL §1. NOT independently re-verified by the freeze coordinator (§7 L1) |
| S1 log line (TD-2, 3 pts, 0.75) | `forge logs` re-run by the freeze coordinator (15:07:42Z) |
| S7 log line (CLSD-6, 1 pt, 0.75) | `forge logs` re-run by the freeze coordinator (16:10:46Z) |
| S2–S5 live results | As recorded in `docs/p0-smoke-report.md` (P0 session); NOT re-run in this freeze session — S2/S3/S5 need SMOKE_TOKEN (§7 L2) |
| app.rovo present | Direct read of `manifest.yml:115-124` (freeze coordinator + inventory subagent) |
| Interface inventory (§2) | Direct code reads (freeze coordinator) + independent inventory subagent (matched) |
| S6 failure (3 attempts) | `docs/p0-smoke-report.md` §S6 (P0 session record) |

## 6. What this freeze does NOT cover

- No implementation change was made in this freeze (documentation only).
- P1 has NOT started. The P1 stubs (`lockContract`, `evaluateLicense`,
  `gate`, `snapshot`) still throw.
- The deployed Forge app (development environment, version 2.2.0 per the
  smoke report) was NOT redeployed or re-verified in this session; the
  freeze is the code+interface baseline, not a deployment attestation.
- The smoke webtrigger is still deployed in the development environment
  (it is removed before submission, §3.5).

## 7. Known limitations

**L1 — GitHub Actions log not independently re-verified.** Run #18 on
`e264c8c` is recorded green on the parent agent's verification (URL in
§1). The freeze coordinator could not re-verify it: no MCP workflow tools
exist, and a browser fetch of the run page failed ("requested URL was not
found"). The local CI run (same commands, exit 0, observed by the freeze
coordinator) is the independent CI evidence.

**L2 — SMOKE_TOKEN unreadable; aceharival CLI login lost.** The Forge CLI
holds ONE global login (`~/.local/share`, NOT per-XDG): logging in as
`achrival007` at 22:24 replaced aceharival's login, and the aceharival
token was never recorded. `forge variables list` now fails with a
permission error (CLI is `achrival007`/Viewer). Consequence: the smoke
webtrigger checks (`kvs-query`, `kvs-count`, `changelog`, `write`) cannot
currently be run — S2/S3/S5 live regressions need a fresh aceharival API
token (Owner must create one; do NOT ask for it as part of this freeze —
recorded here for the Owner). The forge log remains the authoritative
record for S1/S7.

**L3 — Forge CLI analytics-setting fragility.** After a VM replacement
(`/tmp` is ephemeral), `forge` prompts for analytics consent and errors
in non-TTY. Fix: `forge settings set usage-analytics false
--non-interactive` per XDG home (re-applied by the freeze coordinator in
this session after it broke `forge logs` reads). Must be re-applied after
any VM replacement.

**L4 — S6 (MCP bonus) CUT.** `rovo:mcp` failed 3 token exchanges
(`authorization_code is invalid`, incl. a machine-fed retry). The module
stays in the manifest (§2.1) — P1 must decide to keep or remove it. A
revisit needs ONE MCP Inspector attempt before the day-5 cut-line; if it
fails identically → Atlassian support.

**L5 — No distribution link exists.** Production is not deployed and
Distribution status is "Not sharing". S7 used the contributor path
instead. Any future cross-account install without contributor access needs
a production deploy + Sharing — a separate Owner decision.

**L6 — S2–S5 live evidence is the P0 record, not a freeze-session re-run.**
Only the S1/S7 forge-log lines and the local CI were re-verified in this
session. S2 (changelog), S3 (field write), S4 (trigger), S5 (KVS 1,000
rows) stand on the smoke-report record plus the unchanged code (local CI
green). Re-running them live needs SMOKE_TOKEN (L2) and, for S1/S7, a
browser+Rovo round-trip.

**Flags found by code reading (frozen as-is; P1 must address or
explicitly accept each):**
- F1. Contract-hash divergence: three definitions (ad-hoc per-call hash
  in `actions.ts`, `OutcomeContract` type, blueprint §3.3/§7). P1 must
  reconcile to one stable hash.
- F2. `actionPropose` returns hardcoded "Evidence: 0/20" (`actions.ts:109`).
- F3. `actionLicense` counts PENDING rows as "scored" (`actions.ts:114-115`).
- F4. KVS `ForecastRow` drops fields the domain `Forecast` type promises
  (`rationale`, `contractHash`, `visibility`, `mode`).
- F5. Hardcoded agent identity (`actions.ts:11`): every forecast is
  `earned-estimator` regardless of caller; blueprint identity
  `(callerAccountId, agentLabel)` not implemented. Two agents calling
  `propose-estimate` would collide and supersede each other.
- F6. Repeat-forecast key uses hyphens, first-forecast key uses
  underscores (`actions.ts:84` vs `:95`).
- F7. "by-key" indexes claimed in the smoke-report header but not declared
  in the manifest (only `by-agent`, `by-issue`, `by-kind`).
- F8. `scripts/build-ui.mjs` is not a build (only stats the HTML file);
  the dashboard has no JS and never calls the resolver methods.
- F9. Smoke-handler errors return HTTP 200 (`smoke.ts:286-288`) — a caller
  checking only the status code will think a failed check succeeded.
- F10. Hardcoded issue/project creation (`client.ts:76,86-87`).
- F11. `evaluateLicense` signature drift vs blueprint §7 (takes a full
  `License`, returns a `License`).
- F12. Version string hardcoded (`src/index.ts:22`, `0.1.0-p0`) instead of
  derived from `package.json` (`0.1.0`).
- F13. `rovo:mcp` module remains in the manifest although S6/MCP is cut.
- F14. `Mode`/`Visibility` not enforced: `domain/types.ts:4` defines
  `Mode = 'shadow' | 'backtest' | 'live'` (blueprint says `'live' |
  'backtest' | 'fixture'`), but no code sets or reads `mode`/`visibility`
  on any stored row.
- F15. README is stale ("P0 — in progress" while S1–S3+S7 PASS) and lists
  a `fixtures/` directory that does not exist; blueprint §9.1 lists
  `vitest.config.ts` and `.prettierrc`, neither present.

## 8. Procedure to reopen a frozen interface

1. **Owner approval.** State exactly which interface(s) in §2 will change
   and why (bug, blueprint correction, P1 need). No change without the
   Owner's explicit go-ahead for that interface.
2. **Record the change.** Open a short change note (what, why, which
   frozen items are affected, what the new shape is) and append it to this
   document's changelog (§9) before changing code.
3. **Change the code** (implementation change only inside the approved
   scope). Do not change unrelated frozen interfaces in the same change.
4. **Update this document** (§2–§4) to the new frozen shape and bump the
   freeze-document version (+1) with the date and the approving Owner
   decision.
5. **Re-run the full regression:** local `npm ci && npm run ci` (must be
   exit 0) AND every live gate the change touches (S1/S2/S3/S7 procedures
   in §4). A change to `actionPropose` re-runs S1 + S7; a change to the
   KVS schema re-runs S5 + S1/S7; a change to the manifest re-runs
   `check:manifest` + the affected live gates.
6. **Commit** the code + this document together (one commit, message
   `freeze: <scope> — v<N>`), push, and confirm GitHub Actions green on
   the new HEAD.
7. **Re-freeze:** the new HEAD becomes the baseline; record its SHA here
   and in §1. Status returns to "P0 FROZEN, awaiting Owner approval"
   until the Owner re-approves.

Emergency rule: if a frozen interface is found to be wrong (not merely
incomplete), stop P1 work that depends on it, record the finding here,
and get Owner approval before any fix — do not silently patch a frozen
interface in a P1 commit.

## 9. Changelog

- v1 — 30 Nov 2026: initial freeze (code `22ad425`, docs `12d1978`,
  GitHub `e264c8c`). S1–S3 + S7 PASS, S6 CUT, CI green (local + GitHub
  Actions run #18 per parent verification).

- v2 change note (R-P1-1) — APPROVED 1 Dec 2026 by the Owner (Tuan, via
  `BRIEF_MUSE_EARNED_P2.md` §2; Rev 2, TWO-STORED-ONE-COMPUTED). The code
  change follows in this series; §2.5 is updated and the freeze-document
  version bumps v1→v2 in the closing `freeze: License R-P1-1 — v2` commit.
  - New surfaces: `License` type +2 optional fields (`lastDemotionAt?:
    string`, `reason?: string`); `nextLicense` arity +1 (5th parameter
    `reason: Reason` union — a typo literal is a compile error); new
    exported pure helper `licenseStatus(license, policy)` — `status` is
    NEVER stored, computed only.
  - Ratified decisions: D-OPEN-1 = (ii) per-level minima (SHADOW/ASSISTED:
    `n < minForAssisted` → NEE; AUTONOMOUS: `nLive <
    minLiveForAutonomous` → NEE); D-OPEN-2 = 24-hour periods (existing
    `passesNoDemotionWindow` semantics, inclusive `>=`); D-OPEN-3 = throw
    on null `lastDemotionAt`; D-OPEN-5 = `'COOLDOWN_14D'` — DELIBERATE
    divergence from the blueprint `'NO_CHANGE'` literal; the
    clock-vs-evidence diagnostic is kept (a cooldown hold is
    distinguishable from an evidence hold).
  - Behaviour change: an ASSISTED agent whose evidence passes the
    AUTONOMOUS conditions but whose `lastDemotionAt` is within 14 days now
    HOLDS at ASSISTED (reason `'COOLDOWN_14D'`) instead of being promoted
    to AUTONOMOUS by `evaluateLicense`; the 14-day rule is now enforced
    INSIDE `evaluateLicense` (it was caller-enforced via
    `passesNoDemotionWindow`, D-P1-3).
  - Also: `narrowPolicy` now validates `noDemotionDaysForAutonomous` as
    an integer ≥ 1 (T-23); a two-step license writer (event first, then
    License) with a fault-injection seam is added in
    `src/adapters/storage/licenseWriter.ts` for the T-19/T-19b invariant
    (the real Forge KVS implementation is P2 work, not this change).
  - Live gates touched: NONE by this change (no handler, no manifest, no
    KVS change — proposal §5.4).

- v2 — 1 Dec 2026: License R-P1-1 (see change note above); §2.5 updated to
  the new License shape; freeze-document version v1→v2. Local `npm ci` +
  `npm run ci` exit 0, 138 tests. Live gates touched: NONE. Not pushed
  (push route undecided).

---
*P0 FROZEN, awaiting Owner approval.*
