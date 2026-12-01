# EARNED P2 — Build Log (append-only)

Phase P2 wires the pure P1 core into the live Forge app (brief §3):
SHADOW → resolution → scoring → licensing on real Jira. Every entry
records SHA, `npm run ci` result, Lebrel cost, and UNVERIFIED items.

## Decisions (P2)

- **D-P2-1 (mode values, resolves F14):** live forecasts written by
  `actionPropose` store `mode: 'live'`, `visibility: 'HIDDEN'`. Backtest
  rows store `mode: 'backtest'`. `'shadow'` stays accepted by
  `evaluateLicense` as live-origin (D-P1-4) for backward compatibility,
  but P2 writes no new `'shadow'` rows. Fixture/sample rows are
  `mode: 'backtest'` rows whose SAMPLE labelling lives in the
  fixture/README/UI banner, not in a fourth mode value.
- **D-P2-2 (key format, resolves F6):** forecast keys unified on
  underscores — `fc_<agentLabel>_<issueKey>_<epoch-ms>` — the format the
  S1/S7 log grep expects (freeze §4.2). Legacy hyphen rows left alone
  (queries are by index, never by key prefix, so no migration needed).
- **D-P2-3 (sparse attributes, A1):** every optional row attribute is
  omitted when `undefined` (same `stripUndefined` pattern as
  `licenseWriter.ts`). Never write `null` placeholders — KVS
  sparse-attribute behaviour is what T-20 proves.
- **D-P2-4 (listing limits):** paged listing for evidence reads —
  iterate the KVS cursor until exhausted. Exact call read from the
  installed `@forge/kvs` v1.6.5 types: `ListResult.nextCursor?: string`
  + query builder `.cursor(cursor: string)`; loop `getMany()` with
  `.limit(100)` per page until `nextCursor` is undefined.
- **D-P2-5 (event on every evaluation, A2):** a `LicenseEvent` is written
  on every evaluation, including `from === to`, so `License.reason`
  always has a backing event.
- **D-P2-6 (no baseline → defer):** zero closed issues before cutoff →
  forecast stays `PENDING` (`NO_BASELINE` logged), never void, never
  resolved without a baseline.
- **D-P2-7 (outcome serialisation):** KVS entity attributes are scalar
  only, so `ForecastRow.outcome` (nested `{finalPoints, hit, brier}`)
  is stored as a JSON string in the `outcome` attribute; the ledger
  converts on save/read. Same rule as `LicenseEvent.evidence` (plan §2b).

## Test numbering

P2 tests are T-30+. T-24–T-29 are unassigned anywhere in the repo
(grepped 1 Dec 2026); T-39 is unused (plan jumps T-38 → T-40).

## Wave 1 — Foundation (plan §2a, §2b, §3.1)

- Files: `manifest.yml`, `src/adapters/storage/ledger.ts`,
  `src/handlers/actions.ts`, `src/adapters/storage/kvsLicenseStore.ts`
  (new), `tests/p2-ledger.test.ts` (new), this log.
- Tests: T-30–T-38.
- Frozen interfaces touched: `ForecastRow` shape + manifest entity list
  (§2.4), `proposeEstimate` return value (§2.2, hardcoded message dies
  in Wave 2 item (d) — see below). The combined v3 §8 change note
  (freeze §9) is Owner work under procedure §8 and is NOT in this log
  entry — reported as remaining work.
- Note: Wave 1 changes `actionPropose` to the canonical `lockContract`
  and full-row writes, but its return message still reports the stored
  evidence only from Wave 2 (d) onward; until then the message stays
  `Evidence: 0/20.` (known, temporary, recorded here — not a regression,
  the row itself now carries the real contract + fields).

## Wave 1 result (1 Dec 2026, HEAD 4756986 + Wave 1 commits)

- `npm run ci` exit 0 — typecheck, lint, **147 tests pass** (138 + 9
  new: T-30, T-31, T-32, T-33, T-34, T-35, T-36, T-37, T-38),
  build:ui, check-manifest.
- T-32 proves `actionPropose` stores `contractHash` equal to
  `lockContract(cfg).hash` and the log line still matches the S1 grep
  pattern. T-37 proves paged listing returns 120 seeded rows (2 pages).
  T-38 proves the KVS license store round-trips License + LicenseEvent
  with `lastDemotionAt` absent staying absent and event `evidence` as a
  JSON string.
- D-P2-4 pagination call VERIFIED from installed `@forge/kvs` v1.6.5
  types (was UNVERIFIED in plan Appendix A.4): `ListResult.nextCursor`
  + builder `.cursor()`.
- T-35 caught one real wart during the run: `fromKvsRow` always set the
  `outcome` key (as `undefined`); fixed so the returned row genuinely
  omits absent attributes.
- Lebrel cost in Wave 1: $0 (no Lebrel calls).
- Remaining for P2: Wave 2 (trigger resolution T-40–T-49, actionLicense
  T-50–T-53, sweep T-54–T-56) + one Lebrel adversarial review of the
  trigger flow; Wave 3 (backfill/backtest T-57–T-60); live verification
  S1–S5/S7 + T-20-real (blocked on Owner approval to deploy — NOT run
  in this session).

## Wave 2 result (1 Dec 2026, HEAD 228cd73)

- `npm run ci` exit 0 — typecheck, lint, **164 tests pass** (147 + 17
  new: T-40–T-56), build:ui, check-manifest.
- `src/handlers/resolve.ts` (new): `resolveDoneIssue` + `runSweep`
  with dependency injection — no `@forge/*` imports in the testable
  logic. Steps §2c 2–12: Done-category check (statusCategory, never the
  changelog name) → PENDING forecasts only (first-transition rule) →
  empty/non-numeric final value voids ALL PENDING as NO_FINAL_VALUE →
  VISIBLE rows record outcome only (no naive, no licensing) → HIDDEN
  rows get `naivePredict` over up to 50 closed issues before the
  forecast's own cutoff (0 finals → defer PENDING + NO_BASELINE log,
  D-P2-6) → `evaluateLicense` over the full RESOLVED set → event first,
  then License (D-P2-5) → one log line per resolution. Fail-closed: an
  `evaluateLicense` throw (e.g. a RESOLVED row without naivePoints)
  writes NO License row and returns `{error}`; the forecast stays
  RESOLVED and self-heals on the next resolution (T-48).
- `src/handlers/trigger.ts` (rewrite): marker + smoke row preserved
  verbatim for S4; after the marker, a status item triggers
  `resolveDoneIssue` inside try/catch (log `resolution failed`, never
  rethrow — the marker is already saved). `sweep()` takes NO params
  (Forge passes an invocation event as first arg). Live deps: JQL
  `project = <KEY> AND issuetype = "<Type>" AND statusCategory = Done
  AND resolved <= "YYYY-MM-DD HH:mm" (UTC) ORDER BY resolved DESC`
  via `searchIssuesJql` — **endpoint/shape UNVERIFIED against the live
  dev site until the §2g live run** (callers treat a mismatch as
  fail-closed, never as empty history).
- `src/adapters/jira/fields.ts` (new): `findEstimateFieldId` extracted
  UNCHANGED from actions.ts; actions.ts and resolve.ts import it.
  `src/adapters/jira/client.ts`: `+ searchIssuesJql(jql, fields,
  maxResults)` (POST `/rest/api/3/search/jql`, narrowed response).
- (d) `actionLicense` reads the stored License via KvsLicenseStore:
  no row → SHADOW, n 0, honest message; row → level + evidence
  (n/nLive/hitRate/wilsonLow/naiveHit/bss) + `licenseStatus` +
  `updatedAt` in the message (A7). `actionPropose` message now uses
  the stored license count (`Evidence: ${n}/20.` — T-53 proves 20/20
  after a stored ASSISTED n 20). T-52 proves 5 PENDING + 0 RESOLVED
  still reports n 0 (PENDING rows never count).
- (e) `runSweep`: TTL-voids PENDING older than 90d (TTL_EXPIRED)
  BEFORE retry, so expired rows never resolve; retries each distinct
  PENDING issue once; `retried` counts only issues where the attempt
  did something. Log line preserved as prefix
  `sweep tick: <n> recent trigger markers in KVS` with
  `voided=X retried=Y resolved=Z` appended (T-56).
- `KvsLicenseStore.saveEvent`: the row key IS now the event id
  (`le_<agent>_<epoch>_<random>`), fallback-generated only when the id
  is empty — T-38 expectation updated to the exact fixture id.
  `InMemoryLicenseStore.listEvents` added (test helper for T-47).
- T-49 deviation (recorded, not hidden): the plan's fixtureA pattern
  + one ordinary hit FAILS BSS by -0.0004 (mean brier 0.1225 vs ref
  0.122449), so a fixtureA-seeded T-49 could never promote. T-49
  seeds the license-writer.test.ts fixtureB pattern instead (18 hits
  conf 0.95 / 2 misses conf 0.5) + one live 0.85 hit → SHADOW →
  ASSISTED, PROMOTION_ASSISTED, n 21, nLive 21, one persisted event.
  Promotion stays one level per call (verified in evaluateLicense).
- T-43 proves the Fibonacci-index hit rule: agent 5 vs final 8 with
  tol 1 IS a hit, brier 0.0225, naivePoints 5 from finals [5,5,8,3,5].
  T-47 proves triple-fire resolves exactly once (one event). T-55
  proves a NO_BASELINE deferral resolves on the sweep once history
  exists.
- Lebrel cost in Wave 2 so far: $0 (no Lebrel calls yet — the planned
  adversarial review of the trigger flow runs after this entry).
- Remaining for P2: Lebrel adversarial review of the trigger flow;
  Wave 3 (backfill/backtest T-57–T-60); live verification S1–S5/S7 +
  T-20-real (blocked on Owner approval to deploy — NOT run in this
  session).

## Lebrel adversarial review of the trigger flow (1 Dec 2026, after HEAD 87e5ff3)

- Model `lebrel/deepseek-v4.1-flash-uncensored`, ~5,650 in / ~2,192
  out tokens (chars÷4 estimates — the helper returns no usage),
  **~$0.0048**. Verdict: APPROVE-WITH-FIXES.
  Full review + disposition: `docs/p2-trigger-flow-review.md`.
- Fixed (3): F1 mode/visibility defaults made conservative
  (`toResolved`: missing mode → `'backtest'`, missing visibility →
  `'VISIBLE'`; regression T-39); F2 `findEstimateFieldId` contract —
  `null` only when unconfigured, resolve DEFERS (NO_ESTIMATE_FIELD)
  instead of voiding (regression T-29); F3 `buildClosedFinalsJql`
  quotes/escapes project + issue type (regression T-28).
- Rejected/verified-benign after checking the real code (5): JQL
  minute truncation (fail-safe direction, never leaks post-cutoff
  data); VISIBLE/partial-write hypothesis (single atomic patch; the
  throw IS the designed fail-closed behaviour); sweep snapshot
  staleness; trigger firing on any status change; marker-write throw
  (Forge retry gives at-most-once resolution + duplicate markers);
  VISIBLE-only licensing skip (VISIBLE never counts toward `n`).
- `npm run ci` exit 0 after the fixes — **167 tests pass**
  (164 + T-28, T-29, T-39), typecheck, lint, build:ui,
  check-manifest.
- Remaining for P2: Wave 3 (backfill/backtest T-57–T-60); live
  verification S1–S5/S7 + T-20-real (blocked on Owner approval to
  deploy — NOT run in this session).

## Wave 3 result (1 Dec 2026, HEAD 3d8892f) — P2 WIRING COMPLETE

- `npm run ci` exit 0 — typecheck, lint, **172 tests pass** (167 + 5
  new: T-57, T-58, T-59, T-60 + one unnumbered jiraSource test),
  build:ui, check-manifest. README test count updated 138 → 172.
- `src/core/backtest/runner.ts` (new): `runBacktest` replays Done
  issues in resolved order through the P1 `snapshot`. Cutoff t =
  first-estimate-set time (or created + 1 min); kNN (P1) over issues
  resolved before t; naive baseline = median of the last 50 closed
  finals before t (policy `naive.lookbackClosedIssues`); rows saved as
  Forecast(mode: 'backtest', visibility: 'HIDDEN', status: 'RESOLVED')
  with hit/brier + own naivePoints. A failed replay (no history, bad
  snapshot) is SKIPPED and counted, never saved half-formed.
  Manual/admin-triggered ONLY — nothing here runs on install or from
  the sweep (scope guard, plan §2f step 5).
- `src/adapters/datasource/` (new): `types.ts` (HistoricalIssue +
  DataSource), `jiraSource.ts` (live site via `searchIssuesJql` +
  `getIssue` + `getChangelog`, changelog flattened to the snapshot
  shape; shape mismatch throws fail-closed), `fixtureSource.ts`
  (`parseFixtureIssues` / `loadFixtureSource` — takes JSON text, no
  `fs`, so it stays Forge-safe; rejects any issue missing the SAMPLE
  marker).
- `src/adapters/jira/jql.ts` (new): `buildClosedFinalsJql` moved here
  from trigger.ts (no behaviour change); trigger.ts re-exports it so
  T-28 keeps importing from the trigger module.
- `fixtures/sample-project/` (new): `issues.json` HAND-WRITTEN (not
  Lebrel, deterministic, $0) — 9 synthetic tickets (SAMPLE-1…6 +
  SAMPLE-3x/3y/3z) with deliberately chosen texts/finals; `README.md`
  states the data is synthetic, how it was made, and the SAMPLE rules.
- T-57 proves the leakage discipline twice: `snapshot(SAMPLE-6, t)`
  reverts the post-cutoff description edit AND drops the post-cutoff
  comment, and the runner predicts 5 (hit). Discrimination proven by
  a scratch run: estimating SAMPLE-6 from its CURRENT (post-edit)
  fields predicts 13 — so the test would catch a leak.
- T-58 pins the replay goldens (verified by hand against the kNN
  mechanics; two are instructive: SAMPLE-3 predicts 5 vs final 8 —
  a HIT by the Fibonacci rule; SAMPLE-3x is a confident miss, 0.99 /
  brier 0.9801): 8 replayed, 1 skipped (SAMPLE-1, no history yet).
  Every counted row carries naivePoints; `computeEvidence` over the
  8 rows does not throw.
- T-59 proves backtest rows never increment nLive: 20 backtest rows
  (fixtureB pattern) → SHADOW → ASSISTED (PROMOTION_ASSISTED, n 20,
  nLive 0); the same evidence from ASSISTED stays ASSISTED
  (NO_CHANGE — AUTONOMOUS unreachable from backtest alone). The 8
  real fixture rows give nTotal 8, nLive 0.
- T-60 proves the SAMPLE gate: file + every issue carry the marker,
  keys match `^SAMPLE-`, README states the data is not real, and the
  loader throws on a row (or file) missing the marker.
- Fixture timeline fix found by the scratch run (not by a test
  failure): SAMPLE-1 first resolved Nov 3, AFTER SAMPLE-2's Nov 2
  cutoff, so SAMPLE-2 had no history and was skipped. Fixed by
  moving SAMPLE-1's resolution to Nov 1 12:00 — replayed 7 → 8.
- Lebrel cost in Wave 3: $0 (fixture hand-written, no Lebrel calls).
  Total Lebrel cost for all of P2: **~$0.0048** (the single Wave 2
  trigger-flow review).
- P2 WIRING IS NOW COMPLETE (Waves 1–3, 138 → 172 tests, all green
  locally). NOT done, blocked on Owner approval: `forge deploy` +
  live verification S1–S5/S7 + T-20-real (procedures in the brief
  §2g / freeze §4.2–§4.6 — see the coordinator's final report for
  the exact commands). No GitHub push was made in this session
  (per Tuan's order); local HEAD 3d8892f, remote HEAD 88311fb.
  `docs/p0-freeze.md` untouched; the combined v3 §8 change note
  (freeze §9) remains deferred Owner work under procedure §8.

## Deploy blocker fix — camelCase KVS entity names rejected by forge lint (1 Dec 2026, live-verification session)

- First `forge deploy --environment development` of the P2 code FAILED
  at lint: `manifest.yml 209:8 + 231:8 MANIFEST_INVALID_RULE — must match
  pattern "^...[a-z0-9:\-_.]*$"`. Bisected empirically (5 lint runs):
  removing both entities → pass; licenseEvent alone → 1 error;
  removing its index / renaming attributes / removing from+to did NOT
  move the error. Root cause: Forge manifest names are lowercase-only —
  the two failing entities were exactly the two camelCase ones
  (`licenseEvent`, `gateDecision`); `license`, `contract`, `forecast`,
  `smoke` (all lowercase) pass. The reported line numbers point inside
  the entity block, not at the name itself — that cost the extra runs.
- Fix: entity names renamed `licenseEvent` → `license-event`,
  `gateDecision` → `gate-decision` in `manifest.yml` (attributes, index
  names and code untouched — only the entity NAME strings changed).
  Code: `src/adapters/storage/kvsLicenseStore.ts` entity string +
  comment. Tests: the KVS fakes in `tests/p2-ledger.test.ts` +
  `tests/p2-trigger.test.ts` (index-registry keys + the T-38
  `keys('license-event')` / `raw('license-event', …)` assertions).
  Docs: `docs/p2-plan.md` entity-name mentions. The domain types
  (`LicenseEvent`, `GateDecision`) keep their camelCase names — only the
  KVS entity strings changed. No rows exist under the old names (never
  deployed), so no migration is needed.
- After the fix: `forge lint` → "No issues found"; `npm run ci` exit 0,
  **172 tests pass**. `docs/p0-freeze.md` untouched (this is a P2
  manifest-shape fix, not a freeze change; the combined v3 §8 change
  note remains deferred Owner work).

## Live verification session (1 Dec 2026, ~21:30–21:45 WIB) — deploy + S2/S3/S5 PASS; S1/S4/S7/T-20-real need browser

- Step 0: Forge login verified `Aceha Rival (aceharival@gmail.com)`;
  `npm run ci` exit 0, 172 tests, tree clean at HEAD 837d6d4.
- Deploy: v2.4.0 (commit 0c24632, entity rename) then v2.5.0
  (commit 18c5858, license smoke check — see below). Both lint-clean.
  NOTE: the license-check commit was first committed with a TS error
  (TS2352 cast) because CI ran in a `;`-chained command; the error was
  caught by the CI output, fixed (`unknown` first), CI re-run green,
  and the local-only, never-pushed commit was amended. No published
  history was rewritten; recorded here for honesty.
- S3 PASS (live, 14:35Z): smoke `write` TD-1 points=5 → `confirmed: 5`,
  `changeAuthor: "earned"` (accountId 712020:838b…).
- S2 PASS (live, 14:36Z): fresh write 8 → changelog gained entry
  `{field: "Story point estimate", from: "5", to: "8", author:
  "earned"}` (2026-12-01T09:35:55-0500); TD-1 restored to 5 after.
  (First read showed only the P0 entries — writing the same value 5
  creates no changelog entry, as expected.)
- S5 PASS (live, 14:37Z): 10× `kvs-write rows=100` (~4 s/chunk);
  `kvs-query agent=s5-agent` → count 100 (limit), 65 ms;
  `kvs-count` → 1,000 rows, 532 ms. (P0: 47 ms / 549 ms.)
- P2 trigger runs live without errors: `onIssueUpdated TD-1` fired on
  the S3 writes (14:35:57Z, 14:36:00Z, new P2 marker shape,
  statusFrom/statusTo null — estimate change, no Done transition, so
  no resolution attempted — correct); hourly `sweep tick` lines present.
- New smoke check `license` (smoke.ts, P2-only harness): reads the
  `license` KVS row by agent+category and returns the row verbatim +
  `hasLastDemotionAt` / `lastDemotionAtIsNull` / `hasReason`, so
  T-20-real's absent-vs-null question is answered by the response
  itself. Verified pre-resolution: `{ok: true, found: false}` — no
  License row exists on live KVS yet, as expected.
- NOT DONE — need browser (coordinator cannot launch browser tasks):
  S1 (Rovo chat + Confirm on a FRESH issue, site 1), S4 (move that
  issue to Done — runnable via smoke `done` once S1 exists, then verify
  `forge logs` for the `resolveDoneIssue …` line + `trigger-markers` +
  `check=license`), T-20-real (read the License row after that
  resolution — `lastDemotionAt` must be ABSENT), S7 (site 2 as
  achrival007 via a SEPARATE browser/agent; must report `0/20`).
  No GitHub push was made in this session (per Tuan's order).
  `docs/p0-freeze.md` untouched.

## Live session 2026-12-01 21:50 WIB — P2 trigger wiring bug (TD-3) + fix + re-test

- ROOT CAUSE (live, 14:47:10Z): `resolveDoneIssue TD-3: cannot read
  issue: Cannot read properties of undefined (reading 'getIssue')`.
  Forge invokes trigger handlers as `handler(event, context)`, so
  `onIssueUpdated(event, deps = liveDeps())` received the Forge
  context object as `deps` — the default never fires (context is
  defined), `deps.jira` was undefined, and the first real resolution
  threw. Invisible until now: P0's trigger never touched `deps`
  (marker only), and every local test passes explicit fake deps, so
  the default path was never exercised. `sweep()` is NOT affected (it
  calls `liveDeps()` directly, takes no args); `actionPropose` /
  `actionLicense` / `smoke` take a single payload/request arg.
- FIX (`src/handlers/trigger.ts`, commit `p2: trigger deps guard`):
  exported `effectiveDeps(deps?)` — honours a second argument only
  when it actually carries a Jira client (`typeof
  deps.jira?.getIssue === 'function'`); anything else (undefined,
  `{}`, a Forge context) falls back to `liveDeps()`.
  `onIssueUpdated` now resolves via `effectiveDeps(deps)`.
- TESTS (T-61–T-63, `tests/p2-trigger.test.ts`): T-61 honours
  explicit fake deps; T-62 falls back for undefined / `{}` /
  Forge-context-shaped object / `{jira: undefined}`; T-63 reproduces
  the live call shape (Forge context as 2nd arg) against the mocked
  live client and asserts the read is attempted (no `reading
  'getIssue'` in logs, marker written, forecast stays PENDING — the
  mocked live issue has empty fields, so no Done category).
  Discrimination verified: with the fix stashed, T-63 FAILS (and
  T-61/T-62 fail on the missing export); with the fix, all pass.
  Note: T-63 first passed vacuously pre-fix because the log lines
  were read AFTER `logSpy.mockRestore()` (Vitest clears recorded
  calls on restore) — fixed by reading calls before restore.
- CI: `npm run ci` exit 0, 175/175 tests (172 + 3 new), 11 files.

## Live session 2026-12-01 ~22:00 WIB — second live bug: Done-category key is lowercase

- SYMPTOM: after the v2.6.0 redeploy, TD-2 was written estimate 3
  and transitioned To Do → Done (14:57:15Z, marker written) — but NO
  `resolveDoneIssue TD-2` line appeared in `forge logs` at all, and
  `check=license` still returned `{found: false}`. No error, no
  resolution: a silent early return.
- ROOT CAUSE #2: `resolve.ts` compared the statusCategory KEY to
  `'Done'` (the display NAME). The Jira API returns keys lowercase —
  proven by the live `transitions` smoke output for TD-2
  (`toCategory: "new" / "indeterminate" / "done"`) and by the smoke
  `done` check itself, which matches `=== 'done'` and worked. The
  check could never match live data. Same masking pattern as bug #1:
  test fakes passed the display name ('Done', 'In Progress') as the
  key. (The JQL `statusCategory = Done` is CORRECT — JQL uses the
  category NAME; only the REST-response key comparison was wrong.)
- FIX (`src/handlers/resolve.ts`): `statusCategoryOf` now lowercases
  the key at the boundary (with a comment naming the trap) and the
  check compares to `'done'`.
- TESTS (T-64–T-65): T-64 uses the real lowercase key `'done'` and
  resolves (discrimination verified: FAILS against the old
  comparison); T-65 pins `'indeterminate'` (real key for In Progress)
  as non-resolving. Existing fakes still pass display names — the
  case-insensitive boundary makes the comparison immune to that drift.
- SMOKE (P0-only harness, `src/handlers/smoke.ts`): new
  `check=transition&issueKey=X&to=<status name or category key>` for
  the re-test — moves an issue to any status (used to return TD-2 to
  To Do so the fixed trigger path gets a fresh Done transition).
- CI: `npm run ci` exit 0, 177/177 tests (175 + 2 new), 11 files.

## Live session 2026-12-01 ~22:10 WIB — third live bug: P0 row resolved-but-uncounted, naiveHit NaN

- SYMPTOM: after the v2.7.0 redeploy, TD-2's To Do → Done transition
  fired (15:01:13Z) and resolution RAN this time (bug #2 fixed) — but
  failed at the License write:
  `onIssueUpdated TD-2: resolution failed: Value for attribute
  "naiveHit" cannot be null`. `check=license` still `{found: false}`.
- ROOT CAUSE #3 (two defects, one live failure): (a) TD-2's forecast
  row was written by the P0 actionPropose, which stamped neither
  `mode` nor `visibility` (only from P2 Wave 1, commit 553a96a). The
  resolve loop defaults missing visibility to 'HIDDEN' and resolved
  the row — but `toResolved` defaulted it to 'VISIBLE', excluding it
  from evidence. The same row was resolved-but-uncounted, nTotal hit
  0. (b) `computeEvidence` computed `naiveHitRate` as an UNGUARDED
  division (`hits / nTotal`) — the only unguarded rate (hitRate /
  meanBrier / brierRef / ece are all guarded). 0/0 = NaN, NaN
  survives `?? undefined` in nextLicense, serialises to null in
  Forge KVS, and KVS rejects the whole License write. The Lebrel
  review's BLOCKER-2 default ('VISIBLE' for missing visibility) was
  built on the assumption that missing fields were "unreachable
  through current writers" — false for P0 rows (proven by git
  history: P0 baseline 22ad425 stamps neither field).
- FIX (`src/handlers/resolve.ts`): `toResolved` now defaults missing
  visibility to 'HIDDEN', matching the resolve loop and the fact that
  every P0 forecast was a live Rovo SHADOW forecast. Missing mode
  stays 'backtest' (conservative: a P0 row counts toward n but never
  toward nLive, so it cannot promote to AUTONOMOUS without explicit
  live-mode evidence).
- FIX (`src/core/licensing/evaluate.ts`): `naiveHitRate` is now
  `nTotal > 0 ? hits / nTotal : null` — an empty evidence set yields
  null (omitted from the License), never NaN. Defence in depth.
- TESTS (T-66–T-68): T-66 unit-tests computeEvidence on an empty
  counted set (null rates, never NaN); T-67 is the full live-shape
  regression (P0 row resolves AND counts: n=1, nLive=0, naiveHit=1,
  'need 19 more'); T-68 pins naiveHit=0 as a real number when the
  naive baseline misses (isHit is scale-INDEX distance, tolerance 1
  step — naive 1 vs final 5 is 3 steps apart, a miss; naive 3 vs
  final 5 would be adjacent, a hit — the first draft of T-68 got
  this wrong and was fixed before commit). All three FAIL pre-fix
  (verified via git stash) and pass post-fix.
- NOTE: the failed v2.7.0 attempt DID write a LicenseEvent row
  (event-first ordering) with evidence n=0 before the License write
  failed. It stays in history (append-only); the next successful
  resolution writes a second, correct event.
- CI: `npm run ci` exit 0, 180/180 tests (177 + 3 new), 11 files.

## Live session 2026-12-01 ~22:20 WIB — v2.8.0 deployed; S4 re-test BLOCKED (no PENDING forecast left)

- DEPLOY: v2.8.0 to development (lint clean). Contains the bug-#3
  fix (toResolved HIDDEN default + guarded naiveHitRate) and
  T-66–T-68. CI 180/180.
- RE-TEST ATTEMPT (TD-3): TD-3 was already Done with an empty
  estimate field and a PENDING forecast. The smoke `write` call
  failed on a wrong parameter name (`value=5`; the check expects
  `points=5`) — my error, caught before any write. Before a retry,
  the hourly sweep tick (15:03:22Z, `nightly-sweep`, interval hour)
  retried TD-3 and voided its forecast as NO_FINAL_VALUE
  (`resolveDoneIssue TD-3: no final value — voided 1 forecast(s)`),
  which is the CORRECT T-42 behaviour for a Done issue with no
  estimate. A later smoke `done` on TD-3 (15:09:17Z, marker
  Done→Done) correctly found nothing PENDING to resolve. TD-3's
  forecast is VOID — terminal, no re-score.
- STATE: TD-2 Done/estimate 3/forecast RESOLVED (naivePoints 5) but
  NO License row (v2.7.0 saveLicense failure). TD-3 Done/estimate
  null/forecast VOID. TD-1 Done/estimate 5/no forecast row. License
  check still `{found: false}`. kvs-query count 2 (TD-2, TD-3).
  NO PENDING forecast rows remain anywhere.
- BLOCKED: the S4/T-20-real re-test needs a fresh issue with a fresh
  Rovo estimate. That needs a browser task (create issue + one Rovo
  chat — the task's authorised path). A hand-seeded forecast row via
  smoke kvs-write was NOT used: it would stand in for the Rovo step
  the task says not to fake. NEXT STEP (for the parent): browser task
  on site 1 — create a fresh TD issue, ask Rovo EARNED Estimator for
  an estimate, click Confirm — then smoke `write` (param `points`)
  + `done`, and verify `forge logs` shows the resolution + License
  row with `hasLastDemotionAt: false` and `lastDemotionAtIsNull:
  false`. Expected on success: License SHADOW, n=2 (TD-2 + new),
  nLive=1, reason 'need 18 more'.
