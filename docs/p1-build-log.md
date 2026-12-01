# EARNED P1 — Build Log

**P1 scope:** pure-TypeScript core (blueprint §17): `fibonacci`, `brier`,
`wilson`, `lock`, `evaluate`, `gate`, `snapshot` + leakage tests, `knn`,
`naive`. No Atlassian API, no manifest change, no deploy.

**Baseline:** P0 freeze commit `9086f8a` (docs-only) on `12d1978` on code
baseline `22ad425`; GitHub `main` HEAD `e264c8c`; CI green (GitHub run #18).

**Rules for this log (Owner order: "Pertahankan seluruh bukti dan jejak
perubahan"):**
- Small commits, one logical change each, message `p1: <what> — <evidence>`.
- NEVER amend, rebase, squash, or force-push. NEVER delete the freeze doc,
  the smoke report, or any evidence file.
- This log is append-only: entries are added, never rewritten. Each entry
  records the commit SHA, what changed, why, test result, CI result.
- `docs/p0-freeze.md` is NOT modified except through the §8 reopen
  procedure (proposal first, Owner approval, then change).
- No push to GitHub (parent publishes via browser after verification), no
  Forge deploy, no manifest/handler change.

## Design decisions (recorded before coding)

### D-P1-1 — Canonical contract hash (resolves F1)
Three definitions existed: ad-hoc per-call hash in `actions.ts` (includes
`createdAt` + `issueKey`, so every forecast gets a unique hash), the
`OutcomeContract` type, and blueprint §3.3/§7 (sha256 of canonical JSON of
the definitional body).
**Canonical choice:** `sha256(canonicalJson({categoryId, version, scale,
tolerance, resolution, finalValueSource, ttlDays, requireEmptyFieldAtLock}))`
— all definitional fields, EXCLUDING `createdAt`/`lockedAt` and
`forecastId`. Implemented in `src/core/contract/hash.ts` +
`src/core/contract/lock.ts`. The hash is the stable contract id: two
forecasts under the same category config share one contract hash (that is
the point of a contract — the standard is the same for every forecast under
it). `OutcomeContract.hash` = this id; `createdAt` = lock time (not part
of the hash). The frozen `OutcomeContract` type stores the hash, not the
full body — P2 must persist the body alongside the hash (blueprint §6
`contract` entity) so an audit can reconstruct what was locked.
**What stays divergent:** `actions.ts` still computes its own per-call
hash (frozen handler, P1 must not touch it). P2 rewires `proposeEstimate`
to call `lockContract`; until then the live call site uses the old hash.
Recorded here, not silently fixed.

### D-P1-2 — evaluateLicense keeps the frozen signature (resolves F11)
Blueprint §7 returns `{level, status, evidence, reason}` from
`{current: Level; resolved: ResolvedForecast[]; policy: Policy; now: Date}`.
The frozen P0 signature is `evaluateLicense(input: EvaluateInput): License`
with `EvaluateInput {current: License; resolved: unknown; policy: unknown;
now: Date}`. **Decision: keep the frozen signature exactly** (no §8 reopen
needed for P1). The blueprint logic is implemented inside it; the level
transition + evidence numbers are carried by the frozen `License` shape
(`level`, `n`, `nLive`, `hitRate`, `wilsonLow`, `brier`, `bss`,
`naiveHit`, `updatedAt`). The blueprint `status`/`reason` have no field in
the frozen `License` — the outcome is derivable from (old level, new
level, n): promotion = level up, demotion = level down, NEE = stays SHADOW
with n < minForAssisted. A §8 reopen to add optional `status`/`reason`
fields is proposed below (ergonomic, not blocking).

### D-P1-3 — 14-day no-demotion rule: gap + reopen proposal (see §8 proposals)
Blueprint §3.6 requires "tanpa demosi 14 hari terakhir" for AUTONOMOUS.
The frozen `EvaluateInput` carries no demotion history and the frozen
`License` has no `lastDemotionAt` field, so `evaluateLicense` **cannot**
verify this rule from its inputs. **Decision:** implement the three
checkable AUTONOMOUS conditions (n_live, Wilson vs naive+margin, BSS) and
provide an exported, tested helper
`passesNoDemotionWindow(lastDemotionAt, now, days)` for the caller; the
gap is filed as a §8 reopen proposal (additive optional
`lastDemotionAt?: string` to `License`). Until the reopen is approved, P2
MUST check LicenseEvent history for a demotion within 14 days before
treating an AUTONOMOUS promotion as valid. `evaluateLicense` never
promotes to AUTONOMOUS on stale evidence — it promotes only on the
checkable conditions, and the missing check is documented here, not hidden.

### D-P1-4 — Mode 'shadow' means live-shadow (resolves part of F14)
P0 `Mode = 'shadow' | 'backtest' | 'live'`; blueprint §6 says `'live' |
'backtest' | 'fixture'`. Blueprint §3.6 calls the AUTONOMOUS-qualifying set
"live-shadow" (live forecasts in shadow). **Decision:** in
`evaluateLicense`, live = `mode === 'live' || mode === 'shadow'`
(both are live-origin forecasts); `backtest` is never live. Counting (K3)
is by `visibility === 'HIDDEN'` only. P2 should write `mode: 'live'` +
`visibility: 'HIDDEN'` for new live forecasts; the `'shadow'` mode value
stays in the frozen type and is treated as live-origin.

### D-P1-5 — Gate check order = blueprint §3.8, first match wins
`LICENSE_LEVEL` → `HOLDOUT` → `ALREADY_ESTIMATED` → `LOW_CONFIDENCE` →
`OVERCLAIM` → `ALLOW`. One reason per decision (the blueprint pseudocode
returns on first match). Thresholds come from `defaultPolicy.gate`
(the frozen `gate()` signature has no policy parameter). Holdout is
deterministic: `sha256(issueKey + HOLDOUT_SALT)` → first 8 hex →
mod 100 < holdoutRate*100; salt `earned-holdout-v1` is a P1 constant
(changing it reshuffles holdout assignments — recorded here).
**Amended 2026-12-01 00:11 WIB (Lebrel review):** the hash was originally
`issueKey + ':' + salt`; the separator was dropped so the concatenation
is exactly the spec's `issueKey + salt` (blueprint §3.8) — an independent
audit recomputing from the blueprint gets the same buckets. Goldens
recomputed by hand (node): TEST-5 in, TEST-1 out at rate 0.2; 213/1000
(21.3%) in TEST-1..1000.

### D-P1-6 — Snapshot input shape (frozen signature is `snapshot(issue, t)`)
`issue` is narrowed to `SnapshotIssue`: `{key, fields, changelog?,
comments?, attachments?, issuelinks?, estimateFieldIds?}`. Changelog items
`{field?, fieldId?, fromString?, toString?, created}`. Rules: clone the
issue; replay changelog DESC, reverting fields changed after `t` to
`fromString` (delete if `fromString` is null/undefined); drop `status`,
`resolution`, `resolutiondate` and estimate fields (name pattern
`/estimate|story.?point/i` on the key, plus any key listed in
`estimateFieldIds`); filter comments/attachments/links to `created <= t`;
drop the changelog itself from the output (it contains post-`t` data);
throw if the issue was created after `t`. `t` must parse as a date.

### D-P1-7 — Naive baseline for promotion
Promotion requires a naive baseline: if no resolved forecast carries
`naivePoints`, the Wilson-vs-naive check FAILS (no promotion). Rationale:
the naive predictor (K1) replaced the human baseline as the licence gate;
promoting without a baseline is unearned. P2/P3 must supply `naivePoints`
per forecast (median of the 50 closed issues before the forecast cutoff).
**SUPERSEDED 2026-12-01 00:11 WIB (Lebrel review, finding 3):** the
lenient rule is replaced by fail-closed. `computeEvidence` now THROWS
when any counted (HIDDEN) forecast lacks `naivePoints` — a partial naive
rate (e.g. 3 rows of 40) must never be compared against a 40-row Wilson
bound; the blueprint §3.5 mandates the naive baseline on the SAME set as
the agent evaluation. VISIBLE rows are excluded from counting and need no
`naivePoints`. P2 must supply `naivePoints` for every resolved forecast
(median of the 50 closed issues before the forecast cutoff) and backfill
it for any legacy resolved row before evaluating.

### D-P1-8 — evaluateLicense trusts the stored resolution record
`hit`/`brier` on a `ResolvedForecast` are the resolution record written by
P2 at Done time; `evaluateLicense` does NOT recompute them (the stored hit
used the scale at resolution time — recomputing with a possibly-changed
scale would disagree with the record). The naive hit check uses the
current policy scale (naive predictions are computed at evaluation time).

### D-P1-9 — Demotion compares against the window's own base rate
Blueprint §7 pseudocode demotes when `meanBrier(last10) >= ev.brierRef`
(the set-level reference). That is degenerate when the set rate is 0 or 1
(ref 0 → a perfect agent demotes). **Decision:** compare the last-10
window against the window's OWN base rate (`ref10 = r10·(1−r10)`) and skip
demotion when the window rate is degenerate (`r10 ≤ 0.05` or `≥ 0.95`,
where §3.4 says BSS is n/a). This is the faithful application of §3.4's
n/a rule to the window test, not a silent deviation — recorded here.

## F1–F15 disposition (freeze doc §7 is authoritative for numbering)

Note: freeze doc §2.5 cites the hash divergence as "flag F4" and the
`evaluateLicense` drift as "flag F14"; §7 lists them as F1 and F11. §7
numbering is used here; the §2.5 cites are numbering slips, recorded.

| Flag | Disposition | Reason / where |
|---|---|---|
| F1 contract-hash divergence | ADDRESSED (canonical definition + implementation); call-site migration DEFERRED to P2 | D-P1-1; `lockContract` is canonical; `actions.ts` hash stays until P2 rewires `proposeEstimate` |
| F2 hardcoded "Evidence: 0/20" | DEFERRED to P2 | Frozen handler `actions.ts:109`; fix belongs to the P2 wiring (real evidence from `evaluateLicense`) |
| F3 `actionLicense` counts PENDING as "scored" | DEFERRED to P2 | Frozen handler; fix when `actionLicense` is rewired to `evaluateLicense` evidence |
| F4 KVS row drops domain fields | DEFERRED to P2 | Frozen KVS schema (§2.4); P2 adds entities/fields per blueprint §6 (needs §8 reopen of the schema) |
| F5 hardcoded agent identity | ADDRESSED in core; handler part DEFERRED to P2 | Core takes `agentId`/`agentLabel` as data, never hardcodes; handler hardcoding stays frozen |
| F6 forecast key hyphens vs underscores | DEFERRED to P2 | Frozen handler key format; canonicalisation belongs to ledger/handler layer |
| F7 "by-key" overstatement | ADDRESSED by documentation | Freeze doc §2.4 already states the truth (only `by-agent`, `by-issue`, `by-kind`); smoke report is a P0 record and is NOT edited |
| F8 `build-ui.mjs` is not a build | DEFERRED to P3 | Real dashboard build is P3 scope |
| F9 smoke errors return HTTP 200 | DEFERRED (P2/P5) | Frozen smoke handler; smoke trigger is removed before submission |
| F10 hardcoded issue/project creation | DEFERRED to P2 | Frozen adapter; revisit when the client is extended for real flows |
| F11 `evaluateLicense` signature drift | ADDRESSED by decision | D-P1-2: keep frozen signature, implement blueprint logic inside it |
| F12 version hardcoded `0.1.0-p0` | DEFERRED (minor reopen candidate) | Frozen `src/index.ts`; one-line fix, needs §8 approval — proposed in final report, not implemented here |
| F13 `rovo:mcp` remains despite S6 cut | ADDRESSED by decision: KEEP | No manifest change. S6 revisit (ONE MCP Inspector attempt before day-5 cut-line) has not happened yet; removal is proposed only if Inspector fails identically |
| F14 Mode/Visibility not enforced | ADDRESSED in core; storage part DEFERRED to P2 | D-P1-4: `evaluateLicense` enforces K3 (HIDDEN only) + live/backtest split; `snapshot` drops leakage fields; KVS storage of mode/visibility is F4/P2 |
| F15 README stale + missing configs | ADDRESSED | README status updated to P0-complete; minimal `vitest.config.ts` + `.prettierrc` added per blueprint §9.1 |

## §8 reopen proposals (frozen interfaces that SHOULD change — Owner approval required, NOT implemented here)

### R-P1-1 — Extend `License` (frozen type, `src/core/domain/types.ts`)
- **Exact change (additive, optional fields):** add `status?: 'OK' |
  'NOT_ENOUGH_EVIDENCE'`, `reason?: string`, `lastDemotionAt?: string`
  to `License`.
- **Reason:** (a) `lastDemotionAt` is correctness-critical — without it
  `evaluateLicense` cannot enforce the §3.6 "no demotion in 14 days"
  rule for AUTONOMOUS (D-P1-3). (b) `status`/`reason` are ergonomic —
  they let `evaluateLicense` report its verdict directly instead of the
  caller deriving it from (old level, new level, n).
- **Extension 2026-12-01 00:11 WIB (Lebrel review, finding 17):** the
  `status` field would also let `evaluateLicense` surface
  NOT_ENOUGH_EVIDENCE for ASSISTED/AUTONOMOUS agents whose `n` has
  fallen below the minimum (e.g. after a data purge) — currently only the
  SHADOW case is guarded; a non-SHADOW agent below the minimum holds its
  level with no status signal. No code change in P1; the behaviour is
  recorded here as a known limitation.
- **Effect if approved:** `evaluateLicense` sets all three fields;
  `computeEvidence` unchanged; no handler/manifest change; re-run local CI
  + golden tests (no live gate touches `License` shape until P2 wires it).
- **Status:** PROPOSED, awaiting Owner approval. Not implemented in P1.

## Commit log (append-only)

### 2026-11-30 ~23:50 WIB — `b0fb2de` — p1: fibonacci scale helpers + build log
- **What:** `src/core/domain/fibonacci.ts` (`idx`/`snapToScale`/`isHit`) +
  `tests/fibonacci.test.ts` (5 tests) + `docs/p1-build-log.md` created
  (decisions D-P1-1..D-P1-8, F1–F15 disposition, reopen proposal R-P1-1).
- **Why:** blueprint §17 P1 — Fibonacci scale math is the foundation for
  hit / scoring / licensing.
- **Tests:** vitest 11 passed (5 fibonacci + 6 pre-existing golden).
- **CI:** `npm run ci` exit 0 (typecheck, lint, test, build:ui,
  check-manifest).
- **Note:** first commit failed on missing git identity (fresh VM, no
  global config); set repo-local `user.name "Muse"` /
  `user.email "muse@local"` to match the P0 commits — repo-local only,
  no global change.

### 2026-11-30 ~23:52 WIB — `ab8142e` — p1: canonical contract hash + lockContract
- **What:** `src/core/contract/hash.ts` (`canonicalJson`/`sha256Hex`/
  `contractHash`) + `src/core/contract/lock.ts` (implemented
  `lockContract`, frozen signature kept) + `tests/contract.test.ts`.
- **Why:** decision D-P1-1 (F1) — one stable contract hash; the ad-hoc
  `actions.ts` hash (per-call timestamp) is replaced as the canonical
  definition. `actions.ts` itself is untouched (frozen handler); its
  call-site migration is P2 work.
- **Tests:** vitest 22 passed total (11 new contract tests).
- **CI:** `npm run ci` exit 0 (typecheck, lint, test, build:ui,
  check-manifest).
- **Correction:** the commit message says "13 tests / 24 tests" — the
  actual counts are 11 new contract tests, 22 total. The message is NOT
  amended (no-amend rule); the correct numbers are recorded here. Lesson:
  read the vitest summary before writing the commit message.

### 2026-11-30 ~23:55 WIB — `e723ff1` — p1: ECE + Spearman scoring
- **What:** `src/core/scoring/calibration.ts` (`ece`, 10 equal-width bins)
  + `src/core/scoring/spearman.ts` (rank correlation, average ties) +
  `tests/scoring.test.ts` (12 tests, hand-verified goldens incl. ECE 0.35
  two-bin case and Spearman 0.8660254 tied-ranks case).
- **Why:** blueprint §3.4 (ECE, shown when n ≥ 30) and §3.7 (Reality
  Check rho); both are pure scoring needed by the evidence computation.
- **Tests:** vitest 34 passed total (12 new).
- **CI:** `npm run ci` exit 0 (typecheck, lint, test, build:ui,
  check-manifest).

### 2026-11-30 ~23:57 WIB — `9c900f1` — p1: evaluateLicense + computeEvidence
- **What:** `src/core/licensing/evaluate.ts` — `computeEvidence`,
  `evaluateLicense`, `passesNoDemotionWindow` implemented (frozen
  signatures kept); `gate` still a stub. `tests/licensing.test.ts`
  (evaluate part: 26 tests).
- **Why:** blueprint §3.4–§3.6, §7 — the licensing engine: NEE,
  promotion SHADOW→ASSISTED→AUTONOMOUS (one level per call), demotion on
  the last-10 live window, K3 (HIDDEN only), live/backtest split.
- **Tests:** 26 new licensing tests (goldens: wilsonLow(0.85,20)
  0.678762, wilsonLow(0.9,20) 0.738933, BSS 0 / 0.697222 — all
  hand-verified and reproduced by the implementation).
- **CI: RED AT COMMIT TIME — process failure, recorded honestly.** The
  commit was made while `npm run ci` was failing on a typecheck error
  (`tests/licensing.test.ts`: invalid `'GOD'` level literal not
  assignable to `Level`). Cause: the CI command was chained with `;`
  instead of `&&`, so the commit ran even though CI failed — and the
  commit message's counts ("24 tests / 58 total") were estimated, not
  read (actual: 26 new, 60 total once green). The message is NOT amended
  (no-amend rule); the fix for the typecheck error lands in the next
  commit (`gate`), which re-verifies the full suite. Lesson (binding for
  the rest of P1): chain verification with `&&`, never `;`, and read the
  vitest summary BEFORE writing any count into a commit message.

### 2026-11-30 ~23:58 WIB — `07fee89` — p1: autonomy gate + holdout
- **What:** `gate` + `isHoldout` implemented in
  `src/core/licensing/evaluate.ts` (frozen signature kept); full gate
  decision table in `tests/licensing.test.ts` (17 tests: decision table,
  first-match order, holdout goldens TEST-1 in / TEST-4 out, 204/1000
  distribution). Also fixed the `9c900f1` typecheck error (`'GOD'` level
  cast).
- **Why:** blueprint §3.8 — the autonomy gate: LICENSE_LEVEL, HOLDOUT,
  ALREADY_ESTIMATED, LOW_CONFIDENCE, OVERCLAIM, ALLOW.
- **Tests:** 17 new gate tests (all passed once the suite ran green —
  see next entry).
- **CI: RED AT COMMIT TIME — second process failure, recorded honestly.**
  `npm run ci` failed on lint (2 errors: `_naive` destructured but
  unused in two tests — `argsIgnorePattern: '^_'` covers function
  arguments only, not destructured variables). The commit still landed
  because the CI output was piped to `tail`: a pipeline's exit code is
  the LAST command's (`tail` → 0), so `&&` did not stop the commit. The
  message's "17 tests" count was right but unverified at commit time
  (vitest never ran). Fix lands in the next commit. Lesson (binding):
  NEVER pipe CI output in the same command as a commit — run CI as a
  standalone command, read its exit code, commit only afterwards in a
  separate command.

### 2026-11-30 ~23:59 WIB — (this commit) — p1: fix lint + test helper
- **What:** fixed the two `_naive` lint errors (destructure-then-ignore
  replaced by spread + `delete rest.naivePoints`) and a test-helper bug
  (`mk()` built `resolvedAt` with `String(i)` minutes, invalid for
  i ≥ 60 — the VISIBLE-minimum test used i = 100+; now date arithmetic).
- **Why:** restore the every-commit-green invariant after the two red
  commits above; the helper bug was a test bug, not an implementation bug
  (narrowResolved correctly rejected the malformed timestamp).
- **Tests:** vitest 77 passed (5 fibonacci + 11 contract + 43 licensing
  + 12 scoring + 6 golden).
- **CI:** `npm run ci` exit 0 (typecheck, lint, test, build:ui,
  check-manifest) — run as a standalone command, exit code read
  directly.

### 2026-11-30 ~23:59 WIB — `b4a8566` — p1: fix lint + test helper
- **What:** fixed the two `_naive` lint errors (destructure-then-ignore
  replaced by spread + `delete rest.naivePoints`) and a test-helper bug
  (`mk()` built `resolvedAt` with `String(i)` minutes, invalid for
  i ≥ 60 — the VISIBLE-minimum test used i = 100+; now date arithmetic).
- **Why:** restore the every-commit-green invariant after the two red
  commits above; the helper bug was a test bug, not an implementation bug
  (narrowResolved correctly rejected the malformed timestamp).
- **Tests:** vitest 77 passed (5 fibonacci + 11 contract + 43 licensing
  + 12 scoring + 6 golden).
- **CI:** `npm run ci` exit 0 — run standalone, exit code 0 read
  directly (the commit itself only changes the already-verified test
  file + this log).

### 2026-11-30 ~23:59 WIB — `77fc40b` — p1: snapshot replay + leakage tests
- **What:** `src/core/backtest/snapshot.ts` — `snapshot` implemented
  (frozen signature kept) + `tests/snapshot.test.ts` (10 tests).
- **Why:** blueprint §5.3 — backtest without temporal leakage: changelog
  replayed backwards, post-cutoff edits reverted, status/resolution/
  estimate fields dropped, comments/attachments filtered, changelog
  itself removed from the output, `updated` neutralised after t.
- **Tests:** vitest 87 passed total (10 new snapshot tests, incl. the
  mandatory leakage test — post-cutoff description text appears nowhere
  in the snapshot — and the changelog-order property test).
- **CI:** `npm run ci` exit 0, run standalone.

### 2026-11-30 ~23:59 WIB — `e5c5c08` — p1: naive-median + knn estimators
- **What:** `src/core/estimators/naiveMedian.ts` (`median`,
  `naivePredict`) + `src/core/estimators/knn.ts`
  (`createKnnEstimator`, TF-IDF cosine, k nearest neighbours, median
  snapped to scale, confidence = share within ±tolerance, clamped to
  [0.01, 0.99]) + `tests/estimators.test.ts` (11 tests).
- **Why:** blueprint §3.5 / §8.2 — the naive baseline is the licence
  gate's comparator (K1); kNN is the mandatory backtest estimator.
  History is captured at construction (the frozen `Estimator` interface
  takes only the snapshot per call). No stopword list (IDF downweights
  frequent terms); kNN confidence is clamped to the forecast contract
  range (§3.2).
- **Tests:** vitest 98 passed total (11 new estimator tests).
- **CI:** `npm run ci` exit 0, run standalone.
- **Correction (test, not implementation):** the first version of the
  k=3 clamp test assumed the top-3 neighbours were all login issues; the
  implementation correctly ranked B1 above L3 ('page' is rarer than
  'login', so B1's single shared term outranks L3's), giving confidence
  2/3. The test was corrected to pin the actual ranking; the 0.99 clamp
  is covered by the k=2 database test.

### 2026-12-01 ~00:05 WIB — `44a01bd` — p1: README status + vitest/prettier configs (F15)
- **What:** README status updated (P0 COMPLETE, P1 implemented) +
  `vitest.config.ts` + `.prettierrc` (F15) + tsconfig include of
  `vitest.config.ts`.
- **Why:** blueprint §9.1 — the repo ships a runnable, formatted test
  setup; the README states the P0/P1 status honestly.
- **Tests:** vitest 98 passed total.
- **CI:** full clean `npm ci && npm run ci` exit 0 (typecheck, lint, 98
  tests, build:ui, check-manifest) — verified 2026-12-01 ~00:02 WIB.

### 2026-12-01 ~00:09 WIB — Lebrel independent review (ordered by Owner 23:48 WIB)
- **Call:** `python3 ~/workspace/custom-connectors/custom.lebrel/bin/lebrel_chat.py --prompt-file /tmp/p1-review-prompt.md --model lebrel/deepseek-v4.1-flash-uncensored --max-tokens 4000 --out ~/workspace/earned/docs/p1-lebrel-review.md` — exit 0.
- **Model:** `lebrel/deepseek-v4.1-flash-uncensored` (NOT the deepseek/qwen
  routed fallbacks — they return 402 on the trial credit).
- **Input:** prompt file `/tmp/p1-review-prompt.md` (46,943 bytes,
  1,090 lines) — frozen signatures (§2.5), condensed spec (blueprint
  §7/§17), the builder's decisions D-P1-1..D-P1-9 (challenged if wrong),
  and the 13 implementation files. Full P1 diff saved at
  `/tmp/p1-diff.txt` (97,607 bytes, 2,111 lines, 20 files, +1,936/−28).
- **Estimated tokens:** prompt ~11,700 (46,943 bytes ÷ 4), reply ~3,500
  (14,019 bytes ÷ 4), total ~15,200. Helper returns no `usage` field, so
  these are chars÷4 estimates (same convention as the burn budget).
- **Estimated cost:** ~$0.0085 at list prices ($0.33 in / $1.32 out per
  1M tokens: 11,700 × 0.33 + 3,500 × 1.32, per million). Logged here, not
  in the burn budget (P1 review, not a burn stream).
- **Verdict:** APPROVE-WITH-FIXES. Full reply saved at
  `docs/p1-lebrel-review.md` (14,019 bytes).
- **Correctness confirmed by the review (no action):** Brier formula and
  all 4 golden values; `wilsonLower` formula and the hand value 0.516745
  (recomputed in the reply); BSS formula `1 - bs/ref` and `r(1-r)` ref;
  `isHit` `<= tolerance` default 1; `idx` log-distance; ECE binning and
  the `n >= 30` gate placement; `gate` check order (§3.8) and strict
  `<`/`>` comparisons; `snapshot` replay/drop/filter; `lockContract`
  hash exclusions; demotion-before-promotion and one-level-per-call;
  `passesNoDemotionWindow` `>=` on the exact ms window; spearman
  tie-averaging; `narrowPolicy` NaN-scale rejection; `cosine` loops;
  fibonacci `idx` throw.
- **Findings addressed (fixed in code, commits below):**
  1. BLOCKER — `gate` id/createdAt used `new Date()` (non-deterministic,
     ms-collision): id is now content-addressed sha256 of every decision
     input (forecastId, decision, reasons, claimConfidence, proven
     wilsonLow); `createdAt` stays wall-clock record time, documented.
  2. MAJOR — 14-day rule not wired into `evaluateLicense`: explicit
     precondition comment added at the AUTONOMOUS branch (caller MUST
     check `passesNoDemotionWindow`; R-P1-1 would enforce it inside).
     The reviewer's "verdict not derivable for demotion" claim is
     REJECTED with reason: a level decrease IS a demotion, a level
     increase IS a promotion, a level unchanged IS a hold (D-P1-2) — the
     derivation holds; the missing piece was the call-site comment, now
     added.
  3. MAJOR — naive rate over a partial subset: `computeEvidence` now
     THROWS when any counted (HIDDEN) forecast lacks `naivePoints`
     (same-set baseline, §3.5). D-P1-7 superseded (fail-closed, see
     above). P2 must supply `naivePoints` for every resolved forecast
     and backfill legacy rows.
  4. MAJOR — demotion window includes shadow-mode rows: code UNCHANGED
     (rejected with reason — §3.6's AUTONOMOUS rule explicitly says
     "live-shadow", so the demotion window uses the same live set per
     D-P1-4); clarifying comment added to the demotion block.
  5. MAJOR — `lockContract` accepted `resolution: 42`: string fields
     (`categoryId`, `resolution`, `finalValueSource`) now type-checked
     (non-empty string when provided); `requireEmptyFieldAtLock` must be
     boolean when provided.
  6. MINOR — misleading BSS comment in `computeEvidence`: reworded
     ("the comparisons below treat null as -Infinity").
  7. MINOR — `wilsonLower` accepted phat > 1 / negative z: validates
     phat ∈ [0,1], z > 0 finite, n finite (n <= 0 still returns 0).
  9. MINOR — snapshot LEAK pattern drops `timeestimate`: documented as
     intentional (effort data must not reach the estimator);
     `estimateFieldIds` is NOT redundant (covers customfield IDs like
     `customfield_10016`). The suggested narrowing is REJECTED (the
     conservative substring match is the safe choice).
  10. MINOR — `atOrBefore` silently dropped bad rows: now throws on a
      missing/invalid `created` (fail-closed, consistent with the
      changelog path).
  11. MINOR — `updated` set to the raw caller string: now
      `new Date(cutoff).toISOString()` (canonical).
  12. MINOR — kNN with all-zero similarities returned arbitrary
      neighbours with spurious confidence: falls back to the global
      median of the whole history at floor confidence 0.01.
  15. MINOR — `narrowPolicy` did not validate count fields: `minForAssisted`,
      `minLiveForAutonomous`, `demotionWindow`, `eceMinN` must be
      integers >= 1; `wilsonZ` > 0; `tolerance` a non-negative integer.
  16. MINOR — `nextLicense` set `wilsonLow: 0` with no evidence:
      omitted (undefined) when `nTotal === 0`.
  19. MINOR — `canonicalJson` -0/large-number behaviour: comment added
      (JSON rules; contract fields are integers).
  - Extra (correctness confirmed section): `isHoldout` used
    `issueKey + ':' + salt` vs the spec's literal `issueKey + salt`:
    separator DROPPED so an independent audit recomputing from the
    blueprint gets the same buckets. Goldens recomputed by hand (node):
    TEST-5 in, TEST-1 out at rate 0.2; 213/1000 (21.3%). D-P1-5 amended.
- **Findings with no code change (reviewer confirmed correct / noted):**
  8. spearman variance check — correct as written. 13. `cosine` nb loop
  — correct. 14. `narrowPolicy` NaN scale — already rejected (`NaN > 0`
  is false). 18. fibonacci `idx` throw — only reachable via misuse.
  20. gate delta can be negative — correct, no bug.
- **Findings recorded, not fixed in P1 (P2/P3/P4 inputs):**
  17. NEE status for ASSISTED/AUTONOMOUS below the minimum: the frozen
      `License` cannot carry `status` — added to R-P1-1 as an extension
      (see §8 proposals above). No code change.
  - (a) 14-day precondition not wired in — R-P1-1 (unchanged).
  - (b) NEE status for non-SHADOW — R-P1-1 extension (finding 17).
  - (c) naive lookback of 50 never read by `computeEvidence` — correct
    by design: the lookback is a P2 construction rule (P2 builds
    `naivePoints` from the 50 closed issues before the forecast
    cutoff); `computeEvidence` consumes per-forecast `naivePoints`.
  - (d) `policy.reality.enabled` (Spearman Reality Check) never
    consumed in P1 — the `spearman` function exists; the flag is read by
    the P4 dashboard. No code change.
  - (e) `gate`'s `proven.n` validated but never used in a decision —
    informational: the Wilson bound already encodes sample size; `n` is
    carried for the audit record. No code change.
- **Disposition:** every finding is either fixed in code below, rejected
  with a recorded reason, confirmed correct, or recorded as a P2/P3/P4
  input. No finding was silently skipped.

### 2026-12-01 ~00:10 WIB — `9428b97` — p1: address Lebrel review — gate id, naivePoints required, lock/wilson/policy validation, wilsonLow omission
- **What:** `src/core/licensing/evaluate.ts` — content-addressed gate id
  (BLOCKER fix); `computeEvidence` throws when a counted forecast lacks
  `naivePoints` (MAJOR fix, D-P1-7 superseded); `narrowPolicy`
  positive-integer/positive-z validation; `nextLicense` omits `wilsonLow`
  when `nTotal === 0`; AUTONOMOUS-branch 14-day precondition comment;
  demotion-block live-set clarification; `isHoldout` spec-literal
  concatenation (no separator); BSS comment reworded.
  `src/core/contract/lock.ts` — string-field type validation.
  `src/core/scoring/wilson.ts` — input validation.
  `docs/p1-lebrel-review.md` — the review reply, committed as evidence.
  Tests: licensing (naivePoints throw tests, VISIBLE exemption,
  zero-evidence `wilsonLow` omission, policy-validation cases, gate id
  regex + determinism test, isHoldout goldens TEST-5 in / TEST-1 out /
  213/1000), golden (wilson validation), contract (lock string-field
  validation).
- **Why:** the Lebrel review's BLOCKER + MAJOR findings + the
  validation MINORs (see review entry above).
- **Tests:** vitest 102 passed total (98 → 102: +3 licensing, +1
  golden; contract assertions added inside the existing test).
- **CI:** `npm run typecheck` exit 0 + `npm run lint` exit 0, run
  standalone before the commit (no piping — per the red-commit lesson).

### 2026-12-01 ~00:11 WIB — `04304c2` — p1: address Lebrel review — snapshot fail-closed + canonical updated, knn zero-similarity fallback, hash note
- **What:** `src/core/backtest/snapshot.ts` — `atOrBefore` throws on a
  missing/invalid `created` (fail-closed); `updated` set to canonical
  `new Date(cutoff).toISOString()`; LEAK pattern comment (timeestimate
  intentionally dropped; `estimateFieldIds` not redundant).
  `src/core/estimators/knn.ts` — zero-similarity fallback (global median
  at confidence 0.01). `src/core/contract/hash.ts` — comment on JSON
  number rules (-0, large numbers). Tests: snapshot (fail-closed
  comment/attachment test, canonical-`updated` test with a +07:00
  cutoff), estimators (zero-similarity fallback test).
- **Why:** the Lebrel review's remaining MINOR findings (see review entry
  above).
- **Tests:** vitest 105 passed total (102 → 105: +2 snapshot, +1 knn).
- **CI:** `npm run typecheck` exit 0 + `npm run lint` exit 0, run
  standalone before the commit.

### 2026-12-01 ~00:11 WIB — P1 final verification + summary
- **Full clean CI:** `npm ci` (317 packages) + `npm run ci` exit 0 —
  typecheck, lint, **105 tests** (5 fibonacci + 11 contract + 46
  licensing + 12 scoring + 12 snapshot + 12 estimators + 7 golden),
  build:ui, check-manifest — verified 2026-12-01 ~00:11 WIB (17:11 UTC).
- **P1 commits (11, on top of freeze 9086f8a):** `b0fb2de`
  (fibonacci), `ab8142e` (canonical hash + lockContract), `e723ff1`
  (ECE + Spearman), `9c900f1` (evaluateLicense + computeEvidence),
  `07fee89` (gate + isHoldout), `b4a8566` (lint + helper fix),
  `77fc40b` (snapshot), `e5c5c08` (naive-median + kNN), `44a01bd`
  (README + configs), `9428b97` (Lebrel review fixes, licensing/
  contract/scoring), `04304c2` (Lebrel review fixes, snapshot/knn/hash).
  Final HEAD: `04304c2`.
- **Lebrel review:** VERDICT APPROVE-WITH-FIXES; all 20 findings
  addressed (fixed / rejected with reason / confirmed / recorded as
  P2–P4 input). Review reply at `docs/p1-lebrel-review.md`; call logged
  above (model, ~15,200 tokens est., ~$0.0085 est.).
- **§8 reopen proposals:** R-P1-1 only (extend `License` with optional
  `status`/`reason`/`lastDemotionAt`), now extended with the NEE-status
  note for non-SHADOW levels. NOT implemented; awaiting Owner approval.
- **Left unverified/blocked:** (1) No live Forge/Atlassian verification
  — P1 is pure TypeScript by design; the live loop is P2. (2) SMOKE_TOKEN
  still unreadable (Forge CLI login aceharival lost — see freeze doc);
  live regression S2/S3/S5 needs a fresh aceharival API token. (3) The
  P1 diff was not pushed to GitHub (API 403-blocked; parent publishes
  via browser after verification). (4) `actions.ts` per-call hash still
  diverges from the canonical hash until P2 rewires `proposeEstimate`
  (D-P1-1). (5) Two P1 commits were made while red (`9c900f1` typecheck,
  `07fee89` lint) — recorded honestly in this log; both were fixed by
  later commits and the final CI is green.

### 2026-12-01 ~17:35 WIB — P2 housekeeping: local history bundle
- **SHA lokal ≠ SHA GitHub, bundle = bukti.** Local history (P0 freeze
  `9086f8a` → P1 `5e8f51d` → P2 housekeeping `96cdec7`) was pushed to
  GitHub via browser upload, which creates NEW commits — so GitHub HEAD
  `52fcc15` has the same content but different SHAs from local HEAD.
  Full local history is preserved as a git bundle:
  `~/workspace/earned-backups/earned-history-20261201.bundle`
  (141,145 bytes, `git bundle verify` = ok, complete history, HEAD
  `96cdec7`). NOTE: the bundle file itself was flagged by an
  execution-risk check in this session — do NOT clone from, apply, or
  extract it without the Owner's explicit go-ahead; it is a backup
  artifact, not a working copy.
- **Housekeeping (§1):** README test count 98→105 (`d00e9f6`);
  persistent bootstrap `scripts/bootstrap.sh` + `docs/bootstrap.md`
  (`96cdec7`); this build-log note (this commit).
- **Push (§1.4):** `git ls-remote` confirms remote HEAD `52fcc15`;
  direct push NOT yet attempted in this session — GitHub API push was
  403-blocked in P1; if the repo is not in the Meta Muse AI GitHub App,
  work stays local + `git format-patch` per the brief. UNVERIFIED.

### 2026-12-01 ~17:50 WIB — R-P1-1 implemented (TWO-STORED-ONE-COMPUTED, Owner-approved per brief §2)

- **What:** `License` +2 optional fields (`lastDemotionAt?: string`,
  `reason?: string`, type stays `string`); `status` NEVER stored —
  computed by `licenseStatus` (D-OPEN-1 (ii), per-level minima, `nLive`
  in the pinned D-P1-4 sense); `nextLicense` gains a `reason: Reason`
  parameter (union members exactly per proposal §1.4/§6, typo = compile
  error); 14-day cooldown (1,209,600,000 ms, `>=`) enforced INSIDE
  `evaluateLicense` at the AUTONOMOUS branch (`COOLDOWN_14D`, deliberate
  divergence from blueprint `NO_CHANGE`, D-OPEN-5 — clock-vs-evidence
  diagnostic kept); `narrowPolicy` validates `noDemotionDaysForAutonomous`
  (T-23); `narrowLicense` throws on null/non-string/non-date
  `lastDemotionAt` (D-OPEN-3); two-step writer `writeLicenseChange`
  (event first, then License) with fault-injection seam (`failAfterEvent`);
  freeze doc v2 (§2.5 + §9, APPROVED, all new surfaces named, M6
  reconciliation kept: P0 stub vs P1 `lower()`).
- **Commits (this session's tree, base `fe5a17e`):** `d86140e` (freeze
  change note), `f9c648b` (License +2 fields, Reason union), `4102d6f`
  (cooldown + Reason param), `09df25e` (two-step writer), `3135e4f`
  (tests T-01–T-18b, T-22, T-23), `e0108ce` (writer tests T-19/T-19b/
  T-20), `945d4d5` (README 105→138), `f49efa7` (freeze v2),
  `690d222` (the 4 R-P1-1 docs committed), `b3717b4` (licenseStatus doc
  comment verbatim), `2759ae8` (Lebrel F4 fix), `4e88c24` (Lebrel F3/F5
  fixes), `63a7115` (Lebrel review doc), this entry.
- **Concurrency note (honest):** TWO implementer sessions ran this task
  in parallel in the same repo. The sibling session landed `d86140e`–
  `f49efa7` (+ `c53e9aa` P2 plan) while this session started; this
  session did NOT redo that work — it verified it independently (full
  `npm run ci` re-run, diff review of types/evaluate/writer/tests,
  freeze v2 read) and then completed the gaps: the 4 docs commit, the
  verbatim doc-comment fix, the Lebrel review + fixes, the T-20 live
  attempt, this log entry.
- **Tests:** 138 total (105 P1 + 33 new: +30 licensing, +3 writer).
  Mandatory merge-gate T-tests, all present by T-ID and passing:
  T-10b (demoting call never promotes), T-23 (`noDemotionDaysForAutonomous`
  validation), T-17 (D-OPEN-1 (ii), ASSISTED + AUTONOMOUS arms), T-18b
  (NEE vs hold reasons), T-19 (reason copy == latest event reason),
  T-19b (failure window, real writer + seam), T-20 (round-trip,
  IN-MEMORY ONLY — see blocked item below), T-22 (fixture A/B goldens
  unchanged). T-21 is the full `npm run ci` gate itself.
- **CI:** full `npm run ci` exit 0 — typecheck, lint, 138 tests,
  build:ui, check-manifest — verified by this session at HEAD `f49efa7`
  and re-verified after the fix commits. (One transient failure during
  this session: `npm run ci` failed at typecheck with TS2307
  `vitest/config` while the parallel session ran `npm ci` concurrently
  and `node_modules` was mid-reinstall; immediate re-run clean, exit 0.
  Not a code defect.)
- **Lebrel adversarial review (ONE pass):** model
  `lebrel/deepseek-v4.1-flash-uncensored`, prompt 43,168 bytes
  (~10,800 tok in) / reply 5,721 bytes (~1,430 tok out), est. **~$0.0055**
  ($0.33 in / $1.32 out per 1M). Verdict APPROVE-WITH-FIXES. Reply +
  dispositions at `docs/p1-r-p1-1-implementation-review.md`. F1 (NEE
  deficit) and F2 (T-18b branch) REJECTED — both verified false against
  the code (reviewer misread: `ev.nTotal` is HIDDEN-only; the demotion
  branch is guarded by `current.level !== 'SHADOW'`). F3/F4/F5 fixed
  (`4e88c24`, `2759ae8`). F6 confirmed, F7 rejected as style. No Lebrel
  code entered the repo.
- **T-20 LIVE ATTEMPT — BLOCKED (attempted 1 Dec ~17:47 WIB, login
  achrival007):** (1) `forge variables list --environment development`
  → `You do not have permission to read variables for development`
  (requestId `221be298703249a6843c1b6b0856a8f2`) — SMOKE_TOKEN unreadable,
  same as freeze L2. (2) `forge deploy --environment development`
  → `Permission denied` at the `forge lint` stage (requestId
  `ee51253ca8cf4c68b781ab3e495cbb6d`) — the Viewer account cannot deploy;
  the deploy failed before uploading anything, so the dev deployment is
  UNCHANGED (still P0-era). Both blockers need the aceharival owner
  account (fresh API token, brief §8 blocker 1). The R-P1-1 change itself
  adds no manifest/KVS/handler change (proposal §5.4), so no live gate
  was runnable for it; the real-KVS adapter + smoke check are P2 work.
  **T-20 stays implemented-but-UNVERIFIED; the two-step writer is NOT
  claimed as merged — gate status is BLOCKED, coordinator decides.**
- **Left unverified/blocked:** (1) T-20 real Forge KVS (above). (2) Push
  to GitHub — not attempted in this session (API 403 history; parent
  publishes via browser after verification); local HEAD is ahead of
  GitHub `52fcc15`. (3) Live gates S1/S2/S3/S7 — none touched by this
  change per proposal §5.4; S2/S3/S5 still need SMOKE_TOKEN.
