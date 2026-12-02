# EARNED — build status

**Internal record, not product copy.** This section used to live in
`README.md`; it moved here on 2 Dec 2026 (Claude review fixes) so the
README stays product-only for judges. The 2 Dec ~02:30 snapshot of the
section is preserved in git history (`README.md` at local commit
`e6c6218`).

**Current (2 Dec 2026, ~11:00 WIB):** `npm run ci` green, **247/247
tests** (two smoke tests, T-83/T-83b, went away with the smoke-harness
removal in P5, commit `db57495`; T-92 added for the Licenses table
wrap fix; T-125/T-126 added for the polish round; T-127–T-132 added
for the stage-1 promotion demo fixture). Latest deploy:
**v2.17.0** (promotion demo fixture: ~25-ticket SAMPLE backtest
showing a genuine SHADOW → ASSISTED promotion). Remote GitHub
`main` is `25ac5930` (Licenses value-break fix, 2 Dec ~10:44 WIB) — local
HEAD is ahead with the promotion fixture; see the sync record adjacent
to the repo.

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
VERIFIED-live 2 Dec 10:04 (data), styling VERIFIED-live 2 Dec 10:26
(screenshots), re-verified live by Tuan 2 Dec 10:31 (Licenses,
Backtest, Approvals, Reality Check; Approve/Reject buttons not yet
seen live). Deploy v2.15.0, CI 241/241. Four tabs (Licenses, Backtest, Approvals, Reality Check)
with a real esbuild bundle and `@forge/bridge` 7.4.0. Live smoke
`check=dashboard-data` (2 Dec ~00:40 WIB) returned live data for all
four resolvers: Licenses shows the same SHADOW row as T-20 (n=2,
nLive=1, `need 18 more`, Brier 0.0925, hitRate 1); Backtest is SAMPLE
data (nTotal 8, hitRate 0.75, naiveHitRate 0.875, Brier 0.1925625,
BSS −0.027, ECE 0.16875, replayed 8, skipped 1 — matches test T-75
exactly, and is labelled SAMPLE in the UI); Approvals was honestly
empty then (decisions `[]` — no gate writer existed yet, that is P4);
Reality Check is enabled with spearman null, n=1 (only TD-4 counts as
a live resolved forecast; TD-2 is a P0 row and is excluded by design).
**The rendered dashboard UI was verified live 2 Dec 10:04** —
screenshots show all four tabs rendering with live data. The same
screenshots showed the CSS NOT applied (default serif font, plain tab
buttons, Backtest cards stacked vertically). The fix (CSS moved to
`static/dashboard/style.css`, Licenses date columns split, Spearman
label reworded) deployed as v2.13.0, but its fixed-width table
columns truncated Licenses values with ellipsis; that regression
was fixed in v2.14.0 (table-layout auto, wrapping cells, regression
test T-92). Browser re-capture 2 Dec 10:26 shows the styling applied
on all four tabs and all 12 Licenses values fully readable — styling
PASS written 2 Dec 10:26. Tuan re-verified the dashboard live from
his own screenshot 2 Dec 10:31 (all four tabs; Approve/Reject
buttons not yet seen live) and asked for a polish round: headers
nowrap + table scroll wrapper + Level min-width (mid-word breaks
fixed), tagline kept only in the header, Backtest hit definition
added — deploy v2.15.0. Stage 1 (2 Dec ~11:00 WIB) added a second
SAMPLE backtest fixture (~25 simulated tickets, deploy v2.17.0)
whose replay genuinely promotes SHADOW → ASSISTED — see the
promotion-demo entry in `docs/p3-build-log.md`; it is labelled
SAMPLE/simulated in the UI and never touches live data. Evidence:
`docs/p3-build-log.md`
(styling-fix + truncation-fix + polish entries).

P4 (gate writer + write paths + per-ticket backtest + 14-day test) —
DONE, deploy v2.11.0, CI 240/240 at that deploy (tests T-97–T-124).
Gate-decision writer in `actionPropose` (SHADOW records and holds for
human approval; ASSISTED holds for approval; AUTONOMOUS writes on
gate ALLOW — and a human may always approve a SHADOW_ONLY decision,
which is how the demo writes a SHADOW estimate); approve-to-write
(`decideApproval` resolver + dashboard Approve/Reject buttons);
per-ticket backtest table + skip reasons; the Backtest tab also
carries the SAMPLE promotion demo (stage 1, deploy v2.17.0 — see P3);
end-to-end 14-day
re-promotion block tests (T-117–T-118). Two Lebrel adversarial review
rounds on the write paths (verdicts REJECT then REJECT) — all real
findings fixed with regression tests (capped sibling lookup →
per-forecast lookup, record-before-VISIBLE + already-written recovery,
strict numeric confirm); remaining review notes refuted with evidence
in `docs/p4-build-log.md`. Data layer LIVE-VERIFIED 2 Dec (deploy
v2.11.0): License row unchanged (T-20 intact), backtest `tickets[]`
8 rows live, Approvals still `[]` before any propose. The live
approve path (new issue TD-5 + Rovo propose + Approve click) is still
UNVERIFIED-live — it needs a browser session with Tuan signed in. The
rendered UI is VERIFIED-live 2 Dec 10:04 (data); the styling fix is
VERIFIED-live 2 Dec 10:26 (screenshots, deploy v2.14.0), re-verified
live by Tuan 2 Dec 10:31 (all four tabs; Approve/Reject buttons not
yet seen live). The live AUTONOMOUS write path is
UNVERIFIED-live BY DESIGN (needs 15 live resolutions; manufacturing
one would disturb T-20) and is verified by tests with live-shaped
data plus the live ASSISTED path. Evidence:
`docs/p4-build-log.md`.

P5 (submission) — IN PROGRESS: `rovo:mcp` module REMOVED (S6 failed
— see P0; commit `38860b9`); `smoke` webtrigger + handler +
`SMOKE_TOKEN` REMOVED (commit `db57495`, deploy v2.12.0 — the old
smoke URL now returns HTTP 424, no app payload; the `smoke` KVS
entity stays, production still writes trigger markers into it);
README refresh (product-only; this status section moved here);
Devpost text (`docs/p5-devpost-draft.md`); demo video script (≤3 min)
+ recording instructions. Still to do: rotate the Atlassian API token
("muse-forge-2026-12-01", valid to 8 Dec 2026 — BLOCKED, needs
browser/Tuan; see the final report), record the demo video. Demo
sites: one-atlas-gyfi (aceharival) + one-atlas-fytu (achrival007).

Bonuses: Best Agents (Rovo) — attempted. Best app with Atlassian MCP
— CUT (S6 failed; module removed in P5).
