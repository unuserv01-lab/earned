# EARNED P2 — Implementation Plan: The Live Loop

**Status:** Plan only (docs). No code, no tests, no manifest change in this commit.
**Date:** 1 Dec 2026. **Author:** P2 PLAN swarm.
**Baseline:** local HEAD `f49efa7` (`freeze: License R-P1-1 — v2`); `npm run ci` exit 0,
138 tests pass (8 files), verified this session (`npx vitest run`: 138 passed).
**Sources read:** `BRIEF_MUSE_EARNED_P2.md` §3 + §7; `EARNED_BLUEPRINT.md`
§2, §3.5–§3.6, §5.1–§5.2, §6, §7; `docs/p0-freeze.md` (v2) §2.2–§2.4, §4, §7–§8;
`src/handlers/actions.ts`, `src/handlers/trigger.ts`,
`src/adapters/storage/ledger.ts`, `src/adapters/storage/licenseWriter.ts`,
`src/core/licensing/evaluate.ts`, `src/core/contract/lock.ts`,
`src/core/contract/hash.ts`, `src/core/domain/types.ts`,
`src/core/estimators/naiveMedian.ts`, `manifest.yml` (storage entities).

**Scope authority:** brief §3 (P2 = wiring Forge). Anything in §6 of this plan
(P3/P4/P5) is explicitly out.

---

## 1. Goal

Wire the loop that already exists as pure core into the live Forge app, so that on
real Jira a forecast travels **SHADOW → resolution → scoring → licensing** with
nothing hardcoded: an agent proposes an estimate through `propose-estimate`,
the forecast is locked to the canonical outcome contract and stored hidden; when
the ticket first transitions to a Done-category status, the trigger fetches the
final team value, resolves the forecast (hit/Brier), builds the naive baseline
from the 50 closed issues before the forecast cutoff, runs `evaluateLicense`,
and persists the resulting `LicenseEvent` + `License` through the R-P1-1
two-step writer. The dashboard is not part of this (P3); the only P2-visible
proof is the agent's own words (`actionLicense` / `propose-estimate` replies),
the Forge log lines, and the KVS rows.

**Done-criteria (all must hold on the dev site, not just in CI):**

1. One real ticket: forecast via Rovo chat → ticket moved to Done → forecast
   row becomes `RESOLVED` with `hit`, `brier`, `naivePoints`, `resolvedAt` in KVS.
2. The agent's `License` row exists in KVS with real evidence numbers
   (`n`, `nLive`, `hitRate`, `wilsonLow`, `naiveHit`, `bss`) and a `reason`
   that has a backing `LicenseEvent` row (A2).
3. `actionLicense` returns the stored level and evidence (no hardcoded
   `SHADOW`, no `0/20`, no PENDING-counted-as-scored).
4. `npm run ci` exit 0, all leakage tests green, S2/S3/S5 live regressions
   repeated green after wiring (or explicitly UNVERIFIED with the blocker named, §2g).
5. T-20 against real Forge KVS green (the writer gate, §3).

---

## 2. Work items

Conventions used below. **§8 reopen** means the freeze-doc procedure
(`docs/p0-freeze.md` §8): Owner approval (step 1) + change note appended to
freeze §9 (step 2) + freeze-doc update and version bump (step 4) + full
regression (step 5). Brief §3 is the Owner's approval of the P2 scope as a
whole, so step 1 is satisfied for every item below; steps 2/4/5 still apply.
Recommendation: **one combined v3 change note** covering items (a)–(e) rather
than five separate version bumps — the items land together as one phase.
Coordinator/Owner to confirm; if they prefer per-item notes, split it.
**New tests** are numbered T-30+; UNVERIFIED whether T-24–T-29 are already
assigned elsewhere — coordinator to confirm the numbering before P2 starts.

### (a) `proposeEstimate` uses canonical `lockContract` — F1 finished (MEDIUM)

**What changes.** Delete the ad-hoc `contractHash()` in `src/handlers/actions.ts`
(it hashes `{categoryId, createdAt: now, issueKey, scale, tolerance}`, so every
forecast gets a unique hash — not a contract id). Call the P1 `lockContract`
(`src/core/contract/lock.ts`, decision D-P1-1) with the category config from
`defaultPolicy` and store the returned `contract.hash` on the forecast row.
Persist the full hashed body in the new `contract` entity (§2b) so an audit can
reconstruct what was locked — the frozen `OutcomeContract` type stores the hash,
not the body (see `lock.ts` header comment). Keep the log line byte-identical
in format — `actionPropose recorded <id> points=<n> confidence=<c>
contract=<first 12 hex> rationale=<first 120 chars>` — because S1/S7 verify by
grepping it (freeze §2.2, §4.2). The return message stops being hardcoded
(see §2d for the real-evidence text).

**Hash reconciliation (freeze §7 F1 — the three definitions, resolved to one):**

| # | Definition | Verdict |
|---|-----------|---------|
| 1 | Ad-hoc `contractHash()` in `actions.ts`: `sha256(JSON.stringify({categoryId, createdAt, issueKey, scale, tolerance}))` | **DELETED.** Per-call timestamp + `issueKey` make it unique per forecast; it covers neither `version`, `resolution`, `finalValueSource`, `ttlDays`, nor `requireEmptyFieldAtLock`. |
| 2 | `OutcomeContract` type (`src/core/domain/types.ts`): `{forecastId, categoryId, scale, tolerance, createdAt, hash}` | **KEPT as the stored shape.** It carries the hash, not the body; the body lives in the `contract` entity. No type change. |
| 3 | Blueprint §3.3/§7 canonical body | **THE ONE.** `lockContract` (P1, D-P1-1): `sha256(canonicalJson(body))` where `body = {categoryId, version, scale, tolerance, resolution, finalValueSource, ttlDays, requireEmptyFieldAtLock}`. `createdAt`/`lockedAt` and `forecastId` are NOT hashed, so two forecasts under the same category config share one contract hash — a stable contract id. |

**Files:** `src/handlers/actions.ts` (delete local hash, call `lockContract`,
store `contractHash`); `src/adapters/storage/ledger.ts` (contract-entity
helpers, §2b).

**Frozen interfaces touched / §8 reopen:** YES — §2.2 return value (the
hardcoded `"Evidence: 0/20"` message dies here) and the `contractHash`
definition itself are frozen. Covered by the combined v3 change note. The
validation order (§2.2 steps 1–6), the `RECORDED_SHADOW` / `RECORDED_UNSCORED`
statuses, the `SUPERSEDED` rule, and the log-line format do NOT change.

**Acceptance tests:**
- T-30: `lockContract` twice with identical config but different `now` →
  identical `hash`, different `createdAt`.
- T-31: `lockContract` with a changed `tolerance` (or `ttlDays`) → different hash.
- T-32 (integration, in-memory KVS shim or ledger mock): `actionPropose` on a
  fresh ticket stores `contractHash === lockContract(cfg, …).hash` for that
  config, and the log line still matches the S1 grep pattern.
- T-33: a repeat forecast on the same ticket still yields `RECORDED_UNSCORED`
  / `SUPERSEDED` (no regression in the D5 rule).

### (b) Ledger / KVS: full domain fields, consistent keys, mode/visibility (MEDIUM)

**What changes.** The P0 `ForecastRow` drops everything the domain `Forecast`
type promises (freeze §7 F4). Extend it to the full row, add the missing
entities, and fix the key format (F6).

New `ForecastRow` (additive fields only; existing six stay):

```ts
interface ForecastRow {
  agentLabel: string; issueKey: string; points: number; confidence: number;
  status: string; created: number;
  rationale?: string;        // stored, truncated to 500 chars on save (blueprint §6)
  contractHash?: string;     // canonical lockContract hash (§2a)
  visibility?: 'HIDDEN' | 'VISIBLE';
  mode?: 'live' | 'backtest' | 'shadow';
  resolvedAt?: number;       // epoch ms, set at resolution
  outcome?: { finalPoints: number; hit: boolean; brier: number };
  naivePoints?: number;      // naive predictor value at this forecast's cutoff (§2c)
  voidReason?: string;       // e.g. 'NO_FINAL_VALUE' | 'TTL_EXPIRED' | 'NO_BASELINE'
}
```

New entities in `manifest.yml` `app.storage.entities` (blueprint §6 table;
none exist in P0 — freeze §2.4):

| Entity | Key | Attributes | Indexes |
|--------|-----|-------------|---------|
| `license` | `agentId#categoryId` (same format as `licenseKey()` in `licenseWriter.ts`) | `agentId, categoryId, level, n, nLive, hitRate?, wilsonLow?, brier?, bss?, naiveHit?, updatedAt, lastDemotionAt?, reason?` | — (key lookup) |
| `license-event` | `le_<agentId>_<epoch-ms>_<short-random>` | `agentId, categoryId, from, to, reason, evidence` (JSON string — KVS has no nested-object attribute type), `createdAt` | `by-agent` (partition `agentId`, range `createdAt`) |
| `gate-decision` | `gd_<decision-id>` (the content-addressed id `gate()` already returns) | `forecastId, decision, reasons` (JSON string), `claimConfidence, provenHitRate?, createdAt` | `by-forecast` (partition `forecastId`, range `createdAt`) |
| `contract` | `contractHash` (hex) | full locked body: `categoryId, version, scale` (JSON string), `tolerance, resolution, finalValueSource, ttlDays, requireEmptyFieldAtLock, lockedAt` | — (key lookup) |

**Decisions to pin in P2 (record in `docs/p1-build-log.md` style, D-P2-…):**
- **D-P2-1 (mode values):** live forecasts written by `actionPropose` store
  `mode: 'live'`, `visibility: 'HIDDEN'`. Backtest rows store `mode:
  'backtest'`. The `'shadow'` mode value stays accepted by `evaluateLicense`
  as live-origin (D-P1-4) for backward compatibility, but P2 writes no new
  `'shadow'` rows. This also resolves freeze flag F14 (blueprint says Mode is
  `'live' | 'backtest' | 'fixture'`; code has `'shadow'` instead of
  `'fixture'`): fixture/sample rows are `mode: 'backtest'` rows whose SAMPLE
  labelling lives in the fixture/README/UI banner, not in a fourth mode value.
- **D-P2-2 (key format, F6):** unify on **underscores** —
  `fc_<agentLabel>_<issueKey>_<epoch-ms>` — the format the S1/S7 log grep
  expects (freeze §4.2). The hyphen form (`fc-…`) was only ever used for
  SUPERSEDED repeat rows, which are unscored; leave already-stored hyphen rows
  alone (queries are by index, never by key prefix, so no migration is needed).
- **D-P2-3 (sparse attributes, A1):** every optional row attribute is omitted
  when `undefined` (same `stripUndefined` pattern as `licenseWriter.ts`).
  Never write `null` placeholders — KVS sparse-attribute behaviour is what
  T-20 proves (see §3).
- **D-P2-4 (listing limits):** the P0 `listForecastsByAgent`/`listForecastsByIssue`
  cap at 100 rows. Evidence sets can exceed 100 once backtest seeds exist, and
  a silent truncation would corrupt Wilson/Brier denominators. P2 adds paged
  listing (iterate the KVS cursor until exhausted) for the agent-evidence read
  path. The exact `@forge/kvs` pagination call is UNVERIFIED from the package
  types read in P0 — the implementer reads the installed `@forge/kvs` types
  first and records the call used.

**Files:** `manifest.yml` (entities + indexes); `src/adapters/storage/ledger.ts`
(row type + entity helpers + paged listing); `src/adapters/storage/licenseWriter.ts`
(only if the KVS store lands there — see §3).

**Frozen interfaces touched / §8 reopen:** YES — `ForecastRow` shape and the
manifest entity list are frozen (§2.4). Covered by the combined v3 change note.
Regression per §8 step 5: S5 (KVS 1,000-row check) re-run after the entity
change, plus S1/S7 (the row shape feeds `actionPropose`).

**Acceptance tests:**
- T-34: round-trip a full `ForecastRow` (all optional fields set) through the
  ledger and read back byte-equal values.
- T-35: round-trip a minimal row (optionals absent) — absent stays absent, not
  `null` (A1 pattern, mirrors T-20).
- T-36: key-format test — first forecast and repeat (SUPERSEDED) forecast keys
  both match `fc_<label>_<issue>_<epoch>`.
- T-37: paged listing returns >100 rows (seed 120 in-memory rows; KVS paging
  itself is covered live by the S5 re-run).

### (c) Trigger `issue-updated`: Done detection → resolution → licensing (LARGE)

This is the core of P2. `onIssueUpdated` today only writes a marker
(freeze §2.3). The marker behaviour stays; resolution is added after it.

**Step-by-step (in order, each step logs and returns early on no-op):**

1. **Preserve the marker.** Build and save the `trigger-<issue>-<epoch>` smoke
   marker and log `onIssueUpdated <issue>: {...}` exactly as today — S4
   verification greps this (freeze §4.6).
2. **Status item present?** If the changelog has no status item, stop (marker
   only). This keeps the P0 behaviour for non-status edits.
3. **Done-category check.** Fetch the issue with `getIssue(issueKey)` and read
   the status category — proceed only when it is Done. The changelog's
   `toString` is a status *name* (e.g. "Done"), not a category: a project can
   have a Done-category status named anything, and a To-Do status named "Done"
   is possible in theory. UNVERIFIED: the exact `fields.status.statusCategory.key`
   path on the dev site — the implementer confirms it against a live issue
   (S2's changelog read already proves `asApp()` can read the issue; the
   category path is the one new assumption).
4. **Pending forecasts?** `listForecastsByIssue(issueKey)` → rows with
   `status === 'PENDING'`. None → stop. (Also the first-transition rule,
   blueprint §3.3: a forecast already `RESOLVED` is never re-scored, so a
   reopen → Done-again cycle is a no-op. Idempotency matters because S4
   observed the trigger firing 3× for one transition — step 4 makes re-runs
   harmless.)
5. **Final value.** Read the estimate field with the estimate-field helper.
   The helper `findEstimateFieldId` is currently module-local inside
   `actions.ts` — extract it unchanged into a shared module (e.g.
   `src/adapters/jira/fields.ts`) so trigger and action share one
   implementation; behaviour and return shape do not change. If the field is
   empty/null at Done → every PENDING forecast on the ticket becomes `VOID`
   (`voidReason: 'NO_FINAL_VALUE'`, blueprint §3.3 "Done without an estimate
   → void") and the trigger stops (no licensing run — a void is not evidence).
6. **Visibility branch (K3).** For each PENDING forecast:
   - `VISIBLE` → record the outcome (`finalPoints`, `hit`, `brier`,
     `resolvedAt`), set `status: 'RESOLVED'`, but compute NO `naivePoints`
     and never feed it to licensing. `computeEvidence` counts only HIDDEN
     rows, so a VISIBLE row without `naivePoints` cannot trip its throw.
   - `HIDDEN` → compute `hit` (`isHit`, P1), `brier` (`brier(p, hit?1:0)`),
     and `naivePoints` (step 7); set `status: 'RESOLVED'` with outcome +
     `naivePoints` + `resolvedAt`.
7. **Naive baseline (blueprint §3.5, policy `naive.lookbackClosedIssues: 50`).**
   For the forecast's cutoff (`createdAt`): fetch the final values of the up
   to 50 most recent closed issues in the **same project + same issue type**,
   closed **before** the cutoff, via a **new JQL search adapter** in
   `src/adapters/jira/client.ts` (no search function exists today — `client.ts`
   has `listProjects`/`getIssue`/`getChangelog`/`listFields`/`listTransitions`/
   `doTransition`/`createIssue`/`createTeamProject`/`setIssueField` only).
   `naivePoints = naivePredict(finals, scale)` (`src/core/estimators/naiveMedian.ts`).
   - 1–49 issues available → use all of them ("up to 50", not "exactly 50").
   - **0 issues → do NOT resolve.** Leave the forecast `PENDING`, log
     `NO_BASELINE`, set `voidReason` unset, and let the sweep retry it (§2e).
     Rationale: `naivePredict` throws on empty history, and `computeEvidence`
     throws when any counted forecast lacks `naivePoints` (D-P1-7) — resolving
     without a baseline would poison every later licensing run for that agent.
     Voiding instead would destroy evidence permanently; deferring costs one
     sweep cycle.
   - UNVERIFIED: the JQL search endpoint path/shape (`/rest/api/3/search/jql`
     is the current public endpoint; the older `/rest/api/3/search` is
     deprecated) and the closed-issue final-value field on the dev site.
     The implementer verifies against the live site before relying on it.
8. **Load the evidence set.** Paged `listForecastsByAgent(agentLabel)` →
   `RESOLVED` rows → map to `ResolvedForecast` (P1 type in `evaluate.ts`).
   Every counted (HIDDEN) row must carry `naivePoints` by construction
   (step 7); VISIBLE rows pass through without it.
9. **Current license.** `getLicense(agentId, categoryId)` from the KVS store
   (§3); if none exists, synthesise a fresh SHADOW license (`n: 0, nLive: 0`,
   `updatedAt: now`). Agent identity: `agentId` is the `agentLabel`
   (`earned-estimator`) for P2 — freeze flag F5 (hardcoded identity, no
   `(callerAccountId, agentLabel)`) is a **known limitation carried into P2**,
   not fixed here; multi-agent identity belongs with the MCP/identity work,
   not the live loop.
10. **Evaluate.** `evaluateLicense({current, resolved, policy: defaultPolicy, now})`.
    This is where the 14-day cooldown, demotion window, and promotion gates
    run (P1). `computeEvidence` throwing on a missing `naivePoints` is a
    fail-closed signal: if it throws here, the trigger logs the error, leaves
    the forecast row as resolved-but-unlicensed, and does NOT write a License
    row — the bug is in step 7/8, never papered over by catching and
    continuing.
11. **Persist — event first, then License (§3).** Build the `LicenseEvent`
    (`from` = old level, `to` = new level, `reason` = the new License's
    `reason`, `evidence` = the new License's evidence numbers) and call
    `writeLicenseChange(kvsStore, event, newLicense)`.
    - **D-P2-5 (event on every evaluation, not only on level change):** write
      a `LicenseEvent` for every evaluation, including `from === to`. The
      blueprint (§3.6) says every *level change* writes an event, but A2
      (brief §2 condition 6) requires `reason` to always have a source of
      truth — a `NO_CHANGE` / `need N more` / `COOLDOWN_14D` License row with
      no backing event would violate that. Event volume is one row per
      resolution: acceptable, and it is the audit log. If the Owner prefers
      change-only events, that is a one-line change to step 11 — but then
      `License.reason` for no-change rows must be documented as event-less.
12. **Log.** One line per resolution with issue, forecast id, hit/brier,
    naivePoints, old→new level, reason — the line the live done-criteria (§1)
    is verified against in `forge logs`.

**Files:** `src/handlers/trigger.ts` (resolution flow); `src/adapters/jira/client.ts`
(JQL search); `src/adapters/jira/fields.ts` (new — extracted estimate-field
helper); `src/adapters/storage/ledger.ts` (forecast update helper — P0 has
`saveForecast` but no update-by-key/get-by-key; add `getForecast`/`updateForecast`
or reuse `saveForecast` with the same key); `src/adapters/storage/licenseWriter.ts`
(KVS store, §3).

**Frozen interfaces touched / §8 reopen:** YES — §2.3 freezes `onIssueUpdated`
as marker-only; the manifest `trigger` module itself (key, event, function)
does NOT change. Covered by the combined v3 change note. The marker log line
and the smoke-row write are preserved verbatim for S4.

**Acceptance tests (new, T-40+ range; numbering per the note above):**
- T-40: non-Done status change → marker only, no forecast touched.
- T-41: Done transition with no PENDING forecast → marker only.
- T-42: Done with empty estimate field → forecast `VOID` (`NO_FINAL_VALUE`),
  no `evaluateLicense` call.
- T-43: Done with final value, HIDDEN forecast → `RESOLVED` with correct
  `hit`/`brier`/`naivePoints` (hand-computed goldens: e.g. agent 5, final 8,
  tolerance 1 → hit, Brier `(p-1)²`).
- T-44: VISIBLE forecast at Done → outcome recorded, excluded from the
  evidence set passed to `evaluateLicense` (K3).
- T-45: zero closed issues before cutoff → forecast stays `PENDING`,
  `NO_BASELINE` logged, no throw escapes the trigger.
- T-46: second Done transition after a reopen → no re-score, no second event.
- T-47: triple-fire (same event delivered 3×) → exactly one resolution, one
  event (idempotency via the PENDING check).
- T-48: `computeEvidence` throw path — a counted row without `naivePoints`
  reaching evaluation throws and no License row is written (fail-closed).
- T-49: full loop in-memory — 20 seeded resolved forecasts + one live Done →
  level moves SHADOW→ASSISTED with a persisted event + license (the §1
  done-criteria, minus the live site).

### (d) `actionLicense` + agent text use real evidence — F2, F3 (SMALL)

**What changes.** `actionLicense` reads the stored `License` row (KVS store,
§3) instead of counting rows and hardcoding `SHADOW`. If no row exists: level
`SHADOW`, `n: 0`, message says so honestly. If a row exists: return its level
and evidence (`n`, `nLive`, `hitRate`, `wilsonLow`, `naiveHit`, `bss`) plus
`status` from `licenseStatus(license, policy)` (D-OPEN-1 (ii)) **and the row's
`updatedAt`** — proposal A7 requires callers to display `updatedAt` with the
result, and the action's message is the caller here. F3 dies because `n` is
now the stored count of *resolved* (scored) forecasts, never PENDING rows.
`actionPropose`'s return message likewise reports the real evidence
(`"Evidence: <n>/20"` from the stored license, or `0/20` only when the stored
count really is 0) and the real `licenseLevel`. The Rovo prompt
(`prompts/estimator.md`) needs no change — it already says the agent does not
write to the ticket.

**Files:** `src/handlers/actions.ts` (`actionLicense`, `actionPropose` return
message); no new files.

**Frozen interfaces touched / §8 reopen:** YES — §2.2 freezes both return
values (hardcoded `"Evidence: 0/20"` and the PENDING-counting `actionLicense`).
Covered by the combined v3 change note. Input shapes do not change
(`{agentLabel?}` for `actionLicense`; the `propose-estimate` inputs are untouched).

**Acceptance tests:**
- T-50: no License row → `SHADOW`, `n: 0`, message contains `updatedAt`? No —
  message states `0/20` with no stored row; assert `licenseLevel: 'SHADOW'`.
- T-51: stored ASSISTED license (seeded) → `actionLicense` returns `ASSISTED`
  with the stored numbers verbatim, and the message contains the stored
  `updatedAt`.
- T-52: PENDING rows are never counted — 5 PENDING + 0 RESOLVED → `n: 0`.
- T-53: `actionPropose` after a stored license reports that license's level
  and count in its message (no hardcoded `SHADOW` / `0/20`).

### (e) Sweep: TTL / void expired forecasts (SMALL)

**What changes.** The hourly `sweep` today only logs recent trigger markers
(freeze §2.3). Add: (1) void PENDING forecasts older than `ttlDays` (90,
`defaultPolicy.category.ttlDays`) — scan by-agent (single agent in P2),
`created < now − 90d`, set `status: 'VOID'`, `voidReason: 'TTL_EXPIRED'`,
log the count; (2) retry deferred resolutions — PENDING forecasts on issues
that are *currently* Done and were deferred for `NO_BASELINE` (§2c step 7):
re-run the §2c resolution for those issues (bounded: at most the PENDING set
for the agent, and only issues whose status is Done now); (3) keep the existing
`sweep tick: <n> recent trigger markers in KVS` log line and append the
voided/retried counts to it. No new manifest module — the `scheduledTrigger`
(`nightly-sweep`, hourly) is unchanged.

**Files:** `src/handlers/trigger.ts` (`sweep` only).

**Frozen interfaces touched / §8 reopen:** YES — §2.3 freezes `sweep` as
marker-logging only. Covered by the combined v3 change note (manifest untouched).

**Acceptance tests:**
- T-54: a PENDING forecast created 91 days ago → `VOID` / `TTL_EXPIRED`
  after sweep; one created 89 days ago → untouched.
- T-55: a `NO_BASELINE`-deferred PENDING forecast on a Done issue resolves
  on sweep once history exists.
- T-56: sweep preserves the existing log line (S4-adjacent check).

### (f) Backfill / backtest: replay history via snapshot to seed evidence (LARGE)

**What changes.** The live loop needs evidence to ever promote anyone
(`minForAssisted: 20`), and a fresh site has none. Backfill replays historical
issues through the P1 `snapshot` (leakage tests stay green) to seed initial
evidence. This is the only item that may be cut in scope (§5) — never the loop.

1. **DataSource interface** (new, `src/adapters/datasource/types.ts`,
   blueprint §4.1/§9.1): `JiraDataSource` (real changelog via `getChangelog` +
   JQL search from §2c) and `FixtureDataSource` (bundled sample issues).
   Neither exists today — `src/adapters/` has only `jira/client.ts` and
   `storage/`.
2. **Backtest runner** (new, `src/core/backtest/runner.ts`, blueprint §5.3/§9.1):
   for each Done issue with a final value: cutoff `t` = first-estimate-set
   time (or `created + 1 min` when the changelog lacks it); `snapshot(issue, t)`;
   estimator (`knn` + `naive-median`, both P1) produces `(points, confidence)`;
   compare with the final value; save `Forecast(mode: 'backtest',
   visibility: 'HIDDEN', status: 'RESOLVED')` with `hit`/`brier` and its own
   `naivePoints` (median of the 50 closed before *its* cutoff). Backtest rows
   count toward ASSISTED (`nTotal`) but never toward `nLive` (blueprint §3.6:
   backtest may open ASSISTED provisional, never AUTONOMOUS) — enforced by
   `evaluateLicense`'s mode filter, not by the runner.
3. **Leakage discipline:** the runner never feeds post-cutoff data to the
   estimator (the P1 `snapshot` drops status/resolution/estimate fields and
   filters comments/attachments/links to `created <= t`). Existing leakage
   tests must stay green; add T-57: a fixture with a post-cutoff description
   edit → assert the snapshot (and therefore the estimate) does not contain
   the edited text.
4. **SAMPLE fixtures (Lebrel, if used at all — see §7):** Lebrel may generate
   `fixtures/sample-project/issues.json` ONLY — synthetic tickets, explicitly
   labelled `SAMPLE`, with a README stating how they were made and that they
   are not real data. Fixture rows are never mixed with live rows, never
   presented as findings, and (per blueprint §13) any P3 display of them
   carries a SAMPLE banner. No fixture value is ever asserted as a product
   claim.
5. **Scope guard:** backfill runs as a manual/admin-triggered operation in P2
   (invoked via the resolver or a one-off trigger), not as an automatic
   sweep — automatic backfill on install would surprise a site owner and
   could burn the Rovo/Forge budget. The trigger path (§2c) is the only
   automatic writer of resolved rows.

**Files:** `src/adapters/datasource/types.ts`, `src/adapters/datasource/jiraSource.ts`,
`src/adapters/datasource/fixtureSource.ts`, `src/core/backtest/runner.ts`,
`fixtures/sample-project/issues.json` + `README.md` (new dir).

**Frozen interfaces touched / §8 reopen:** NO — entirely new modules and one
new fixture directory; no frozen handler, type, or manifest module changes
(the resolver gains a new method only if backfill is exposed through it — if
so, that is additive and needs no reopen, but the manifest's `resolver`
function entry itself is unchanged). The only frozen-adjacent touch is reading
`ForecastRow` (extended in §2b).

**Acceptance tests:**
- T-57: leakage — post-cutoff edit absent from the snapshot/estimate.
- T-58: backtest replay over a small labelled fixture → expected hit/Brier
  goldens, `naivePoints` present on every counted row, `computeEvidence`
  does not throw.
- T-59: backtest rows never increment `nLive` (ASSISTED reachable, AUTONOMOUS
  not reachable from backtest alone).
- T-60: fixture issues are labelled SAMPLE in file + README, and no fixture
  row carries a real issue key pattern (assert the loader rejects a fixture
  row missing the SAMPLE marker).

### (g) Live verification REQUIRED: repeat S2/S3/S5 after wiring (MEDIUM, blocked on token)

**What changes.** Nothing in code. This is the regression gate for the whole
phase, run on the dev site after deploy: **S2** (changelog read via `asApp()`),
**S3** (estimate write via `asApp()`), **S5** (KVS 1,000 rows with the new
entities/indexes — expect the indexed query to stay fast; the P0 baseline was
47 ms indexed / 549 ms full count), plus **S1** (Rovo chat → forecast) and
**S7** (site-2 isolation — the new entities must also be per-installation;
assert the site-2 agent still sees `0/20` and no site-1 license row), and
**S4** (trigger fires on Done — now also assert the resolution log line from
§2c step 12). Procedures are freeze §4.2–§4.6; the S2/S3/S5 procedures use the
smoke webtrigger and therefore need `SMOKE_TOKEN`.

**Precondition (BLOCKER, brief §8.1):** a fresh Atlassian API token for
**aceharival** — the Forge CLI login for aceharival was lost when achrival007's
login replaced it (freeze §7 L2), and `forge variables list` now fails with a
permission error under achrival007/Viewer. Only Tuan can create that token.
**If it is still missing when P2 code is done:**
1. Do NOT block the code work: land P2 with local CI green + the new
   integration tests (§2c T-49 etc.) and mark live verification UNVERIFIED.
2. Do NOT deploy from the achrival007 session as a workaround — a Viewer
   contributor cannot set variables, and deploying under the wrong account
   risks repeating the login-clobbering that caused this (freeze §4.5 warning:
   the CLI holds ONE global login).
3. The coordinator escalates to Tuan with the exact ask: "create a new
   Atlassian API token for aceharival (Forge CLI login + `forge variables`
   for SMOKE_TOKEN), nothing else needed from you".
4. T-20-real (§3) and the §1 done-criteria stay open until the token lands;
   the P2 report to Tuan lists them as UNVERIFIED, not as passed.

**Acceptance:** the §1 done-criteria, verified in `forge logs` + KVS reads,
with SHAs and log excerpts recorded in `docs/p1-build-log.md` (append-only)
or a `docs/p2-build-log.md`.

---

## 3. R-P1-1 handover: the writer seam is the starting point

What P1 delivered (freeze v2, verified at HEAD `f49efa7`):
- `License` carries `lastDemotionAt?: string` + `reason?: string` (stored);
  `status` is computed by `licenseStatus` (D-OPEN-1 (ii)) and never stored.
- `evaluateLicense` enforces the 14-day cooldown internally; `nextLicense`
  takes the `Reason` union as its 5th parameter; demotion stamps
  `lastDemotionAt`; `COOLDOWN_14D` is distinct from `NO_CHANGE` (D-OPEN-5).
- `src/adapters/storage/licenseWriter.ts`: `LicenseStore` interface
  (`saveEvent` / `saveLicense` / `getLicense`) + `writeLicenseChange`
  (**event first, then License**) with the `failAfterEvent` fault-injection
  seam; `InMemoryLicenseStore` for tests. T-19/T-19b/T-20 pass against the
  in-memory store.

**P2 work on the seam (in this order):**
1. **Implement `KvsLicenseStore implements LicenseStore`** on Forge KVS
   (new file `src/adapters/storage/kvsLicenseStore.ts`, or inside `ledger.ts`
   if the coordinator prefers one storage module — decide at implementation
   time, record the choice). It uses the `license` + `license-event` entities
   from §2b, the `agentId#categoryId` key, and the same `stripUndefined`
   sparse-attribute rule. It must NOT import anything from `src/core`
   (adapters wrap Forge; core stays pure — blueprint §4.1).
2. **T-20 against REAL Forge KVS (the gate).** Procedure: deploy to dev;
   drive one real license change through the trigger (§2c) on a test issue;
   read the stored `License` row back (smoke webtrigger `kvs-query` or a
   resolver read) and assert `lastDemotionAt` is **absent** (never demoted),
   not `null`. **The KVS writer must not land in production before that run
   is green** (brief §2 condition 7). Practical sequencing: implement the
   store → deploy to dev → run T-20-real → if green, wire the trigger to it;
   if red, the trigger resolves + scores but does NOT persist license rows
   (log `LICENSE_WRITE_DEFERRED`) until the store is fixed and T-20-real
   passes. The dev environment is not "production" for this purpose; the
   submission build is.
3. **A2 is a P2 prerequisite, not a nice-to-have:** `LicenseEvent` rows are
   persisted from the first license write (§2c step 11, D-P2-5). Without them,
   `License.reason` has no source of truth and T-19/T-19b are meaningless.
   No license write path in P2 may bypass `writeLicenseChange`.
4. **Keep the seam.** The `failAfterEvent` hook stays in the real writer
   (it is a no-op unless a test passes it) so T-19b keeps testing the real
   writer, not a mock that can drift (brief §2 condition 5).

---

## 4. Sequencing for 2–3 Dec

| Order | Item | Size | Depends on | Notes |
|-------|------|------|-----------|-------|
| 1 | Combined v3 §8 change note (freeze §9) | S | — | Do first; it is the Owner record for (a)–(e). |
| 2 | (b) Ledger/KVS entities + full row | M | 1 | Foundation; everything else reads/writes these rows. |
| 3 | (a) `proposeEstimate` + `lockContract` | M | 2 | Needs the `contractHash` column from (b). |
| 4 | §3.1 KVS license store (+ T-20-real procedure drafted) | M | 2 | Parallel with (3); same author or second worker. |
| 5 | (c) Trigger resolution + licensing | L | 2, 3, 4 | The critical path. JQL adapter first, then steps 1–12. |
| 6 | (d) `actionLicense` real evidence | S | 4 | Small; do right after (5) or in parallel with it. |
| 7 | (e) Sweep TTL/void + retry | S | 2, 5 | Retry half needs (5)'s resolver function. |
| 8 | (f) Backfill/backtest | L | 2, 5 | Largest after (c); cuttable in scope (§5). Fixture first, Jira replay second. |
| 9 | (g) Live verification S1–S5, S7 | M | 5, 6, 7 + token | Last; blocked on the aceharival token. |

**Day 1 (2 Dec):** rows 1–4, then start (5). **Day 2 (3 Dec):** finish (5),
then (6)+(7), then (8) as far as it goes, then (9) if the token has landed.
**Lebrel credit hard-stops 3 Dec 22:00 WIB** — any Lebrel use (§7) happens on
day 1, never on the critical path on day 2. If (5) is not done by end of day 2,
cut (8)'s Jira replay (keep fixture-only seeding) before touching anything
else — see §5.

---

## 5. Risks, blockers, scope-cut order

**Blockers (need Tuan / coordinator, not the implementer):**
- **B1 — aceharival Forge CLI token (brief §8.1).** Blocks deploy, variables,
  and the whole of §2g + T-20-real. No workaround (see §2g). Escalate with the
  exact ask.
- **B2 — GitHub push route undecided** (API 403; web-UI upload proven).
  P2 commits are local until the route is decided; keep `git format-patch`
  ready and do not wait on it (brief §1.4).
- **B3 — S6/MCP.** Already cut in P0; no P2 work depends on it. One MCP
  Inspector attempt belongs to P5 (brief §6), not P2.

**Risks:**
- **R1 — Trigger triple-fire / races.** S4 saw 3 fires per transition; KVS
  has no transactions, so two concurrent resolutions could both pass the
  PENDING check. Mitigation: PENDING-guard idempotency (T-47) + event-per-
  evaluation makes duplicates visible in the audit log. Accept the residual
  race in P2; note any duplicate in the build log.
- **R2 — JQL search shape UNVERIFIED** (§2c step 7). If the endpoint or the
  final-value field differs on the dev site, the naive baseline (and therefore
  all licensing) blocks. Mitigation: verify the endpoint with a single live
  read before writing the resolver; fall back to `getChangelog`-derived
  finals only if search is unavailable (record the fallback if used).
- **R3 — Evidence-set size.** The 100-row cap (D-P2-4) and Forge function
  timeouts bound how much history a single trigger run can load. Mitigation:
  paged listing; naive history is one JQL call (50 rows, fields only).
- **R4 — `statusCategory` path UNVERIFIED** (§2c step 3). Same mitigation as R2.
- **R5 — No resolved rows exist yet.** Every P2 licensing run starts from
  `n = 0`; promotion to ASSISTED needs 20 resolved forecasts, which on a
  quiet dev site takes either real Done tickets or backfill (§2f). The §1
  done-criteria deliberately require only *one* real ticket plus a seeded
  set for the promotion assertion (T-49) — do not fake live evidence.
- **R6 — Scope creep into P3/P4.** Dashboard, approvals UI, and write paths
  are adjacent and tempting once license rows exist. They are §6, not P2.

**Scope-cut order (brief §7 — apply if the schedule slips > 1 day):**
1. MCP (already cut in P0 — nothing to cut here).
2. Reality Check tab (P3 — not P2 work; its cut is a P3 decision).
3. Backtest tab / (f) Jira replay (P2-internal: keep fixture-only seeding).
4. **NEVER cut:** Licenses + gate + shadow loop — i.e. items (a)–(e) and the
   §2g live regression. If (c) itself is at risk, report to the coordinator
   immediately rather than silently shrinking it.

---

## 6. What is explicitly NOT in P2

- **P3 — Dashboard:** Custom UI tabs (Licenses, Backtest, Approvals, Reality
  Check), `build-ui.mjs` becoming a real build (F8), screenshots for the video.
- **P4 — Write paths:** ASSISTED approve-to-write and AUTONOMOUS `asApp()`
  writes, gate-enforced writes, demo AUTONOMOUS via the trigger path.
- **P5 — Submission:** removing the `smoke` webtrigger/handler/`SMOKE_TOKEN`,
  token rotation, `check-manifest` final pass, README/Devpost/video, MCP
  Inspector attempt and the keep-or-remove decision for `rovo:mcp` (F13).

Also not in P2: multi-agent identity (F5, carried limitation), the `by-key`
index claim correction (F7, docs-only, no code), the hardcoded version string
(F12), smoke-handler HTTP 200-on-error (F9), hardcoded issue creation (F10),
and any change to `prompts/estimator.md`.

---

## 7. Lebrel usage note

- **Hard stop: Lebrel credit expires 3 Dec 22:00 WIB**, and shared capacity is
  in use by another project. Plan Lebrel as **small, sequential calls or none** —
  never as a dependency for the critical path (item (c) is Muse-written).
- **Allowed uses in P2:** (i) generating the SAMPLE fixture file
  (`fixtures/sample-project/issues.json`, §2f step 4); (ii) one adversarial
  review of the trigger resolution flow (§2c) after it is written. Log model +
  token estimate + cost per call (brief §0; P1 cost $0.0085 as the reference
  point — do not spend tokens to burn credit).
- **Not allowed:** Lebrel-written code entering the repo without passing
  `npm run ci` + the golden tests (brief §0 — Muse decides the merge, not
  Lebrel); Lebrel-generated data presented as real; any Lebrel call on the
  day-2 critical path (after the credit deadline it is simply unavailable).
- **This plan itself used no Lebrel** (per the task instructions).

---

## Appendix A — UNVERIFIED list (from this planning session)

1. **Test numbering T-24–T-29** — whether already assigned elsewhere.
   New P2 tests are proposed as T-30+ pending coordinator confirmation.
2. **JQL search endpoint** (`/rest/api/3/search/jql`) path, parameters, and
   response shape on the dev site; and which field carries the final story
   points on closed issues there.
3. **`fields.status.statusCategory.key` path** for Done-category detection on
   the dev site.
4. **`@forge/kvs` pagination call** for listing >100 rows (D-P2-4) — not yet
   read from the installed package types.
5. **T-20 against real Forge KVS** — UNVERIFIED by definition until the §3
   live run is green; the writer must not land in production before then.
6. **Live state of the dev site** (which issues exist, whether the deployed
   version matches HEAD `f49efa7`) — no Forge access in this planning task.
7. **Exact line numbers** in files changed by P1 — this plan cites file paths
   and function names instead; any line number copied from freeze v2 refers
   to the HEAD stated there, not necessarily to `f49efa7`.

## Appendix B — Decision log for P2 (to copy into the build log)

- D-P2-1: `mode: 'live'` for `actionPropose` rows; `'backtest'` for backfill;
  `'shadow'` accepted, never newly written (resolves F14).
- D-P2-2: forecast keys unified on underscores `fc_<label>_<issue>_<epoch>`
  (resolves F6); legacy hyphen rows left alone.
- D-P2-3: sparse attributes — omit `undefined`, never write `null` (A1).
- D-P2-4: paged listing for evidence reads; the 100-row cap must not silently
  truncate denominators.
- D-P2-5: a `LicenseEvent` is written on every evaluation, including
  `from === to` (A2: `reason` always has a backing event).
- D-P2-6 (implicit in §2c step 7): zero closed issues before cutoff →
  defer (`PENDING` + `NO_BASELINE`), never void, never resolve without a baseline.
