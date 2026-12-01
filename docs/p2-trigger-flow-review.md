# Lebrel adversarial review — P2 trigger flow (Wave 2)

- Date: 1 Dec 2026, after Wave 2 commits (HEAD 87e5ff3).
- Model: `lebrel/deepseek-v4.1-flash-uncensored` via
  `custom.lebrel/bin/lebrel_chat.py` (max-tokens 4000, temperature 0.2).
- Prompt: 22,595 chars (~5,650 tokens in, chars÷4 estimate).
  Reply: 8,769 chars (~2,192 tokens out, chars÷4 estimate).
- Estimated cost: (5,650 × $0.33 + 2,192 × $1.32) / 1e6 ≈ **$0.0048**.
  (Helper returns no usage; estimate per §0 rule.)
- Scope reviewed: `src/handlers/resolve.ts`, `src/handlers/trigger.ts`,
  `actionLicense` + `actionPropose` returns in `src/handlers/actions.ts`.
- Verdict: **APPROVE-WITH-FIXES**.

## Disposition (Muse decides, not Lebrel — §0)

### FIXED
- **F1 (BLOCKER 2, partially valid) — mode default inflates nLive:**
  `toResolved` defaulted a missing `mode` to `'live'`. `computeEvidence`
  does filter internally and backtest-in-`n` is by design (policy:
  "backtest + live"), so the "unfiltered evidence set" half is
  rejected — but the default itself was real. Fixed: missing mode now
  defaults to `'backtest'` (counts toward nTotal, never nLive); missing
  visibility now defaults to `'VISIBLE'` (excluded from evidence).
  Regression test T-39 (n 3, nLive 2 with one mode-less row).
- **F2 (MAJOR — "not configured" vs "empty" conflated):** `findEstimateFieldId`
  returned `null` for both. Fixed: `null` only when no Story Point
  field is configured (`listFields` finds nothing); configured-but-empty
  returns `{id, name, value: undefined}`. `resolveDoneIssue` DEFERS
  (NO_ESTIMATE_FIELD, stays PENDING for the sweep) on unconfigured and
  still voids NO_FINAL_VALUE on empty. Regression test T-29.
- **F3 (MAJOR — JQL escaping):** `project` unquoted, `issuetype`
  unescaped. Fixed: pure exported `buildClosedFinalsJql` quotes both
  and escapes `\`/`"`; `liveDeps` uses it. Regression test T-28
  (issue type `Bug "Fix"`).

### VERIFIED BENIGN / REJECTED (no change)
- **BLOCKER 1 — JQL minute truncation:** real, but fail-safe — it only
  excludes up to 59 s of history before the cutoff and can never
  include post-cutoff data. The "deferred forever" scenario is
  unreachable for live rows (propose rejects Done tickets carrying a
  value; empty-value Done tickets void NO_FINAL_VALUE). Kept as-is,
  documented in `buildClosedFinalsJql`.
- **MAJOR — VISIBLE rows / partial naivePoints write:** rejected. The
  HIDDEN resolution update is a single atomic patch (status + outcome +
  naivePoints + resolvedAt in one `updateForecast` call); there is no
  partial-write path. The `evaluateLicense` throw IS the designed
  fail-closed behaviour; skipping such rows would violate the
  same-set rule (R-P1-1 review).
- **MAJOR — sweep snapshot staleness:** verified benign. Voided rows
  are excluded from retry by the `created >= nowMs - ttlMs` filter;
  rows resolved by a concurrent trigger are re-read by
  `resolveDoneIssue` (PENDING filter) so re-resolution is safe.
  `retried` counting a still-deferred issue every tick is cosmetic.
- **MAJOR — trigger fires on any status change:** correct as designed
  (category check inside `resolveDoneIssue`, first-transition rule
  makes re-runs no-ops).
- **MAJOR — `saveSmokeMarker` throw outside try/catch:** accepted as
  designed. If the marker write throws, Forge retries: the marker is
  written twice under different `Date.now()` keys (harmless, markers
  are append-only evidence) and resolution runs at most once
  (idempotent via the PENDING filter). Wrapping it would silently
  swallow a KVS outage.
- **MINOR — license skipped when only VISIBLE resolved:** correct.
  VISIBLE rows never count toward `n` (frozen `computeEvidence`
  filters HIDDEN only), so there is no new evidence to license.
- **MINOR — `resolvedAt` fallback on epoch 0:** unrealistic, ignored.
- **MINOR — supersede path:** no bug (reviewer agrees).

## Raw review

The full reply text is reproduced below verbatim (model output, not
Muse's own claims).

## Findings

**BLOCKER — resolve.ts `resolveDoneIssue` step 7 (naive baseline loop)**
`searchClosedIssueFinals` is called with `beforeMs: row.created`, but the live JQL uses `resolved <= jqlDate`. `row.created` is a `Date.now()` epoch-ms at forecast time; `resolved` is the issue's resolution timestamp. A forecast created *after* the ticket was already resolved (e.g. backtest/shadow rows, or a live forecast on an already-Done ticket) will query `resolved <= created` and get 0 rows → `NO_BASELINE` → deferred forever, then TTL-voided. Worse, for a normal live forecast the cutoff is "issues resolved before the forecast was made," which is the intended naive baseline — but the *unit* is wrong: `row.created` is ms, `beforeMs` is treated as ms and formatted to minute precision, so a forecast created at 10:00:30 queries `resolved <= 10:00`, excluding issues resolved in the same minute. Concrete: forecast created 2024-01-01T10:00:30Z, ticket resolved 10:00:45Z → baseline query excludes everything resolved 10:00:00–10:00:59. Minimal fix: pass `beforeMs: row.created` but confirm `created` is epoch-ms (it is) and that the JQL minute-truncation is acceptable, OR use `resolved < jqlDate` with second precision. Also verify `row.created` is set before the ticket can be resolved (it is, in actionPropose).

**BLOCKER — resolve.ts `resolveDoneIssue` step 6 + step 8 (evidence set includes backtest/shadow and stale rows)**
`resolvedRows` = all RESOLVED rows for the agent, unfiltered by `mode` or `visibility`. `evaluateLicense` then counts backtest and shadow rows as live evidence. Concrete: 15 backtest RESOLVED rows + 0 live → `nLive` computed from `mode==='live'`? If `evaluateLicense` filters `mode` internally this is fine; if not, `n` (total) includes backtest and can promote to ASSISTED on non-live data. The `toResolved` maps `mode: row.mode ?? 'live'` — a row with `mode` undefined defaults to `live`, silently inflating live evidence. Minimal fix: confirm `evaluateLicense` filters `mode==='live'` for `nLive` and that `n` is intended to include backtest; if `n` must be live-only, filter here. At minimum, don't default missing `mode` to `'live'`.

**MAJOR — resolve.ts `resolveDoneIssue` step 6 (VISIBLE rows resolved without naivePoints, then fed to evaluateLicense)**
VISIBLE rows are resolved with no `naivePoints`. They are then included in `resolvedRows` and passed to `evaluateLicense`, which per the stated contract **throws** if any counted HIDDEN resolved forecast lacks `naivePoints`. VISIBLE rows are not HIDDEN, so they should be skipped by the throw — but `toResolved` sets `visibility: row.visibility ?? 'HIDDEN'`, so a VISIBLE row with `visibility` present is fine. The real bug: a HIDDEN row that was deferred (no baseline) stays PENDING and is *not* in `resolvedRows`, correct. But a HIDDEN row resolved in a *prior* call whose `naivePoints` write failed (partial update) would throw on every subsequent call, permanently fail-closing licensing. Minimal fix: `store.update` for HIDDEN must write `naivePoints` atomically with `status:'RESOLVED'` (it does, single patch) — verify the KVS adapter doesn't drop undefined; and in `toResolved`, if `visibility==='HIDDEN' && naivePoints===undefined`, either skip the row or throw explicitly rather than relying on evaluateLicense.

**MAJOR — resolve.ts `resolveDoneIssue` step 5 (voids ALL pending on missing final value, including VISIBLE)**
If `findEstimateFieldId` returns null or a non-positive value, every PENDING forecast (VISIBLE and HIDDEN) is VOIDed with `NO_FINAL_VALUE`. But a ticket can be Done with the estimate field *empty* legitimately (estimate removed, or field not on screen). The plan says empty → VOID, so this matches policy — but note `findEstimateFieldId` returning `null` (field not found on the issue's screen) is conflated with "field present but empty." Concrete: field exists but `findEstimateFieldId` returns null because the field isn't in `issue.fields` → all forecasts voided even though a value exists. Minimal fix: distinguish "field not configured" (defer, don't void) from "field empty" (void). At minimum log which branch fired.

**MAJOR — resolve.ts `runSweep` (void-then-retry ordering voids rows the retry should resolve)**
Sweep first voids all PENDING older than TTL, *then* builds `pendingIssues` from `all` (the pre-void snapshot) filtered by `created >= nowMs - ttlMs`. So a row just voided for TTL is excluded from retry — correct. But `all` is a single snapshot taken *before* the void loop; the retry set uses the same stale `all`, so rows voided in this tick are correctly excluded by the `created >=` filter, but rows *resolved* by a concurrent trigger between snapshot and retry are still in `pendingIssues` and get re-resolved. `resolveDoneIssue` re-reads via `listByIssue` and filters PENDING, so re-resolution is safe (idempotent). However: a row voided by TTL in this tick but whose issue is currently Done and *would* have resolved is never retried — it's voided permanently. That's policy (TTL wins), acceptable. The real defect: `retried` counts an issue if `r.deferred > 0`, but a deferred issue that stays deferred is counted as "retried" every tick — cosmetic. Minimal fix: none required for correctness; note the snapshot staleness is benign due to re-read.

**MAJOR — trigger.ts `onIssueUpdated` (resolution runs on ANY status changelog item, not just Done transitions)**
`if (!statusItem) return;` gates on *any* status change, then `resolveDoneIssue` re-checks category. That's correct for correctness (category check inside). But the trigger fires on every status edit including Done→InProgress→Done; the second Done re-runs resolution. Since RESOLVED rows are filtered out, no double-scoring. OK. **But**: `resolveDoneIssue` is called with `deps` whose `now` was captured at `liveDeps()` construction (module-load default `new Date()` in `onIssueUpdated`'s default param) — actually `liveDeps()` is called per invocation as the default arg, so `now` is fresh. Fine.

**MAJOR — trigger.ts `liveDeps` JQL (wrong status filter semantics + missing project escaping)**
`statusCategory = Done` — JQL's status-category clause is `statusCategory = Done` (valid). But `resolved <= "..."` with a *minute-truncated* literal and `ORDER BY resolved DESC` + `maxResults` = lookback (50): if >50 issues resolved in the same minute window, the naive median is computed from an arbitrary 50 — acceptable. Bigger issue: `project = ${projectKey}` and `issuetype = "${issueType}"` are unquoted/un-escaped. A project key is safe; an issue type name with a space or quote (`"Bug Fix"`) breaks the JQL. Minimal fix: quote and escape `issueType` (and `projectKey`).

**MAJOR — trigger.ts `onIssueUpdated` (marker saved before resolution; resolution throw is caught, but `saveSmokeMarker` throw is not)**
`saveSmokeMarker` is awaited *outside* the try/catch. If the marker write throws, the whole handler rejects → Forge retries the event → marker written twice (different `Date.now()` key, so duplicate markers) and resolution may run twice (idempotent). Acceptable but the stated invariant "resolution failures never fail delivery" holds only for resolution, not marker. Minimal fix: wrap marker write too, or accept duplicate markers.

**MINOR — resolve.ts `resolveDoneIssue` (license written even when `hiddenResolved===0` but VISIBLE resolved)**
`if (hiddenResolved === 0) return outcome;` — if only VISIBLE rows resolved, licensing is skipped entirely. VISIBLE rows don't carry `naivePoints`, so including them would throw; skipping is correct. But then a batch of only-VISIBLE resolutions never advances the license even though `n` should grow. Depends on whether VISIBLE counts toward `n`. If yes, this is a MAJOR (license never updates from VISIBLE-only activity). Minimal fix: if VISIBLE rows count toward `n`, run `evaluateLicense` with VISIBLE rows excluded from the naive-throw check (they already are, by visibility).

**MINOR — resolve.ts `toResolved` `resolvedAt` fallback**
`new Date(row.resolvedAt ?? row.created)` — if `resolvedAt` is 0 (falsy but valid epoch), falls back to `created`. Epoch 0 is unrealistic; ignore.

**MINOR — actions.ts `actionPropose` supersede path**
Superseded rows are written with `status:'SUPERSEDED'` and never resolved; `resolveDoneIssue` filters `status==='PENDING'` so they're correctly ignored. But `listAllByAgent` in sweep includes them and the TTL void loop skips non-PENDING — fine. No bug.

## Verdict
**APPROVE-WITH-FIXES.** The two BLOCKERs (naive cutoff unit/semantics, and mode-defaulting in evidence) can silently corrupt licensing evidence; fix before ship. The JQL escaping and marker-throw are cheap hardening.