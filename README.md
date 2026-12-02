# earned

EARNED — autonomy licence for AI agents on Jira (Codegeist 2026)

AI agents keep promising estimates. Nobody ever grades the promise.
EARNED turns autonomy into something an agent *earns*: every forecast is
recorded in shadow, locked to an outcome contract before it is accepted,
scored (Brier / Wilson / BSS) against a naive baseline, and only then
promotes the agent from SHADOW → ASSISTED → AUTONOMOUS. A gate holds any
action whose claim outruns its proven record.

- Category: Apps for Software Teams (Codegeist 2026)
- Bonuses attempted: Best Agents (Rovo). Best app with Atlassian MCP — CUT (S6 failed; module removed in P5)
- Stack: Forge (Jira), TypeScript, Custom UI, Rovo agent + actions

## Status

P0 (smoke test S1–S7) — COMPLETE: S1–S5 + S7 PASS live in
development; S6 CUT (MCP bonus — OAuth code exchange failed 3x,
`authorization_code is invalid`). CI green (local + GitHub Actions
run #18). See `docs/p0-smoke-report.md` for the per-gate evidence log
and `docs/p0-freeze.md` for the frozen interfaces (baseline
`22ad425`, GitHub `e264c8c`).

P1 (pure-TypeScript core) — IMPLEMENTED: Fibonacci scale helpers,
canonical contract lock, scoring (Brier / Wilson / BSS / ECE /
Spearman), licensing engine (`evaluateLicense`, `computeEvidence`),
autonomy gate (`gate`, deterministic holdout), snapshot replay +
leakage tests, kNN and naive-median estimators. All pure TypeScript,
no Forge imports; 172 tests green (105 P1 + 33 R-P1-1: T-01–T-18b,
T-22, T-23 in licensing, T-19/T-19b/T-20 in the license writer). See
`docs/p1-build-log.md` for the per-commit evidence trail.

R-P1-1 — MERGED (owner decision 1 Dec 2026): `lastDemotionAt` and
`reason` stored on the License row; 14-day re-promotion cooldown
enforced inside `evaluateLicense` (1,209,600,000 ms, `>=` on the
boundary).

P2 (wiring + live verification) — LIVE-VERIFIED 1 Dec 2026, deploy
v2.8.0, CI 180/180. T-20-real GREEN (1 Dec 22:16 WIB, verified from
`forge logs` + curl smoke): fresh issue TD-4 → Rovo proposed 3 story
points (confidence 0.65) → Confirm → estimate written → issue moved
Done → resolution ran → License row written: SHADOW, n=2, nLive=1,
reason `need 18 more`, Brier 0.0925, hitRate 1, `lastDemotionAt`
ABSENT (never null). Three live bugs found during S4 verification
(trigger deps guard, lowercase `done` status key, P0 rows
resolved-but-uncounted + `naiveHitRate` NaN) were fixed and covered
by new tests T-61–T-68, each verified FAIL before the fix. Full
evidence: `docs/p2-live-verification-report.md`.

P3 (dashboard) — BUILT, data layer LIVE-VERIFIED, rendered UI
UNVERIFIED-live. Deploy v2.10.0, CI 214/214. Four tabs (Licenses,
Backtest, Approvals, Reality Check) with a real esbuild bundle and
`@forge/bridge` 7.4.0. Live smoke `check=dashboard-data` (2 Dec
~00:40 WIB) returned live data for all four resolvers: Licenses shows
the same SHADOW row as T-20 (n=2, nLive=1, `need 18 more`, Brier
0.0925, hitRate 1); Backtest is SAMPLE data (nTotal 8, hitRate 0.75,
naiveHitRate 0.875, Brier 0.1925625, BSS −0.027, ECE 0.16875,
replayed 8, skipped 1 — matches test T-75 exactly, and is labelled
SAMPLE in the UI); Approvals was honestly empty then (decisions `[]`
— no gate writer existed yet, that is P4); Reality Check is enabled
with spearman null, n=1 (only TD-4 counts as a live resolved forecast;
TD-2 is a P0 row and is excluded by design). **The rendered dashboard
UI itself has NOT been verified live** — no browser check has yet
confirmed the four tabs render in Jira. Do not claim otherwise.
Evidence: `docs/p3-build-log.md` Step 6.

P4 (gate writer + write paths + per-ticket backtest + 14-day test) —
DONE, deploy v2.11.0, CI 240/240 (tests T-97–T-124). Gate-decision
writer in `actionPropose` (SHADOW records, ASSISTED/AUTONOMOUS hold
for approval, AUTONOMOUS writes on gate ALLOW); approve-to-write
(`decideApproval` resolver + dashboard Approve/Reject buttons);
per-ticket backtest table + skip reasons; end-to-end 14-day
re-promotion block tests (T-117–T-118). Two Lebrel adversarial review
rounds on the write paths (verdicts REJECT then REJECT) — all real
findings fixed with regression tests (capped sibling lookup →
per-forecast lookup, record-before-VISIBLE + already-written recovery,
strict numeric confirm); remaining review notes refuted with evidence
in `docs/p4-build-log.md`. Data layer LIVE-VERIFIED 2 Dec (deploy
v2.11.0): License row unchanged (T-20 intact), backtest `tickets[]`
8 rows live, Approvals still `[]` before any propose. The live
approve path (new issue TD-5 + Rovo propose + Approve click) and the
rendered UI are still UNVERIFIED-live — they need a browser session
with Tuan signed in. The live AUTONOMOUS write path is
UNVERIFIED-live BY DESIGN (needs 15 live resolutions; manufacturing
one would disturb T-20) and is verified by tests with live-shaped
data plus the live ASSISTED path. Evidence:
`docs/p4-build-log.md`.

P5 (submission) — IN PROGRESS: `rovo:mcp` module REMOVED (S6 failed
— see P0; commit `38860b9`); `smoke` webtrigger + handler +
`SMOKE_TOKEN` REMOVED (commit `db57495`, deploy v2.12.0 — the old
smoke URL now returns HTTP 424, no app payload; the `smoke` KVS
entity stays, production still writes trigger markers into it);
README refresh (this file); Devpost text
(`docs/p5-devpost-draft.md`); demo video script (≤3 min) +
recording instructions. Still to do: rotate the Atlassian API token
("muse-forge-2026-12-01", valid to 8 Dec 2026 — BLOCKED, needs
browser/Tuan; see the final report), record the demo video. Demo
sites: one-atlas-gyfi (aceharival) + one-atlas-fytu (achrival007).

Bonuses: Best Agents (Rovo) — attempted. Best app with Atlassian MCP
— CUT (S6 failed; module removed in P5).

## Repo layout

- `manifest.yml` — Forge modules (dashboard, trigger, actions, `rovo:agent`)
- `src/core/` — pure domain code, no `@forge/*` imports (scoring, contract, gate, snapshot)
- `src/adapters/` — Jira + storage wrappers
- `src/handlers/` — Forge function handlers (see `src/index.ts` for the wiring)
- `prompts/estimator.md` — the Rovo agent prompt
- `static/dashboard/` — Custom UI dashboard (minimal skeleton in P0)
- `fixtures/` — sample data, always labelled SAMPLE (`sample-project`; the SAMPLE backtest fixture lives in `src/adapters/datasource/`)

## Development

```bash
npm install
npm run ci          # typecheck + lint + test + UI build check
forge deploy --environment development
forge install --product jira --site <site>.atlassian.net --environment development
forge tunnel        # local debug
forge logs          # runtime logs
```

No egress by default. No external LLM is called by the app; the Rovo agent
uses Atlassian's own model. All cost figures for the build itself are tracked
in the Lebrel burn budget (stream `earned-p0`).
