# EARNED — Devpost / README draft (P5)

**Draft only — NOT submitted.**
Written 2 Dec 2026 from `docs/p2-live-verification-report.md`,
`docs/p3-build-log.md`, `manifest.yml`, `docs/p4-plan.md`, and the
current README. UPDATED 2 Dec ~02:30 WIB: P4 is DONE (deploy v2.11.0,
CI 240/240, data layer live-verified — see `docs/p4-build-log.md`),
the `rovo:mcp` module is REMOVED (commit `38860b9`), and the
proposed README "Status" section in §(a) below has been APPLIED to
`README.md` with the P4/P5 lines final. Every number below is copied
from those sources; anything not traceable to them is listed in §3 as
DO-NOT-USE.

---

## (a) Proposed updated README.md "Status" section

Replace the current "Status" section (which stops at P1 and still
lists the MCP bonus as attempted) with the text below. APPLIED 2 Dec
~02:30 WIB to `README.md` (P4/P5 lines final as of deploy v2.11.0,
CI 240/240).

```markdown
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
— no gate writer existed yet, that is P4); Reality Check is enabled with
spearman null, n=1 (only TD-4 counts as a live resolved forecast;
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
```

---

## (b) Devpost submission text

### Tagline (≤ 1 line)

Autonomy licence for AI agents on Jira — estimate story points, earn trust.

*(Copied verbatim from `app.rovo.description` in `manifest.yml`.)*

### Short description

EARNED turns agent autonomy into something an agent earns. Every
estimate an AI agent proposes on a Jira issue is recorded in shadow,
locked to an outcome contract before it is accepted, and scored
(Brier / Wilson / BSS) against a naive baseline. Only a proven record
promotes the agent from SHADOW → ASSISTED → AUTONOMOUS — and a gate
holds any action whose claim outruns its proven record.

### What it does

- **Shadow recording.** A Rovo agent ("EARNED Estimator") proposes
  story points with a stated confidence on a Jira issue. The forecast
  is recorded before any estimate is written to the issue, so the
  promise exists before the outcome does.
- **Outcome contract.** Each forecast is locked to a canonical
  contract (Fibonacci scale, tolerance, resolution source, TTL) with
  a content hash, so the terms of the bet cannot drift after the
  fact.
- **Scoring against a naive baseline.** Resolved forecasts are scored
  with Brier score, Wilson lower bound, Brier Skill Score, ECE and
  Spearman, and compared with a naive-median estimator — so "better
  than guessing" is measured, not asserted.
- **A licence that is earned.** The licensing engine promotes the
  agent SHADOW → ASSISTED → AUTONOMOUS only on evidence, demotes on
  poor calibration, and blocks re-promotion for 14 days after a
  demotion.
- **A gate that holds overclaims.** Before any write, the autonomy
  gate compares the agent's claimed confidence with its proven hit
  rate; a claim that outruns the record is held for human approval
  instead of being written.
- **A dashboard that shows the record.** Four tabs — Licenses,
  Backtest, Approvals, Reality Check — show the licence, the
  backtest, pending approvals, and whether confidence actually
  correlates with being right. Sample data is labelled SAMPLE; live
  data is labelled live.

### How it works

1. A developer asks the Rovo agent to estimate a Jira issue; the
   agent proposes story points (1, 2, 3, 5, 8, 13, 21) with a
   confidence 0–1 and a short rationale.
2. The forecast is locked to its contract and saved PENDING and
   HIDDEN. The gate evaluates it against the agent's stored licence
   and records a gate decision. In SHADOW the estimate is never
   written to the issue; in ASSISTED it is written only after a
   human approves; in AUTONOMOUS the gate may allow the write
   directly.
3. A Jira trigger watches the issue; when it moves to Done, the
   forecast resolves against the final team value. The hourly sweep
   voids forecasts whose contract expired with no final value.
4. Resolution updates the licence (evidence, Brier, Wilson, hit
   rate vs naive) and the dashboard shows the new state.

The core (scoring, contract, gate, licensing, backtest) is pure
TypeScript with no Forge imports, covered by 240 tests (CI green,
typecheck + lint + test + UI build + manifest check). The app runs
on Forge (Jira) with a Custom UI dashboard; the Rovo agent uses
Atlassian's own model — no external LLM is called by the app.

### Live evidence (what we actually verified)

- **T-20-real, 1 Dec 2026, 22:16 WIB — GREEN.** A fresh issue (TD-4)
  went through the whole loop live: Rovo proposed 3 points at
  confidence 0.65, the estimate was written, the issue was moved
  Done, resolution ran, and the Licence row was written: SHADOW, n=2,
  nLive=1, reason `need 18 more`, Brier 0.0925, hitRate 1,
  `lastDemotionAt` absent. Verified from Forge logs and curl smoke
  checks.
- **S1–S5 and S7 PASS live** in development (Rovo chat + Confirm,
  changelog/JQL, write via `asApp`, KVS performance, tenant
  isolation across two demo sites).
- **Dashboard data layer verified live** (2 Dec ~00:40 WIB, deploy
  v2.10.0): the smoke check returned live licence, backtest,
  approvals and reality-check data for all four resolvers.
- **Three live bugs found and fixed** during S4 verification
  (trigger dependency guard, a lowercase status key, P0 rows
  resolved-but-uncounted), each covered by a new test verified FAIL
  before the fix.
- **Honest limits, stated plainly:** the rendered dashboard UI has
  not yet been verified live in a browser (the data layer has); the
  live AUTONOMOUS write path is unverified by design (it needs 15
  live resolutions and manufacturing one would disturb the evidence
  above); the backtest shown is SAMPLE fixture data, labelled as
  such; the MCP bonus was cut after the OAuth code exchange failed
  three times.

### Challenges

- **Proving the loop end to end, not just unit-testing it.** The
  pure core was green early, but the live S4 path surfaced three
  real bugs that no unit test had caught — a trigger that never ran
  its dependency, a status key in the wrong case, and P0 rows that
  resolved without ever being counted. Each one only showed up in
  Forge logs and live smoke checks, and each got a regression test
  proven to fail before the fix.
- **Keeping the evidence honest.** The temptation at every step was
  to count fixture data as live data. The rules we held: a PASS
  needs proof or it is UNVERIFIED; P0 smoke rows never count in
  licence numbers; the backtest tab is labelled SAMPLE; a licence
  row that would move (n=2 → 3) needs an explicit, recorded
  decision first.
- **Forge's own edges.** KVS entity queries require an index, which
  the dashboard only discovered live (fixed with an index-creating
  fallback); deploys stall on non-TTY analytics and reindexing
  prompts; the MCP OAuth code exchange failed three times and the
  bonus was cut rather than faked.

### What's next

- Finish P5: rotate the API token (blocked — needs browser/Tuan)
  and record the demo video (script in `docs/p5-video-script.md`).
  Smoke harness removal is DONE (commit `db57495`, deploy v2.12.0).
  P4 is done (gate writer, approve-to-write, AUTONOMOUS write
  path, per-ticket backtest table, 14-day end-to-end test — deploy
  v2.11.0, CI 240/240; live approve path still needs a browser
  session: new issue TD-5 + Rovo propose + Approve click).
- After submission: grow the live evidence base toward the 15 live
  resolutions an AUTONOMOUS licence requires, and let the Reality
  Check tab (rank correlation between confidence and correctness)
  accumulate enough resolved forecasts to say something real.

---

## (c) Claims I could NOT verify from the repo — DO-NOT-USE until verified

1. **Rendered dashboard UI works in Jira.** The data layer is
   verified live (P3 Step 6), but no browser check has confirmed
   the four tabs render, switch, and show the right rows. DO NOT
   claim "the dashboard works" or show screenshots until the
   browser check runs. (Owner sign-in required.)
2. **Any P4 behaviour as live.** The gate writer, `decideApproval`,
   ASSISTED write, AUTONOMOUS write, per-ticket backtest table and
   the 14-day end-to-end test are BUILT (deploy v2.11.0, CI 240/240)
   and the data layer is live-verified (backtest `tickets[]` 8 rows
   live; License row unchanged). What is NOT live-verified: the
   approve click on a real issue (needs TD-5 + browser session) and
   the rendered UI. DO NOT describe the approve click as verified
   until it runs live.
3. **Live AUTONOMOUS write.** Unverified by design (needs 15 live
   resolutions; manufacturing one would disturb T-20). DO NOT claim
   an agent has ever written an estimate autonomously.
4. **Backtest numbers as live evidence.** The backtest figures
   (nTotal 8, hitRate 0.75, naiveHitRate 0.875, Brier 0.1925625,
   BSS −0.027) are SAMPLE fixture data. DO NOT present them as the
   agent's real performance.
5. **MCP / "Best app with Atlassian MCP".** S6 failed (OAuth code
   exchange failed 3×); the `rovo:mcp` module was REMOVED in P5
   (commit `38860b9`). DO NOT claim the MCP bonus.
6. **Any user count, adoption, prize, or production deployment.**
   Nothing in the repo evidences users, teams, or a production
   install. The two demo sites are development installs. DO NOT
   invent them.
7. **"240 tests" as the current count at submission time.** True
   now (CI 240/240, v2.11.0); re-check `npm run ci` output before
   submitting and update the number if P5 changes add tests.
8. **Remote GitHub state.** At drafting, local HEAD is `aab340c`
   and the remote was last verified at `c6a8797` (P3 not pushed).
   UPDATE 2 Dec ~02:30 WIB: local HEAD is now `38860b9` (P4 done +
   MCP removed); remote still `c6a8797` — P3/P4/P5 NOT pushed
   (parent pushes via browser). DO NOT link to GitHub as the source
   of P2/P3/P4 work until a push is verified.
9. **Token validity at submission time.** The Atlassian API token
   "muse-forge-2026-12-01" is valid to 8 Dec 2026 and rotation is a
   P5 step. DO NOT claim the deployment is maintained past that
   date until rotation is done.
10. **Video/screenshots.** None exist yet. DO NOT reference a demo
    video or dashboard screenshots until they are recorded from the
    live app (another worker owns the video script).
