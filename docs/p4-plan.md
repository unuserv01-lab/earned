# EARNED P4 — Plan (gate writer + write paths + per-ticket backtest + 14-day test)

Coordinator: P4+P5 subagent. Date: 2 Dec 2026.
Starting state: local HEAD `d6defa6` (P3 v2.10.0 deployed, CI 214/214, tree clean).
Remote GitHub still `c6a8797` (P3 NOT pushed). No push in P4/P5 — local commits only.

## GAP RECORDED — brief file missing

`~/workspace/your_files/BRIEF_MUSE_EARNED_P2.md` does NOT exist anywhere in
the workspace (searched `~/workspace/your_files`, `~/workspace/earned`).
This plan is therefore grounded in, in order:
`docs/p2-live-verification-report.md` (§2, §9), `docs/p3-build-log.md`,
`docs/p2-plan.md` (§6–§7), `EARNED_BLUEPRINT.txt` (§3.6, §3.8, §5.1, §5.4),
and the source itself. §0 rules are taken from the coordinator task +
the P2 report (small commits `pN: <apa> — <bukti>`, no amend/rebase/
squash/force-push, append-only logs, freeze untouched, every PASS needs
proof or is UNVERIFIED, Muse decides merges, no token burning).
If the brief resurfaces and contradicts this plan, the plan loses.

## P4a — Gate-decision writer (Approvals tab stops being empty)

Blueprint §5.1: after the forecast is locked + saved (PENDING, HIDDEN),
evaluate `gate()` and persist the `GateDecision` — BEFORE any write.
Design (D-P4-1..3):

- D-P4-1: wire into `actionPropose` (the only production propose path),
  right after `saveForecast`. Inputs: forecast
  `{forecastId, issueKey, points, confidence, fieldEmpty: true}` (the
  field was verified empty just before — `ALREADY_ESTIMATED` already
  rejects); license = stored row, or fresh SHADOW when absent; proven =
  `{wilsonLow: license?.wilsonLow ?? 0, hitRate: license?.hitRate,
  n: license?.n}`. Save via `KvsGateDecisionStore` (same direct-
  construction pattern as the existing `KvsLicenseStore` in this file).
- D-P4-2: `ALLOW` (only possible for AUTONOMOUS) → write the estimate
  via `asApp` (`setIssueField`, same call the smoke `write` check uses),
  re-verifying the field is still empty immediately before writing
  (defence in depth; the gate's `fieldEmpty` was true at propose time).
  On success, `updateForecast` visibility → `VISIBLE` (not scored, K3).
  On write failure: log, return `WRITE_FAILED`, forecast stays
  PENDING/HIDDEN, decision stands as ALLOW (audit shows the gate
  allowed it; the write is what failed).
- D-P4-3: non-`ALLOW` → no write. Response status: SHADOW keeps the
  existing `RECORDED_SHADOW` (+ `reasons: ['LICENSE_LEVEL']`); an
  ASSISTED/AUTONOMOUS hold returns `HELD_FOR_APPROVAL` with the gate
  `reasons[]`. Either way the decision shows as pending in Approvals
  (`isPendingDecision`: HOLD / SHADOW_ONLY).
- Fail-closed: if `gate()` itself throws (e.g. corrupt stored license
  row), log and return `RECORDED_SHADOW` with NO decision saved and NO
  write — the same observable state as P3 (no writer), never a crash.
- SUPERSEDED repeats: no gate evaluation (blueprint §5.1 evaluates the
  gate only for the first forecast). Asserted by test.
- Tests T-97–T-103 (provisional): SHADOW HOLD saved + no write;
  ASSISTED HOLD saved + `HELD_FOR_APPROVAL`; ALLOW writes + VISIBLE
  (fake Jira write); write failure → `WRITE_FAILED`, stays HIDDEN;
  superseded → no decision; corrupt license → no throw, no decision,
  no write; proven taken from the stored row (wilsonLow/hitRate/n).

## P4b — Write paths ASSISTED / AUTONOMOUS

- ASSISTED approve-to-write (blueprint §5.4): new resolver
  `decideApproval` + handler `src/handlers/approvals.ts` (injected deps:
  gate store, forecast store, Jira read + write — same seam style as
  `resolve.ts`, no `@forge/*` in the core logic).
  - Only a pending decision (HOLD / SHADOW_ONLY) can be decided;
    ALLOW / REJECT → `ALREADY_DECIDED` error, no write. Unknown id →
    `DECISION_NOT_FOUND`.
  - Approve: re-read the issue, verify the field is STILL empty
    (else `ALREADY_ESTIMATED`, no write); write points via asApp;
    `updateForecast` visibility → `VISIBLE`; append a NEW GateDecision
    record (`ALLOW`, reasons `[...original.reasons, 'HUMAN_APPROVAL']`)
    — append, never overwrite: the original gate verdict stays in the
    audit trail. The approval record id uses gate()'s content-addressed
    scheme (sha256 of `forecastId|decision|reasons|confidence|wilsonLow`,
    first 16 hex, `gd-` prefix) with the new decision/reasons, so it
    can never collide with the gate record; a test pins the scheme
    equal to gate()'s for identical inputs.
  - Reject: append a NEW record (`REJECT`, reasons
    `[...original.reasons, 'HUMAN_REJECTION']`); no write; the forecast
    stays PENDING/HIDDEN and can still resolve through the normal
    shadow loop if a human later writes an estimate.
  - `GateDecisionStore` gains `getDecision(id)` (KVS `entity.get(id)`;
    both stores) — listing 100 rows to find one id is not a real lookup.
- AUTONOMOUS write path = P4a's ALLOW branch (D-P4-2). No separate
  trigger: the write happens at propose time when the gate allows it.
  "Demo AUTONOMOUS via the trigger path" (P2 plan §6) is read as: the
  autonomous write is exercised through the live trigger/resolution
  loop's data (a forecast written by ALLOW later resolves like any
  other), NOT as a Rovo chat demo.
- UI: pending decision cards gain Approve / Reject buttons
  (`renderApprovals` / `decisionCard`); decided cards gain none.
  `main.ts` wires the buttons to `invoke('decideApproval', …)` and
  reloads the tab. Render tests cover buttons; resolver/handler tests
  cover the write logic with fakes (P3 pattern: `render.ts` pure, DOM
  wiring untested).
- Tests T-104–T-110 (provisional): approve happy path (write + VISIBLE
  + new ALLOW record, original HOLD intact); reject (no write + REJECT
  record); already-decided → error; unknown id → error; field no
  longer empty → no write; `getDecision` round-trip; buttons render
  only on pending cards.
- `approvalRate` (§5.4, informational signal) is NOT computed in P4 —
  no license field exists for it and the task scope does not ask for
  it. Recorded as deferred.

## P4c — Backtest per-ticket table (new resolver field)

- `BacktestData` gains `tickets: BacktestTicket[]` (one row per
  REPLAYED ticket: `{issueKey, points, confidence, finalPoints, hit,
  brier, naivePoints}`) and `skippedIssues: {key, reason}[]`.
- `runBacktest` gains additive `skippedIssues` in its result (the
  three skip paths already log a reason; collect it instead of only
  logging). `BacktestResult` stays `{replayed, skipped, …}` — additive
  only, T-58 goldens unaffected.
- `getBacktestData` maps the collected replay rows (already in hand)
  to tickets; `computeBacktestMetrics` unchanged.
- UI: the Backtest tab replaces the honest "no per-ticket rows" note
  with a real table (issueKey, points, confidence, final, hit, brier,
  naive) + a skipped list with reasons. The SAMPLE banner stays.
- T-81 (exact resolver contracts) is UPDATED — the contract is
  intentionally extended, not silently drifted. The P3 test that
  asserted "no fabricated per-ticket rows" is updated to assert the
  real rows render from the payload.
- Tests T-111–T-116 (provisional): tickets shape + values from SAMPLE
  (8 replayed, values match the fixture finals); skippedIssues carries
  SAMPLE-1 + reason; metrics unchanged (T-75 goldens); UI table
  renders rows; T-81 updated contract.

## P4d — 14-day re-promotion block test

- `evaluateLicense` ALREADY enforces the rule (`COOLDOWN_14D`,
  `passesNoDemotionWindow`, 1,209,600,000 ms, `>=` on the boundary).
  Unit coverage EXISTS: T-23 (policy validation) + "allows promotion
  exactly 14 days after a demotion" + "blocks promotion one second
  short of 14 days" + COOLDOWN_14D assertions (licensing.test.ts).
- P4d adds the missing layer: an END-TO-END test through
  `resolveDoneIssue` with a seeded demoted ASSISTED license —
  evidence otherwise passing AUTONOMOUS, demotion 13 days ago → stays
  ASSISTED with reason `COOLDOWN_14D` (and the License row is written
  with that reason); demotion exactly 14 days ago → promotes to
  AUTONOMOUS. Exact gaps to be confirmed by a coverage audit before
  writing (subagent: `out/_meta/p4d-coverage-audit.md`).
- Tests T-117–T-118 (provisional).

## Live verification (P4) — order matters

1. Deploy P4 as v2.11.0 (development) after CI green.
2. Smoke `check=dashboard-data`: `approvals.decisions` still `[]`
   (no live propose yet — honest), `backtest.tickets` present (8 rows,
   SAMPLE), `licenses` unchanged (SHADOW n=2 nLive=1, T-20 intact).
3. Parent runs a browser task: fresh realistic issue TD-5 (Tally Dev)
   → Rovo propose → Confirm. Then smoke `check=dashboard-data`:
   decisions now contains the HOLD (`LICENSE_LEVEL`, SHADOW) and the
   License row is UNCHANGED (n=2 — a PENDING forecast does not move
   the license; only resolution does). This is the live PASS for P4a.
4. Live approve: temporary smoke case `check=approve&decisionId=…`
   calling the SAME `decideApproval` handler as the resolver (added
   for verification, REMOVED in P5 with all of smoke). Verify: estimate
   written on TD-5 (field confirmed), forecast VISIBLE, new ALLOW
   record with `HUMAN_APPROVAL` in reasons. This is the live PASS
   for the ASSISTED path. TD-5 is then moved Done to let it resolve
   normally (or left PENDING — coordinator decides; a resolve would
   move n 2 → 3, see below).
5. T-20-real MUST stay intact through all of this: License SHADOW n=2
   nLive=1 reason `'need 18 more'` brier 0.0925 hitRate 1. Any live
   step that would resolve a forecast and move n must be approved by
   the parent first. A TD-5 resolution (n=3) is a DELIBERATE, recorded
   decision, not an accident — and if it happens, the T-20 criteria
   in the final report are re-baselined with the new numbers, never
   silently kept.
6. AUTONOMOUS live path: UNVERIFIED-live BY DESIGN. ALLOW needs an
   AUTONOMOUS license (15 live resolutions); manufacturing one live
   would disturb T-20. Verified by unit/integration tests with
   live-shaped data + the live ASSISTED path above. The live
   AUTONOMOUS demo is deferred to the demo phase (fresh site install
   or approved 15-resolution run) — see P5 demo hygiene.

## P5 (after P4 is live-verified)

- (e) Remove smoke webtrigger + handler + `SMOKE_TOKEN` (unset the
  variable in development AFTER the last live verification). KEEP the
  `smoke` KVS entity — it stores trigger markers written by
  `onIssueUpdated` (production flow), not by the harness. Remove
  T-83/T-83b (they test the removed handler) and any smoke import.
- (f) Token rotation: BLOCKED (needs a browser / Tuan; do NOT ask
  Tuan for a token). Token "muse-forge-2026-12-01" valid to 8 Dec;
  reminder cron fires 6 Dec. Record exact steps needed in the report.
- (g) `check-manifest` green (part of CI), README refresh, Devpost
  text, demo video script ≤3 min (recording needs a browser — deliver
  script + record instructions). `rovo:mcp`: brief §6 via P2 report
  says REMOVE the module since S6 failed — separate flagged commit at
  the end of P5 so it is trivially revertible; call it out in the
  final report.
- (h) Demo hygiene: reset demo KVS and/or realistic issues; P0 rows
  never count in demo numbers (T-20 row is live evidence, not demo
  data — the demo uses its own reset or a fresh site).

## Lebrel (DeepSeek) plan

- Code is Muse-written ($0). ONE adversarial review call of the P4
  write paths (P4a+P4b, +P4c contract) AFTER implementation, before
  deploy — same pattern as P2's trigger-flow review. Fix verified
  findings only; log model + est. tokens + cost to
  `~/workspace/lebrel-burn/out/_meta/budget.csv` (stream
  `earned-p4-p5`). HARD STOP 3 Dec 22:00 WIB. Max 4 concurrent
  Lebrel subagents; after a 429, STOP that task's Lebrel calls.
- Optional small call: Devpost text draft (P5) — only if time remains
  before the hard stop.

## Commit sequence (local only, no push)

- `p4: plan — gate writer + write paths + per-ticket + 14-day (docs only)`
- `p4: gate writer in actionPropose + tests T-97–T-103`
- `p4: approve-to-write resolver + handler + UI buttons + tests T-104–T-110`
- `p4: backtest tickets field + runner skippedIssues + UI table + tests T-111–T-116`
- `p4: 14-day re-promotion block end-to-end test T-117–T-118`
- `p4: Lebrel adversarial review fixes — <bukti>`
- `p4: deploy v2.11.0 + live verification — <bukti>`
- P5 commits follow the same `p5: …` shape.
