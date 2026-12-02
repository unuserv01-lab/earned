# P4d coverage audit — 14-day re-promotion block, end-to-end through `resolveDoneIssue`

- Repo: `~/workspace/earned`, HEAD `aab340c`, tree clean at audit time.
- Scope: the 14-day no-demotion rule (§3.6, enforced inside `evaluateLicense`,
  `src/core/licensing/evaluate.ts`, `COOLDOWN_14D`, `passesNoDemotionWindow`,
  1,209,600,000 ms, `>=` on the boundary).
- P4 plan reference: `docs/p4-plan.md` §P4d (lines 127–141), tests T-117–T-118 (provisional).
- Verdict: **the rule is fully covered at the engine unit level, and NOT covered at
  all through the `resolveDoneIssue` handler path. The missing layer is exactly one
  end-to-end pair, T-117 (block) + T-118 (boundary release).**

## 1. Answer to the key question

**Does ANY existing test drive the rule through `resolveDoneIssue` (seeded demoted
ASSISTED license + a Done resolution that would otherwise promote)? NO.**

Evidence:

- The only test files that call `resolveDoneIssue` are `tests/p2-trigger.test.ts`
  (T-39, T-42–T-49, T-64–T-68) and `tests/p3-dashboard-data.test.ts` (T-79, T-80).
  In every one of them the license store starts **empty** — `resolveDoneIssue`
  falls back to `freshLicense` (SHADOW) at `src/handlers/resolve.ts:231` — or the
  license is never read at all (void/defer/early-return paths).
- `grep -rn lastDemotionAt tests/` shows the only `lastDemotionAt` assertion in
  `tests/p2-trigger.test.ts` is line 857 (T-67: `expect(lic?.lastDemotionAt).toBeUndefined()`).
  No test in either file seeds a License row carrying `lastDemotionAt`, and no test
  seeds an ASSISTED (or any non-SHADOW) license before calling `resolveDoneIssue`.
- The closest existing end-to-end test, T-49 (`tests/p2-trigger.test.ts`, `describe`
  at line 411), promotes SHADOW → ASSISTED from a **fresh** license; it never
  enters the AUTONOMOUS branch and never touches the cooldown check.
- No T-97+ test exists anywhere yet (only `docs/p4-plan.md:141` and
  `docs/p5-devpost-draft.md:256` mention the T-97–T-118 range). T-97–T-116 are
  reserved for P4a–P4c; T-117–T-118 are free for P4d.

## 2. Covered cases (unit / engine / writer level)

All in `tests/licensing.test.ts` unless noted. `NOW` in that file is
`2026-11-30T17:00:00.000Z` (line 36); `T` (demotion instant) is
`2026-12-01T00:00:00.000Z` (line 380).

### 2a. `passesNoDemotionWindow` helper — `describe` at line 247

| Case | Test | Location |
|---|---|---|
| No demotion on record → allows | (unnamed, "allows promotion with no demotion on record") | `tests/licensing.test.ts:248` |
| 5 days after demotion → blocks | "blocks promotion 5 days after a demotion" | `tests/licensing.test.ts:251` |
| 20 days after demotion → allows | "allows promotion 20 days after a demotion" | `tests/licensing.test.ts:254` |
| Exactly 14 days → allows (`>=` boundary) | "allows promotion exactly 14 days after a demotion" | `tests/licensing.test.ts:257` |
| 14 days minus 1 second → blocks | "blocks promotion one second short of 14 days" | `tests/licensing.test.ts:260` |
| Invalid demotion timestamp → throws | "rejects an invalid demotion timestamp" | `tests/licensing.test.ts:263` |

### 2b. `evaluateLicense` — R-P1-1 block, `describe` at line 379

| Case | Test | Location |
|---|---|---|
| Demotion stamps `lastDemotionAt = now`, reason `DEMOTION_BRIER` | T-01 | `tests/licensing.test.ts:412` |
| Demotion overwrites a stale `lastDemotionAt` | T-02 | `tests/licensing.test.ts:419` |
| Demotion from ASSISTED → SHADOW stamps `lastDemotionAt` | T-03 | `tests/licensing.test.ts:426` |
| Promotion preserves an existing `lastDemotionAt` | T-04 | `tests/licensing.test.ts:432` |
| Promotion with undefined `lastDemotionAt` stays undefined | T-05 | `tests/licensing.test.ts:440` |
| **Cooldown blocks at T+13d, reason `COOLDOWN_14D`, `lastDemotionAt` preserved** | **T-06** | **`tests/licensing.test.ts:446`** |
| Cooldown boundary T+14d minus 1 ms blocks | T-07 | `tests/licensing.test.ts:454` |
| Cooldown boundary T+14d exactly allows → AUTONOMOUS, `PROMOTION_AUTONOMOUS` | T-08 | `tests/licensing.test.ts:461` |
| Cooldown expired T+15d allows | T-09 | `tests/licensing.test.ts:468` |
| Cooldown uses the LATEST demotion only | T-10 | `tests/licensing.test.ts:475` |
| A demoting call does not also promote (guard: full set would pass AUTONOMOUS) | T-10b | `tests/licensing.test.ts:483` |
| Undefined `lastDemotionAt` allows promotion (legacy path) | T-11 | `tests/licensing.test.ts:506` |
| Null / invalid `lastDemotionAt` throws | T-12, T-13 | `tests/licensing.test.ts:511`, `:516` |
| Future `lastDemotionAt` (clock skew) blocks promotion | T-14 | `tests/licensing.test.ts:523` |
| Cooldown-hold reason is `COOLDOWN_14D`, distinct from `NO_CHANGE` | T-18 (cooldown) | `tests/licensing.test.ts:589` |
| Policy validation: bad `noDemotionDaysForAutonomous` rejected; 7-day window positive control promotes | T-23 | `tests/licensing.test.ts:651` |

### 2c. Writer level — `tests/license-writer.test.ts`

| Case | Test | Location |
|---|---|---|
| Demotion → cooldown-expired promotion round-trips through `writeLicenseChange` + `InMemoryLicenseStore`; `lastDemotionAt` preserved on the stored row; `reason` equals latest event reason | T-19 | `tests/license-writer.test.ts:88` |
| `lastDemotionAt` survives the round-trip; undefined stays absent, not null | T-20 | `tests/license-writer.test.ts:179` |

### 2d. What the covered set does NOT prove

None of the above goes through `src/handlers/resolve.ts`. The following
handler-level behaviours are therefore **untested**, and a bug in any of them
would be invisible to the whole current suite:

1. `resolveDoneIssue` actually **loads** the stored License (with
   `lastDemotionAt`) instead of falling back to `freshLicense` (SHADOW).
   Every existing resolve test starts from an empty store, so a handler that
   ignored the stored row would still pass T-42–T-49.
2. A `COOLDOWN_14D` outcome is **persisted** — License row written with reason
   `COOLDOWN_14D` **and** a LicenseEvent `ASSISTED → ASSISTED` with reason
   `COOLDOWN_14D` via the two-step writer (event first, then License).
   T-19 covers the writer with a hand-built event; no test has the handler
   produce a `COOLDOWN_14D` event+row.
3. `lastDemotionAt` is **preserved (not re-stamped, not cleared)** by the
   handler path on a cooldown hold and on the boundary promotion.
4. The exact-14-day boundary holds through the full path: store load →
   `toResolved` evidence build → `evaluateLicense` (`>=`) → write.
   T-08 covers the boundary only at the engine.

## 3. Missing cases

| # | Missing case | Why it matters |
|---|---|---|
| M1 | **T-117**: `resolveDoneIssue` with a seeded demoted ASSISTED license (demotion 13 days ago) + a Done resolution whose evidence would otherwise pass AUTONOMOUS → stays ASSISTED, reason `COOLDOWN_14D`, License row + event written with that reason | The P4d core case. Proves (2d-1) and (2d-2). |
| M2 | **T-118**: same setup, demotion exactly 14 days ago → promotes to AUTONOMOUS, reason `PROMOTION_AUTONOMOUS`, `lastDemotionAt` preserved | The boundary release through the handler. Proves (2d-3) and (2d-4); guards against a handler-level off-by-one (e.g. handler passing a different `now`, or re-stamping `lastDemotionAt`). |

No further cases are needed. In particular a third handler test at
"T+14d minus 1 ms" is **not** required: T-07 already covers the 1 ms boundary
at the engine, and the handler adds no time arithmetic of its own — it passes
`deps.now` straight into `evaluateLicense` (`src/handlers/resolve.ts:231–236`).
T-117 + T-118 are the complete missing set.

## 4. Spec for T-117 / T-118

### 4a. Placement and reuse (no new fakes needed)

- **File**: append to `tests/p2-trigger.test.ts`, in (or just after) the
  `resolveDoneIssue (T-42–T-49)` describe (line 411). That file already has
  everything the tests need; do not create a new file or duplicate the fakes.
- **Reuse verbatim**: `makeStore()`, `makeDeps()`, `mkRow()`, `mkIssue()`,
  `NOW`, `AGENT_LABEL`, `CATEGORY_ID`, `DAY_MS` from that file.
  `makeDeps` already exposes the store as `deps._licenseStore`
  (`InMemoryLicenseStore`); seed the license with
  `await deps._licenseStore.saveLicense(...)` **before** calling
  `resolveDoneIssue`.
- `NOW` in this file is `new Date('2026-12-01T00:00:00.000Z')` (line 193) —
  **all timestamps below are relative to this `NOW`**, not to the
  `2026-11-30T17:00` `NOW` in `tests/licensing.test.ts`.
- The evidence seeding reuses the T-49 pattern exactly (20 seeded RESOLVED
  rows + one live PENDING row). Do **not** substitute fixtureA: the T-49 file
  header (lines 10–14) records that fixtureA + one ordinary hit fails BSS by
  −0.0004 and can never promote.

### 4b. Seeded License row (both tests; only `lastDemotionAt` differs)

```ts
await deps._licenseStore.saveLicense({
  agentId: AGENT_LABEL,            // 'earned-estimator' — see trap (4e-1)
  categoryId: CATEGORY_ID,         // 'story_point_estimation'
  level: 'ASSISTED',
  n: 20,
  nLive: 20,
  hitRate: 0.9,
  wilsonLow: 0.738933,
  brier: 0.02725,
  bss: 0.697222,
  naiveHit: 0.5,
  lastDemotionAt: '2026-11-18T00:00:00.000Z',  // T-117: NOW − 13d exactly
  // T-118:          '2026-11-17T00:00:00.000Z'  // NOW − 14d exactly
  reason: 'DEMOTION_BRIER',
  updatedAt: '2026-11-18T00:00:00.000Z',        // T-118: '2026-11-17T00:00:00.000Z'
});
```

The seeded `n`/`nLive`/evidence numbers are overwritten by `evaluateLicense`
from the evidence set; they only need to be plausible. `lastDemotionAt` is
the actual input under test; `reason` is overwritten by the evaluation result.

### 4c. Evidence set construction (both tests — identical)

Live-shaped data only: real `ForecastRow`s resolved through `toResolved`
(`src/handlers/resolve.ts`), no P0/skeleton rows in the counts
(all seeded rows carry `mode: 'live'`, `visibility: 'HIDDEN'`, `naivePoints`).

1. **20 seeded RESOLVED rows — the fixtureB pattern, copied from T-49**
   (`tests/p2-trigger.test.ts`, T-49 body): 18 hits @ confidence 0.95
   (`naivePoints` 5 for `i < 10`, 1 otherwise), 2 misses @ 0.5 (`naivePoints` 5);
   `points: 5`; `finalPoints` 5 on hits, 13 on misses;
   `brier: (confidence − (hit ? 1 : 0)) ** 2`; `created: 2026-11-30T09:00:00.000Z`;
   `resolvedAt: 2026-11-30T10:00:00.000Z + i * 60_000`. Seed with
   `store.seed(\`seed-${i}\`, mkRow({ issueKey: \`TEST-10${i}\`, ... }))` exactly
   as T-49 does. (Each test gets a fresh store, so reusing T-49's issue keys
   is safe.)
2. **One live PENDING row** to resolve: `store.seed('fc_live', mkRow({
   issueKey: 'TEST-201', points: 5, confidence: 0.85 }))` — `mkRow` defaults
   give `mode: 'live'`, `visibility: 'HIDDEN'`, `created: NOW_MS − 1000`.
   (Use a fresh issue key, e.g. `TEST-201` for T-117 and `TEST-202` for T-118;
   T-49 already uses `TEST-200`.)
3. **Deps**: `makeDeps(store, { issues: new Map([['TEST-201',
   mkIssue('TEST-201', 'Done', 5)]]), finals: [5, 5, 8, 3, 5] })`.
   The finals `[5, 5, 8, 3, 5]` give median 5, so the new row resolves as a
   hit with `naivePoints: 5`, `brier: 0.0225`, `resolvedAt: NOW`.
4. **Call**: `const out = await resolveDoneIssue('TEST-201', deps);`

**Verified arithmetic for the resulting 21-row evidence set** (recomputed for
this audit with `wilsonZ: 1.64`, `minLiveForAutonomous: 15`,
`naiveMarginAutonomous: 0.05`, `bssMinForAutonomous: 0.05` from
`src/config/policy.default.ts`):

| Quantity | Value | Gate |
|---|---|---|
| `nTotal` / `nLive` | 21 / 21 | ≥ 15 ✓ |
| `hitRate` | 19/21 = 0.904762 | — |
| `wilsonLow` | 0.749744 | ≥ `naiveHit + 0.05` = 0.573810 ✓ |
| `naiveHitRate` | 11/21 = 0.523810 | — |
| `meanBrier` / `brierRef` | 0.027024 / 0.086168 | — |
| `bss` | 0.686382 | ≥ 0.05 ✓ |
| **passesAutonomous** | **true** | — |

So the evidence genuinely would promote — the only thing standing between
ASSISTED and AUTONOMOUS is the cooldown. (T-49's own comment confirms the
same set "promotes cleanly (BSS 0.686, Wilson 0.75 vs naive 0.52)".)

**Demotion guard (must hold, else the test demotes instead of cooling down):**
the last-10 live window by `resolvedAt` is seeded rows `i = 11..19`
(7 hits @ 0.95, 2 misses @ 0.5) + the new 0.85 hit → `r10 = 0.8`,
`meanBrier10 = 0.054 < ref10 = 0.16` → **no demotion**. If the seeded set or
the new row's confidence were changed, re-verify this window first; a
demotion would send the license to SHADOW with reason `DEMOTION_BRIER` and
mask the cooldown entirely.

**Recommended setup-guard assertions** (same style as T-10b in
`tests/licensing.test.ts:483`, which asserts the gate preconditions before
the call): before calling `resolveDoneIssue`, build the expected evidence
with `computeEvidence` over the 21 `toResolved` rows and assert
`nLive >= 15`, `wilsonLow >= naiveHitRate + 0.05`, `bss >= 0.05`. This makes
a future fixture edit fail loudly at the guard instead of silently changing
which branch the test exercises.

### 4d. Exact assertions

**T-117 — demotion 13 days ago (`lastDemotionAt: '2026-11-18T00:00:00.000Z'`):**

```ts
expect(out.resolved).toBe(1);
expect(out.licenseLevel).toBe('ASSISTED');
expect(out.licenseReason).toBe('COOLDOWN_14D');
expect(out.error).toBeUndefined();
// The resolution itself succeeded — only the promotion was blocked.
expect(store.get('fc_live')?.status).toBe('RESOLVED');
expect(store.get('fc_live')?.naivePoints).toBe(5);
const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
expect(lic?.level).toBe('ASSISTED');
expect(lic?.reason).toBe('COOLDOWN_14D');
expect(lic?.lastDemotionAt).toBe('2026-11-18T00:00:00.000Z'); // unchanged, NOT re-stamped to NOW
expect(lic?.n).toBe(21);
expect(lic?.nLive).toBe(21);
expect(lic?.updatedAt).toBe('2026-12-01T00:00:00.000Z');
expect(lic?.hitRate).toBeCloseTo(0.904762, 5);
expect(lic?.wilsonLow).toBeCloseTo(0.749744, 5);
expect(lic?.bss).toBeCloseTo(0.686382, 5);
expect(lic?.naiveHit).toBeCloseTo(0.52381, 5);
const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
expect(events).toHaveLength(1);
expect(events[0].from).toBe('ASSISTED');
expect(events[0].to).toBe('ASSISTED');
expect(events[0].reason).toBe('COOLDOWN_14D');
```

**T-118 — demotion exactly 14 days ago (`lastDemotionAt: '2026-11-17T00:00:00.000Z'`):**

Same setup, except the seeded `lastDemotionAt`/`updatedAt` are
`'2026-11-17T00:00:00.000Z'` and the live issue key is `TEST-202`. Assertions:

```ts
expect(out.resolved).toBe(1);
expect(out.licenseLevel).toBe('AUTONOMOUS');
expect(out.licenseReason).toBe('PROMOTION_AUTONOMOUS');
expect(out.error).toBeUndefined();
const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
expect(lic?.level).toBe('AUTONOMOUS');
expect(lic?.reason).toBe('PROMOTION_AUTONOMOUS');
expect(lic?.lastDemotionAt).toBe('2026-11-17T00:00:00.000Z'); // preserved, not cleared
expect(lic?.n).toBe(21);
expect(lic?.nLive).toBe(21);
const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
expect(events).toHaveLength(1);
expect(events[0].from).toBe('ASSISTED');
expect(events[0].to).toBe('AUTONOMOUS');
expect(events[0].reason).toBe('PROMOTION_AUTONOMOUS');
```

(Evidence-number assertions `hitRate`/`wilsonLow`/`bss`/`naiveHit` may be
repeated in T-118 as in T-117; they are identical since the evidence set is
identical.)

### 4e. Traps for the test author

1. **Wrong `agentId` is the most likely authoring mistake.** `resolve.ts`
   loads the license with `getLicense(agentLabel, CATEGORY_ID)` where
   `agentLabel` is `AGENT_LABEL = 'earned-estimator'`. The `lic()` helper in
   `tests/licensing.test.ts` uses `'rovo:earned-estimator'`. Copying that id
   verbatim seeds the row under the wrong key: the handler falls back to
   `freshLicense` (SHADOW), the test promotes SHADOW → ASSISTED with reason
   `PROMOTION_ASSISTED`, and fails — misleadingly. Seed with
   `agentId: AGENT_LABEL`.
2. **Seeded rows must be `mode: 'live'`** (the `mkRow` default). Seeding them
   as `backtest` (or with no mode — `toResolved` defaults missing mode to
   `backtest`) drops `nLive` to 1, `passesAutonomous` fails, and the outcome
   is `ASSISTED` with reason `NO_CHANGE` — the test would fail on the reason
   assertion, but for the wrong branch. The `reason === 'COOLDOWN_14D'`
   assertion is what distinguishes a real cooldown block from an
   evidence-short hold; keep it.
3. **All seeded rows must be `visibility: 'HIDDEN'`** with `naivePoints`
   present. A VISIBLE row is excluded from evidence; a counted row without
   `naivePoints` makes `evaluateLicense` throw and the handler fail closed
   with `error` set and no License row (T-48 covers that path already).
4. **Do not seed via `KvsLicenseStore`** (as T-51/T-53 do for
   `actionLicense`/`actionPropose`). `resolveDoneIssue` in `makeDeps` uses
   the `InMemoryLicenseStore` exposed as `deps._licenseStore`.
5. **Do not reuse `TEST-200`** as the live issue key (T-49 uses it). Fresh
   store per test makes collisions harmless in practice, but a distinct key
   (`TEST-201`/`TEST-202`) keeps failures attributable.
6. **Keep the demotion-window guard in mind** (§4c): any change to the
   fixture or the new row's confidence must re-verify `meanBrier10 < ref10`
   on the last 10 live rows, or the test will demote to SHADOW instead of
   exercising the cooldown.

### 4f. Helpers / fakes needed

None new. Everything is already in `tests/p2-trigger.test.ts` (`makeStore`,
`makeDeps`, `mkRow`, `mkIssue`, `InMemoryLicenseStore` via `deps._licenseStore`).
The only new code is a small local seeding helper for the 20 fixtureB rows
(extract the loop out of T-49 or duplicate its ~25 lines) plus the one-line
`saveLicense` seed per test. No source changes are needed: the production
path already implements the rule; these tests only exercise it.
