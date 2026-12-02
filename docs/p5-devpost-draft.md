# EARNED — Devpost / README draft (P5)

**Draft only — NOT submitted.**
Written 2 Dec 2026 from `docs/p2-live-verification-report.md`,
`docs/p3-build-log.md`, `manifest.yml`, `docs/p4-plan.md`, and the
current README. UPDATED 2 Dec ~02:30 WIB: P4 is DONE (deploy v2.11.0,
data layer live-verified — see `docs/p4-build-log.md`), the `rovo:mcp`
module is REMOVED, and the proposed README "Status"
section in §(a) below has been APPLIED to `README.md` with the P4/P5
lines final. UPDATED 2 Dec ~10:00 WIB (Claude review fixes): SHADOW
claim clarified in §(b); test count corrected (`npm run ci` green;
see the 10:35 update below for the current count); README "Status"
section moved to `docs/STATUS.md` (see §(a)).
UPDATED 2 Dec ~10:35 WIB (polish round): rendered UI re-verified live
by Tuan 10:31 (all four tabs); test count 241/241 (T-125 tagline-once,
T-126 hit note); deploy v2.15.0.
UPDATED 2 Dec ~11:00 WIB (stage 1): promotion demo fixture added
(SAMPLE/simulated, Backtest tab — NOT live evidence); test count
247/247 (T-127–T-132); deploy v2.17.0.
Every number below is copied from those sources; anything not traceable
to them is listed in §3 as DO-NOT-USE.

---

## (a) README "Status" section — MOVED to docs/STATUS.md

The README "Status" section proposed here was applied to `README.md`
on 2 Dec ~02:30 WIB. On 2 Dec (Claude review fixes) the build-status
section moved out of the README into `docs/STATUS.md`, so the README
stays product-only for judges. The 02:30 snapshot of that section is
preserved in git history; its
live successor is `docs/STATUS.md`. Do not re-add a status section to
the README.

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
   and records a gate decision. In SHADOW the agent never writes on
   its own; a human may always approve. The licence governs what the
   agent may write without a human. In ASSISTED a write happens only
   after a human approves; in AUTONOMOUS the gate may allow the write
   directly.
3. A Jira trigger watches the issue; when it moves to Done, the
   forecast resolves against the final team value. The hourly sweep
   voids forecasts whose contract expired with no final value.
4. Resolution updates the licence (evidence, Brier, Wilson, hit
   rate vs naive) and the dashboard shows the new state.

The core (scoring, contract, gate, licensing, backtest) is pure
TypeScript with no Forge imports, covered by 247 tests (CI green,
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
- **Rendered dashboard UI verified live in Jira** (browser
  screenshots 2 Dec 10:26, deploy v2.14.0; re-verified live by Tuan
  2 Dec 10:31): all four tabs render with live data and the styling
  applied — sans-serif font, styled tab buttons, Backtest metrics
  in a 5-card grid, Licenses date columns split, Spearman
  label-first. Approve/Reject buttons not yet seen live.
- **Promotion demo (SAMPLE, simulated — NOT live evidence).** The
  Backtest tab carries a second SAMPLE fixture (~25 simulated
  tickets in three interleaved regimes) whose replay genuinely
  promotes SHADOW → ASSISTED through `evaluateLicense` (n=24,
  Wilson low 0.542 vs naive 0.292, BSS 0.295). It demonstrates the
  promotion path a judge can follow; it is not a live license
  change and never touches T-20.
- **Three live bugs found and fixed** during S4 verification
  (trigger dependency guard, a lowercase status key, P0 rows
  resolved-but-uncounted), each covered by a new test verified FAIL
  before the fix.
- **Honest limits, stated plainly:** the live AUTONOMOUS write path
  is unverified by design (it needs 15 live resolutions and
  manufacturing one would disturb the evidence above); the backtest
  shown is SAMPLE fixture data, labelled as such; the MCP bonus was
  cut after the OAuth code exchange failed three times.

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
  Smoke harness removal is DONE (deploy v2.12.0).
  P4 is done (gate writer, approve-to-write, AUTONOMOUS write
  path, per-ticket backtest table, 14-day end-to-end test — deploy
  v2.11.0; live approve path still needs a browser
  session: new issue TD-5 + Rovo propose + Approve click).
- After submission: grow the live evidence base toward the 15 live
  resolutions an AUTONOMOUS licence requires, and let the Reality
  Check tab (rank correlation between confidence and correctness)
  accumulate enough resolved forecasts to say something real.

---

## (c) Claims I could NOT verify from the repo — DO-NOT-USE until verified

1. **Any P4 behaviour as live.** The gate writer, `decideApproval`,
   ASSISTED write, AUTONOMOUS write, per-ticket backtest table and
   the 14-day end-to-end test are BUILT (deploy v2.11.0)
   and the data layer is live-verified (backtest `tickets[]` 8 rows
   live; License row unchanged). What is NOT live-verified: the
   approve click on a real issue (needs TD-5 + browser session) and
   the rendered UI. DO NOT describe the approve click as verified
   until it runs live.
2. **Live AUTONOMOUS write.** Unverified by design (needs 15 live
   resolutions; manufacturing one would disturb T-20). DO NOT claim
   an agent has ever written an estimate autonomously.
3. **Backtest numbers as live evidence.** The backtest figures
   (nTotal 8, hitRate 0.75, naiveHitRate 0.875, Brier 0.1925625,
   BSS −0.027) are SAMPLE fixture data. DO NOT present them as the
   agent's real performance.
4. **MCP / "Best app with Atlassian MCP".** S6 failed (OAuth code
   exchange failed 3×); the `rovo:mcp` module was REMOVED in P5.
   DO NOT claim the MCP bonus.
5. **Any user count, adoption, prize, or production deployment.**
   Nothing in the repo evidences users, teams, or a production
   install. The two demo sites are development installs. DO NOT
   invent them.
6. **Test count at submission time.** Re-checked 2 Dec ~11:00 WIB:
   CI is 247/247 — two smoke tests (T-83/T-83b) went away with the
   smoke-harness removal in P5; T-92 added for the Licenses table
   wrap fix; T-125/T-126 added for the polish round (tagline-once,
   Backtest hit note); T-127–T-132 added for the stage-1 promotion
   demo fixture (T-127–T-130 data, T-131–T-132 render; T-81
   contract updated for the new promotion field). Re-check
   `npm run ci` output before submitting and update the number if
   P5 changes add tests.
7. **Remote GitHub state.** At drafting, the remote had not yet
   received P3.
   UPDATE 2 Dec ~02:30 WIB: P4 done + MCP removed; remote still at
   the P2 state — P3/P4/P5 NOT pushed (parent pushes via browser).
   UPDATE 2 Dec ~10:00 WIB: remote now has the P3+P4+P5 snapshot
   push (2 Dec ~09:29 WIB, plus two deletions for the removed smoke
   files). The SHADOW/test-count fixes in this draft are committed
   locally; the sync record adjacent to the repo holds the current
   pushed head. DO NOT link to GitHub as the source of P2/P3/P4
   work until a push is verified.
   UPDATE 2 Dec ~10:24 WIB: remote now also has the dashboard
   styling fixes (deploys v2.13.0 + v2.14.0, CI 239/239).
   UPDATE 2 Dec ~10:35 WIB: remote now also has the polish round
   (deploy v2.15.0, CI 241/241).
   UPDATE 2 Dec ~11:00 WIB: remote now also has the Licenses
   value-break fix (deploy v2.16.0, CI 241/241) and the stage-1
   promotion demo fixture (deploy v2.17.0, CI 247/247).
8. **Token validity at submission time.** The Atlassian API token
   "muse-forge-2026-12-01" is valid to 8 Dec 2026 and rotation is a
   P5 step. DO NOT claim the deployment is maintained past that
   date until rotation is done.
9. **Video/screenshots.** Dashboard screenshots exist (captured
    from the live app 2 Dec 10:26, deploy v2.14.0). The demo video
    does not exist yet. DO NOT reference a demo video until it is
    recorded from the live app (another worker owns the video
    script).
