# P4 build log — gate writer + write paths + per-ticket backtest + 14-day block

Scope: P4a–P4d of the EARNED P4+P5 brief (parent task 2 Dec 08:14 WIB).
Baseline: P3 v2.10.0 deployed, CI 214/214, local HEAD d6defa6.
End state: v2.11.0 deployed, CI 240/240, local HEAD 6c9e304, tree clean
except untracked docs/p5-devpost-draft.md. NO push (parent handles it).

## Plan
- aab340c — `docs/p4-plan.md` (docs only).

## P4a — gate-decision writer
- Commit 830711d — CI 221/221.
- `actionPropose` now evaluates `gate()` on the stored License row after
  saving a forecast (fresh SHADOW row when absent; proven
  `{wilsonLow ?? 0, hitRate, n}`) and saves the GateDecision via
  `KvsGateDecisionStore`. ALLOW (AUTONOMOUS only) → `tryWriteEstimate`
  (re-reads the issue, confirms the write by re-reading) + forecast
  VISIBLE; write failure → `WRITE_FAILED`, stays HIDDEN. Non-ALLOW →
  no write: SHADOW `RECORDED_SHADOW`, ASSISTED/AUTONOMOUS hold
  `HELD_FOR_APPROVAL` with gate reasons. Gate throws → fail-closed,
  no decision, no write. Superseded repeats: no gate evaluation.
- Tests T-97–T-103 (`tests/p4-gate-writer.test.ts`).

## P4d — 14-day re-promotion block
- Commit 24bc1d3 — CI 223/223.
- End-to-end tests T-117–T-118 in `tests/p2-trigger.test.ts` + audit
  `out/_meta/p4d-coverage-audit.md` (subagent). Rule fully covered at
  engine unit level (T-01–T-14, T-18, T-23 licensing.test.ts; T-19/T-20
  writer level), NOT covered through `resolveDoneIssue` before P4d.
- T-117: demotion 13 days ago → stays ASSISTED, reason `COOLDOWN_14D`,
  row + event persisted, `lastDemotionAt` unchanged. T-118: demotion
  exactly 14 days ago → promotes to AUTONOMOUS, `PROMOTION_AUTONOMOUS`,
  `lastDemotionAt` preserved. Both use fixtureB 20 seeded RESOLVED rows
  + 1 live PENDING row, with a `computeEvidence` setup guard asserting
  the 21-row set would otherwise promote (nLive 21, wilsonLow
  0.749744, bss 0.686382, hitRate 0.904762, naiveHit 0.52381). Trap
  noted: seed agentId must be `earned-estimator`, not
  `rovo:earned-estimator`.

## P4b — approve-to-write
- Commit 49ee46e — CI 230/230.
- New `src/handlers/approvals.ts`: `decideApproval(decisionId, approve,
  deps)` + `liveApprovalDeps()`. Only pending (HOLD/SHADOW_ONLY)
  decidable; ALLOW/REJECT or a sibling ALLOW/REJECT →
  `ALREADY_DECIDED`; unknown id → `DECISION_NOT_FOUND`. Approve:
  re-reads issue, field must still be empty, writes via shared
  `tryWriteEstimate`, marks forecast VISIBLE, appends NEW GateDecision
  (ALLOW, reasons `[...original, 'HUMAN_APPROVAL']`, id `gd-` + sha256
  of `sourceId|decision|reasons` first 16 hex — never overwrites
  original). Reject: appends REJECT with `HUMAN_REJECTION`, no write,
  no Jira calls.
- `GateDecisionStore` gained `getDecision(id)` (KVS + InMemory).
- `tryWriteEstimate` refactored to take the Jira client as a parameter
  so P4a/P4b share it.
- UI: `renderApprovals` splits on `latestDecisions()` (latest verdict
  per forecastId, in new dependency-free
  `src/core/dashboard/decisions.ts` — created because importing
  helpers from `data.ts` dragged `node:crypto` into the esbuild browser
  bundle and broke the build); pending cards get Approve/Reject buttons
  (`data-decision-id`, `data-approve`), decided cards none; `main.ts`
  wires buttons via event delegation to `invoke('decideApproval', …)`
  and reloads the tab; CSS added in `static/dashboard/index.html`.
  Empty-state copy updated (gate writer no longer "does not exist yet").
- Resolver `decideApproval` added in `src/index.ts`. Temporary smoke
  case `check=approve&decisionId=…&approve=true|false` added in
  `src/handlers/smoke.ts` calling the SAME handler — REMOVED in P5
  with all of smoke.
- Tests T-104–T-110. T-88 updated accordingly. `approvalRate` (§5.4,
  informational) NOT computed in P4 — deferred, no license field
  exists for it.

## P4c — backtest per-ticket table
- Commit 90c25ab — CI 234/234.
- `runBacktest` result now adds `skippedIssues: {key, reason}[]` —
  `NO_FINAL_VALUE` (no/invalid final), `NO_HISTORY` (no earlier
  issues), catch path = error message (first 200 chars). `BacktestData`
  gains `tickets: BacktestTicket[]` (`issueKey, points, confidence,
  finalPoints, hit, brier, naivePoints?`) mapped through same
  `toResolved` as metrics, plus `skippedIssues`. `renderBacktest`
  renders real table + skipped list; honest "no per-ticket rows" note
  removed.
- T-111: 8 tickets, T-58 golden values, replay (resolved) order —
  SAMPLE-4 (resolved 2026-11-08T10:00) before SAMPLE-3z (12:00), not
  key order. T-112: skipped = `[{SAMPLE-1, NO_HISTORY}]`. T-113: fake
  source with all three skip paths. T-114: `skippedIssues.length ==
  skipped`, `tickets.length == replayed`, total 9. T-115: UI table +
  skipped list render, no fabricated rows. T-81 contract UPDATED
  (backtest keys now `result, skippedIssues, source, tickets`; ticket
  keys pinned). T-58/T-75 goldens unchanged (hitRate 0.75,
  naiveHitRate 0.875, brier 0.1925625, wilsonLow 0.46097, bss −0.027,
  ece 0.16875, replayed 8 skipped 1).

## Lebrel adversarial review — 2 rounds (deepseek-v4.1-flash-uncensored)
- Prompt/reply saved: `out/_meta/lebrel-p4-review-prompt.md`,
  `...-reply.md`, `out/_meta/lebrel-p4-re-review-prompt.md`,
  `...-reply.md`. Cost logged to
  `~/workspace/lebrel-burn/out/_meta/budget.csv` (stream earned-p4-p5):
  round 1 $0.004582 (prompt 19,789 chars ≈ 4,947 in-tokens; reply
  8,935 chars ≈ 2,234 out-tokens), round 2 $0.002507 (prompt 11,666
  chars ≈ 2,917 in; reply ≈ 1,169 out). Total $0.007089. Tokens
  estimated chars/4 — the helper returns no usage.
- Round 1 verdict: REJECT. BLOCKER 1 (approve-after-ALLOW race)
  self-negating — the race is covered by the `tryWriteEstimate`
  re-read; noted only, no change. BLOCKER 2 (capped sibling check),
  MAJOR 3 (VISIBLE before record), MAJOR 4 (string confirm) are REAL.
  MAJOR 5 (re-read race not closed — Jira set is unconditional, no
  compare-and-set) is inherent: documented in the `tryWriteEstimate`
  comment + here, accepted risk. MINOR 6 (id collision, theoretical),
  8 (no decisionId shape validation — garbage → DECISION_NOT_FOUND,
  acceptable), 9 (reject saves REJECT with no forecast existence
  check — harmless): noted only. Checked OK: no write without ALLOW
  or human approval; gate throw fail-closed; `tryWriteEstimate` never
  throws; approve re-checks field empty; original gate record never
  overwritten.
- Fixes — commit e8beffa, CI 238/238:
  - BLOCKER 2: new `listDecisionsByForecast(forecastId)` on the store
    (KVS `by-forecast` index — already in manifest.yml; InMemory
    filter + createdAt ASC); sibling check uses it, never the capped
    global list. Tests T-119 (101 filler decisions newer than the
    target's REJECT — the old code misses it, the new code returns
    ALREADY_DECIDED) + T-109 extended (KVS by-forecast filter).
  - MAJOR 3: ALLOW record saved BEFORE `updateForecast(VISIBLE)`;
    both wrapped in try/catch → ERROR `APPROVAL_NOT_RECORDED`; retry
    recognises the written estimate (below) or reports
    ALREADY_DECIDED. Tests T-120 (save throws → ERROR, estimate
    written, forecast stays HIDDEN; retry → APPROVED, no second
    write) + T-121 (field already holds our points → APPROVED, 0
    writes).
  - MAJOR 4: confirm compares with `Number(...)` (later superseded
    by the strict helper, below).
  - MINOR 7: smoke `check=approve` now returns `ok: true` only for
    APPROVED/REJECTED.
- Round 2 (re-review of the fix diff) verdict: REJECT again. Findings
  evaluated by Muse (Muse decides, not Lebrel):
  - MAJOR (real): bare `Number()` false-confirms — `Number("")===0`,
    `Number(" ")===0`, `Number({})`→NaN. Fixed with strict
    `numericFieldValue()` (number, or non-empty string parsing to a
    finite number; everything else undefined) used in both the
    already-written check and the tryWriteEstimate confirm. Tests
    T-123 (pre-filled "5" → APPROVED, 0 writes) + T-124 (pre-filled
    "" → WRITE_FAILED ALREADY_ESTIMATED). Commit 6c9e304, CI 240/240.
    Note: the live path never sees "" (Jira returns null for an empty
    number field) and points are never 0 — this is defence-in-depth.
  - MAJOR (refuted): "alreadyWritten bypasses REJECT-then-approve
    safety" — wrong on ordering: the sibling check runs BEFORE the
    field read, so a REJECT sibling returns ALREADY_DECIDED before
    the already-written path is reachable. No change.
  - MINOR (accepted, documented): KVS `listDecisionsByForecast`
    keeps `.limit(100)` — a per-forecast bound, not a window: one
    forecast gets at most one gate decision + at most one human
    verdict (further clicks return ALREADY_DECIDED without saving;
    superseded re-proposals get new forecastIds). 100 is a 30x+
    margin; no verdict can fall out. Comment added in code.
  - MINOR (fixed by the same helper): `Number(field.value)` on an
    object/array → NaN silently — the strict helper returns undefined
    for non-numeric values, which the caller treats as
    ALREADY_ESTIMATED.
  - MINOR (refuted): "REJECT save ERROR message cosmetic — HOLD may
    already be gone" — decisions are never deleted; the HOLD stays in
    the store. No change.
- No third review round: the remaining delta after round 2 is a
  10-line type guard + 2 tests, CI green; a third round burns tokens
  for diminishing returns. Recorded here as a deliberate decision.

## Deploy v2.11.0 + live verification (data layer)
- `forge deploy` 2 Dec 2026 ~02:1x WIB: "Deployed earned to the
  development environment", version 2.11.0 (Forge auto-versioned from
  2.10.0 — no explicit version in manifest.yml; no commit changed the
  version string). No deploy errors.
- Smoke `check=dashboard-data` (token transient via `forge variables
  list`, never written down) — PASS, 2 Dec ~02:15 WIB:
  - Licenses: UNCHANGED, T-20 intact — SHADOW n=2 nLive=1 "need 18
    more" brier 0.0925 hitRate 1 wilsonLow 0.42647560559535996,
    updatedAt 2026-12-01T15:15:28.691Z (same as P3), 2 events (the
    n=0 stale row still present, append-only).
  - Backtest: P4c LIVE — `tickets[]` 8 rows in replay order
    (SAMPLE-2, SAMPLE-3, SAMPLE-3x, SAMPLE-3y, SAMPLE-4, SAMPLE-3z,
    SAMPLE-5, SAMPLE-6) with golden metrics (hitRate 0.75,
    naiveHitRate 0.875, brier 0.1925625, wilsonLow 0.46097, bss
    −0.027, ece 0.16875, replayed 8, skipped 1) +
    `skippedIssues: [{SAMPLE-1, NO_HISTORY}]`. Matches T-58/T-111–
    T-115 exactly.
  - Approvals: `decisions: []` — still empty before any propose
    (expected; the gate writer needs a Rovo propose). Events present
    (the 2 license events).
  - Reality Check: enabled, spearman null, n=1 — unchanged.
- Deploy did not disturb live state.

## Still pending (live, needs browser — parent's job)
- TD-5: new issue + Rovo propose + Confirm → decisions contain HOLD
  (`LICENSE_LEVEL`, SHADOW), License n still 2. Then approve via the
  dashboard UI Approve button (or temporary smoke `check=approve`
  while smoke still exists) → estimate written on TD-5, forecast
  VISIBLE, new ALLOW with `HUMAN_APPROVAL`. Do NOT resolve TD-5
  without parent approval (would move n 2→3 — deliberate, re-baseline
  T-20 if it happens).
- AUTONOMOUS live path stays UNVERIFIED-live by design (needs 15 live
  resolutions; would destroy T-20) — verified by unit/integration
  tests with live-shaped data + the live ASSISTED path.
- Rendered dashboard UI (4 tabs in Jira) still UNVERIFIED-live —
  needs Tuan to sign in himself to Jira as aceharival via "Continue
  with Google" (browser was refused). NEVER claim UI verified.
