# R-P1-1 — Technical Proposal: Extend `License` with `status`, `reason`, `lastDemotionAt`

| Field | Value |
|---|---|
| Proposal ID | R-P1-1 |
| Status | **HOLD — NOT APPROVED.** This document is a proposal only. No freeze is opened, no code is changed. |
| Date | 1 Dec 2026 (WIB) |
| Baseline | P0 freeze `9086f8a` (docs `12d1978` on code `22ad425`); P1 HEAD `5e8f51d` (12 commits, CI green, 105 tests) |
| Frozen interface under decision | `License` type, `src/core/domain/types.ts:46-58` (freeze doc §2.5) |
| Author | R-P1-1 proposal author (subagent). No Lebrel call was made for this proposal. |
| Reopen procedure | Freeze doc §8: Owner approval → change note → code change → doc update + version bump → full regression → commit `freeze: <scope> — v<N>` → push + GitHub Actions green → re-freeze. |

## 0. Summary and recommendation

**Revision history.** Rev 1 (1 Dec 2026): initial proposal. Rev 2 (1 Dec 2026, audit-driven): Lebrel audit returned APPROVE-WITH-FIXES (2 blockers, 6 major, 4 minor). This revision fixes: B1 — `reason` is now a parameter of `nextLicense` (§1.4, §3.4 step 3, test T-18b); B2 — T-19 scoped to successful writer transactions, failure-window test T-19b added (§2.2, §2.4, §6.5); M1 — §0 relabelled to the honest scope (two stored fields, one computed); M2 — `status` for non-SHADOW levels gated on D-OPEN-1 (§1.2, §2.1, §2.5); M3 — `licenseStatus` rewritten for D-OPEN-1 option (ii) with the `nLive` pinning (§2.1, §7 A6); M5 — test T-23 added (§6.5); wording fixes — NEE literal (§1.3, §6), `actionLicense` count (§2.1), §1.4/§6 agreement, orphaned-event wording (§2.2); plus clarifications from audit M6 (P0 stub vs P1 code, §3.2), M4 (test T-10b), and minors m1–m4 (§3.3, §5.1, §6.3 note, T-22). No code was changed; no freeze was opened.

**The proposal under decision:** add three ADDITIVE optional fields to the frozen
`License` type (`src/core/domain/types.ts:46-58`):

```ts
status?: 'OK' | 'NOT_ENOUGH_EVIDENCE';
reason?: string;
lastDemotionAt?: string;   // ISO 8601 UTC timestamp of the most recent demotion
```

**Recommendation (read this first): approve a TWO-STORED-ONE-COMPUTED variant —
`lastDemotionAt` and `reason` stored, `status` computed — not the full three-field
stored variant.** (It is 'reduced' only relative to storing all three fields; the
honest scope is two stored fields, one computed — see §5.2.)

| Field | Verdict | Why (one line) |
|---|---|---|
| `lastDemotionAt` | **STORE on `License` (mandatory)** | Correctness-critical and not derivable from anything the evaluator can see. Without it, `evaluateLicense` cannot enforce the blueprint §3.6 "no demotion in the last 14 days" rule itself (D-P1-3). This is the only field of the three that MUST be stored. |
| `status` | **COMPUTE, do not store as source of truth** | It is a pure function of `(level, n, nLive, policy minima)` — all already on the stored `License` row. Storing it risks staleness when policy minima change; a single shared helper (`licenseStatus(license, policy)`) prevents the consumer drift the codebase already suffers from (F2/F3). If the Owner wants the field on the type for API ergonomics, add it as optional and populate it at READ time from the helper — never persist it as truth. |
| `reason` | **STORE as a denormalised copy; `LicenseEvent.reason` is the source of truth** | The reason is known only inside `evaluateLicense` at transition time. It is not computable from the `License` row after the fact; it IS computable from the `LicenseEvent` log (latest event), but P0/P1 write no events. The copy must be written atomically with the event by P2, and a test must assert the two agree. |

**What approval of the recommended variant changes:** two optional fields on the frozen
type (`lastDemotionAt?: string` and `reason?: string` — the latter a denormalised copy
of the latest `LicenseEvent.reason`, §2.2), the `nextLicense` constructor
setting/preserving them (`src/core/licensing/evaluate.ts:270-287`, gaining a `reason`
parameter — §1.4), the 14-day check moved inside `evaluateLicense` (it currently lives
in the detached helper `passesNoDemotionWindow`, `evaluate.ts:237-246`, which the caller
must remember to call — D-P1-3), plus the `licenseStatus` helper (§2.1, computed, not
stored). The frozen `evaluateLicense` SIGNATURE does not change. The
behaviour change is real but intended: an ASSISTED agent with a demotion inside 14
days will no longer be promoted to AUTONOMOUS by `evaluateLicense` itself (today it
is promoted and the caller must catch it — if the caller forgets, the promotion is
silently invalid; Lebrel review finding 2).

**What approval of the FULL three-field variant would additionally cost:** one more
persisted derived value (`status`) that can go stale or diverge from its source
(policy minima). The cost is small (one optional enum attribute, re-derived on every
evaluation per §2.4 rule 4), but it is pure cost with no correctness gain over the
recommended variant. If the Owner prefers the full variant for API simplicity, it is
safe — the fields are additive and optional — provided the staleness rules in §2.4 are
adopted with it.

**Open decisions the Owner must settle with this proposal (see §2.5, §3.5, §4.5):**
- **D-OPEN-1:** the NEE threshold for non-SHADOW levels (finding 17) — the blueprint
  never defines which minimum applies to ASSISTED/AUTONOMOUS. Until defined,
  `status` cannot be computed for those levels, and the §1.2 finding-17 benefit for
  non-SHADOW levels is gated on this decision (test T-17 stays blocked; see §2.5).
- **D-OPEN-2:** "14 hari" = 14 × 24h periods (existing helper) vs calendar days.
  Recommend ratifying 24h periods.
- **D-OPEN-3:** a `null` (not absent) `lastDemotionAt` — recommend throw
  (fail-closed), consistent with the codebase's narrowing style.

**Assumptions and UNVERIFIED items** are collected in §7. The two material ones:
(A1) Forge KVS omits `undefined` attributes on write (sparse attributes) —
UNVERIFIED, P2 must test the round-trip; (A2) P2 will persist `LicenseEvent` rows
(blueprint §6 entity) — without them, `reason` has no audit source of truth.

---

## 1. Why the three fields are needed

### 1.1 `lastDemotionAt` — correctness-critical (the 14-day rule)

**The rule.** Blueprint §3.6, AUTONOMOUS row (line 142): promotion to AUTONOMOUS
requires "`n_live ≥ 15` (live-shadow saja) **dan** `wilsonLow ≥ naiveHit + 0.05`
**dan** `BSS ≥ 0.05` **dan** tanpa demosi 14 hari terakhir". The policy constant
is `noDemotionDaysForAutonomous: 14` (`src/config/policy.default.ts:20`; also
blueprint Lampiran A line 991). The state machine (§5.5) shows the demotion
transitions AUTONOMOUS → ASSISTED and ASSISTED → SHADOW.

**The gap (D-P1-3).** The frozen `EvaluateInput` (`evaluate.ts:42-47`) carries
`{current: License; resolved: unknown; policy: unknown; now: Date}` — no demotion
history. The frozen `License` (`types.ts:46-58`) has no demotion timestamp. So
`evaluateLicense` (`evaluate.ts:289-353`) implements only the three checkable
AUTONOMOUS conditions (n_live, Wilson vs naive+margin, BSS) and documents the
missing check in a comment at the AUTONOMOUS branch (`evaluate.ts:338-348`):
"The caller MUST check `passesNoDemotionWindow()` … BEFORE acting on this
promotion; a promotion returned here is invalid without that check."

**Why the helper is not enough.** The helper `passesNoDemotionWindow(lastDemotionAt,
now, days)` (`evaluate.ts:237-246`) is correct in isolation (Lebrel review,
"Correctness confirmed": "`>=` on the exact ms window — correct for 'at least 14
days'"), but it is DETACHED: nothing in the code calls it, nothing forces the
caller to call it, and nothing supplies its first argument. The Lebrel review
finding 2 (MAJOR) states this plainly: "a caller that forgets the helper silently
promotes a just-demoted agent back to AUTONOMOUS." The failure mode is silent
promotion of an agent that was demoted days ago — exactly the trust violation the
licence exists to prevent. A precondition that lives only in a comment is not
enforced.

**Why the field fixes it.** If `License` carries `lastDemotionAt`, `evaluateLicense`
can read it from `input.current` (which it already receives), call the helper
internally, and withhold the AUTONOMOUS promotion itself. The check moves from
"caller discipline" to "function invariant". No signature change is needed: the
frozen signature `evaluateLicense(input: EvaluateInput): License` already takes
the full `License` as `current` (freeze doc §2.5; D-P1-2). This is the only one of
the three fields that changes what the function can ENFORCE — hence
correctness-critical, not ergonomic.

**What `lastDemotionAt` is, precisely.** The `now` (UTC ISO string) of the
`evaluateLicense` call that returned a lower level than `current.level`. It is set
by `nextLicense` (the sole `License` construction site — see §1.4) when the new
level is lower than the old level, and preserved unchanged otherwise. It is NOT
the time of the last demotion *event in Jira* or the last *forecast* — it is the
time of the last *level decrease decided by the licensing engine*. Its companion
audit record is the `LicenseEvent` row for that transition, whose `createdAt`
must equal it (invariant, §3.4).

### 1.2 `status` — ergonomic, plus the finding-17 extension

**The rule.** Blueprint §3.6 (line 146): "Bukti kurang (`n` di bawah minimum) →
status `NOT_ENOUGH_EVIDENCE`; level tidak berubah, UI menampilkan sisa sampel
yang dibutuhkan." The blueprint §7 pseudocode returns
`{level, status, evidence, reason}` with `status: 'OK' | 'NOT_ENOUGH_EVIDENCE'`
(line 438) and returns NEE for SHADOW below the minimum (line 444:
`if (all.length < args.policy.minForAssisted && args.current === 'SHADOW')`).

**What it enables.** A consumer (dashboard, `actionLicense`, gate diagnostics) can
display "not enough evidence — need N more" WITHOUT re-deriving the verdict from
`(old level, new level, n)` (the D-P1-2 derivation). The derivation is fragile:
the Lebrel review finding 2 already falsified part of it ("the derivability claim
in D-P1-2 is false for the demotion case" — a level decrease from AUTONOMOUS→
ASSISTED vs ASSISTED→SHADOW cannot be distinguished from "held" when `n` is
unchanged; the P1 build log records this as REJECTED with reason, but the
underlying point stands: derivations from `(old, new, n)` are lossy).

**Finding 17 (the extension).** Lebrel review finding 17 (MINOR): the NEE early
return in `evaluateLicense` (`evaluate.ts:304-306`) triggers ONLY when
`current.level === 'SHADOW'`. An ASSISTED or AUTONOMOUS agent whose `n` has fallen
below the minimum (e.g. after a data purge) falls through to demotion/promotion
checks, fails the `nTotal >= min` gates, and HOLDS its level with no status
signal. The outcome (hold) is correct; the signal (status) is missing. The
build-log R-P1-1 entry (extension 2026-12-01 00:11 WIB) records this as the
reason `status` would also surface NEE for non-SHADOW levels. **But see D-OPEN-1
(§2.5): the blueprint never defines WHICH minimum applies to a non-SHADOW level,
so this extension is not computable until the Owner defines it. This gates the
benefit claimed in this section: until D-OPEN-1 is ratified, `status` is defined
only for SHADOW, and the field does not deliver the finding-17 benefit for
ASSISTED/AUTONOMOUS. The recommended variant therefore ships `status` as
SHADOW-only until D-OPEN-1 is ratified; test T-17 (§6.5) stays blocked until
then. The Owner is asked to decide D-OPEN-1 together with the field, not
after it.**

**Verdict on need: ergonomic, not correctness-critical.** Nothing about the
licence's enforcement depends on `status` — the level IS the enforcement
(`gate` reads only `license.level`, `evaluate.ts:439`). `status` exists so
consumers can show the right message. That is why §2 recommends computing it
rather than storing it.

### 1.3 `reason` — auditability (why the level is what it is)

**The rule.** Blueprint §7 pseudocode returns a `reason` string on every path:
`'DEMOTION_BRIER'`, `'PROMOTION_ASSISTED'`, `'PROMOTION_AUTONOMOUS'`,
`'NO_CHANGE'`, and `` `need ${args.policy.minForAssisted - all.length} more` ``
for NEE (line 444 — the deficit, `minForAssisted − n`, not the count `n`). Blueprint
§3.6: "Setiap perubahan level menulis `LicenseEvent` dengan bukti." The frozen
`LicenseEvent` type already carries `reason: string` and `evidence:
Record<string, number>` (`types.ts:60-68`).

**What it enables.** A reader of a `License` (dashboard, audit, `actionLicense`)
can answer "why is this agent ASSISTED?" without replaying the evaluation. Today
the reason exists only transiently inside `evaluateLicense` and is then LOST: the
function returns a bare `License`, and no `LicenseEvent` row is written anywhere
in P0/P1 (grep: `LicenseEvent` appears only in `types.ts:60` and in comments in
`evaluate.ts:12,235,342`). The level transition is the only surviving signal
(D-P1-2), and as §1.2 notes, that signal is lossy.

**Verdict on need: auditability, not enforcement.** The gate and the level do not
need `reason`. Humans and auditors do. That is why §2 recommends storing it only
as a denormalised copy of the `LicenseEvent.reason` (the source of truth), not as
an independent fact.

### 1.4 Where the fields are set (mechanics — read before §2–§6)

`nextLicense(current, level, ev, now)` (`evaluate.ts:270-287`) is the SOLE
construction site for `License` values: every return path of `evaluateLicense`
goes through it (lines 305, 328, 337, 350, 352). It currently rebuilds the row
from `current.agentId`/`categoryId` + the fresh evidence — it does NOT copy any
other field from `current`. Therefore, under this proposal, `nextLicense` must
gain exactly three behaviours (no other writer exists in P1):

1. **Demotion detection:** `level < current.level` (in the order
   SHADOW < ASSISTED < AUTONOMOUS) → set `lastDemotionAt = now.toISOString()`.
   Otherwise preserve `current.lastDemotionAt` (including `undefined`).
2. **Reason — new parameter (B1 fix).** `nextLicense` gains a fifth parameter,
   `reason: string`, passed by the calling branch:
   `nextLicense(current, level, ev, now, reason)`. The reason is set from this
   parameter, NOT derived inside `nextLicense` — it cannot be: the NEE path
   (`evaluate.ts:305`) and the SHADOW-hold path (`evaluate.ts:352`) call
   `nextLicense` with identical `(current, level, ev, now)` arguments, as do the
   cooldown-hold and the evidence-hold at ASSISTED, so only the caller can
   distinguish them. The parameter is a LOCAL signature change: `nextLicense`
   is module-local (not exported, `evaluate.ts:270`) and is NOT among the frozen
   signatures (freeze doc §2.5 freezes only `snapshot`, `lockContract`,
   `evaluateLicense`, `gate`) — the frozen `evaluateLicense` signature is
   untouched. The rejected alternative — having `evaluateLicense` set `reason`
   on the returned object after the `nextLicense` call — would break the
   sole-construction-site claim by creating a second writer. Each of the five
   return paths passes its branch literal (NEE / demotion / promotion / hold —
   see the reason literals in §6); test T-18b (§6.5) pins that the parameter is
   honoured.
3. **Status population:** set `status` from the helper in §2.1 if the Owner
   approves the field (computed at construction from the returned row + current
   policy; never copied forward from `current.status` — §2.4 rule 4).

`narrowLicense` (`evaluate.ts:176-189`) must accept the new optional fields when
present and validate them (string; ISO date for `lastDemotionAt`; enum member for
`status`) — see §3.5 for the null/invalid rules. `gate` needs no change (it reads
only `license.level`, `evaluate.ts:439`); `actionLicense` needs no change for the
type addition (it never reads a `License` — see §5).

---

## 2. Computed vs stored: `status` and `reason`

### 2.1 `status` — COMPUTE (recommended). Verdict: do not store as source of truth.

**It is computable.** The stored `License` row already carries everything the
rule needs: `level`, `n` (= `ev.nTotal`, HIDDEN-counted — `nextLicense`,
`evaluate.ts:274`), `nLive`, plus the policy minima (`minForAssisted: 20`,
`minLiveForAutonomous: 15`, `policy.default.ts:12-13`). The computation is a
pure function:

```ts
// Proposed helper (core, pure — no storage, no I/O).
// Implements D-OPEN-1 option (ii) (§2.5): each level is checked against its
// own entry minimum. Valid ONLY if the Owner ratifies (ii); if the Owner
// picks (i), the helper collapses to the first line (SHADOW-only) and
// finding 17 stays open by decision.
licenseStatus(license: License, policy: Policy): 'OK' | 'NOT_ENOUGH_EVIDENCE'
  = license.level === 'SHADOW' && license.n < policy.evidence.minForAssisted
    ? 'NOT_ENOUGH_EVIDENCE'
  : license.level === 'ASSISTED' && license.n < policy.evidence.minForAssisted
    ? 'NOT_ENOUGH_EVIDENCE'
  : license.level === 'AUTONOMOUS' && license.nLive < policy.evidence.minLiveForAutonomous
    ? 'NOT_ENOUGH_EVIDENCE'
  : 'OK';
```

**What `nLive` counts (pinning).** The blueprint is inconsistent here: §3.6 (line
142) requires `n_live ≥ 15` '(live-shadow saja)', but §7 pseudocode (line 440)
computes `live = all.filter(f => f.mode === 'live')` (mode live only) and passes
`live.length` to `passesAutonomous` (line 454). This proposal PINS the P1
definition (D-P1-4, build log): `nLive` = HIDDEN forecasts with `mode === 'live'`
OR `mode === 'shadow'` — both are live-origin forecasts; `backtest` is never
live (`computeEvidence`, `evaluate.ts:190-192`). The §7 pseudocode's
mode-live-only filter is NOT followed for `nLive`. The AUTONOMOUS branch of the
helper therefore reads `license.nLive` in that pinned sense (recorded as A6, §7).

**Trade-offs.**

| | Computed (recommended) | Stored |
|---|---|---|
| Staleness | Never stale: always evaluated against the CURRENT policy minima. If the Owner re-tunes `minForAssisted` 20 → 30, every read instantly reflects it. | Stale on policy change: a row written as `OK` under minima 20 stays `OK` after the minima move to 30 until the next evaluation re-writes it. A dashboard reading the stored value would show the wrong verdict. |
| Cost | One comparison per read; negligible. | One attribute per row; negligible. |
| Auditability | The verdict is reproducible from (row + policy) at any time — an auditor recomputing from the blueprint gets the same answer. | The stored value is a snapshot; an auditor must ALSO know the policy that was in force at write time to check it. |
| Drift | One shared helper in core; every consumer (dashboard, `actionLicense`, gate diagnostics) calls the same code. | Every writer must set it correctly on every path (5 return paths in `evaluateLicense`); a missed path writes a wrong status. |
| Failure mode | A consumer that forgets the helper shows no status (missing signal, visible). | A consumer that trusts a stale stored status shows a WRONG status (silent). |

**The decisive argument is the codebase's own history.** The two existing
"derived strings stored/computed in the wrong place" are flags F2 and F3:
`actionPropose` returns a hardcoded `"Evidence: 0/20"` (`actions.ts:109`) and
`actionLicense` counts PENDING **or** RESOLVED rows but calls them "scored"
(`actions.ts:114`, message at `:120`). Both are stale/derived values maintained by hand in a
handler. Storing `status` repeats that pattern. A single pure helper in core is
the fix the codebase has already learned it needs.

**If the Owner still wants the field on the type** (e.g. so the `actionLicense`
JSON response can carry it without an extra call): add `status?` as optional and
populate it AT READ TIME from `licenseStatus()` — in `actionLicense` (P2) and in
the P2 license writer — never as a persisted source of truth, and document that
in the field's comment. The stored row must not be the authority for `status`.

### 2.2 `reason` — STORE as a denormalised copy (recommended); `LicenseEvent.reason` is the source of truth.

**It is NOT computable from the `License` row.** The row carries `level`, `n`,
`nLive`, evidence numbers, `updatedAt` — none of which records WHY the level
changed. The reason requires (previous level, evidence at transition time), i.e.
the transition itself. Two possible sources:

- **(a) The `LicenseEvent` log.** The frozen `LicenseEvent` type
  (`types.ts:60-68`) has `reason: string`, `from`, `to`, `evidence`, `createdAt`.
  The reason of the current level = the `reason` of the LATEST event for
  `(agentId, categoryId)`. This is computable — IF events are persisted and
  queryable by `(agentId, at)` (blueprint §6 storage table requires that index).
  In P0/P1, no event is ever written (see §1.3), so this source does not exist
  yet. It will exist once P2 implements the license writer (blueprint §6).
- **(b) The `License` row itself.** Only `evaluateLicense` knows the reason at
  transition time. If it does not write it onto the returned `License`, the
  information is destroyed at return.

**Trade-offs.**

| | Compute from latest event (a) | Denormalised copy on `License` (b, recommended) |
|---|---|---|
| Source of truth | Single: the event log. No divergence possible. | Dual: event + copy. Divergence possible if one write fails. |
| Read cost | One indexed event query per License read (`(agentId, at)` DESC, limit 1). | Zero extra reads: the field rides on the License row. |
| Availability | Only once P2 persists events. Until then, reason is unrecoverable. | Available as soon as `evaluateLicense` returns it — including in P1 tests and in the P2 writer's own write path. |
| Consumers | Dashboard/`actionLicense` must have event-log access (they read the License row today; the event index is a new read path). | Consumers read the License row as today; no new read path. |
| Failure mode | Missing event → no reason (visible gap). | Divergent copy → wrong reason shown (silent) unless the atomicity rule below is enforced. |

**Recommendation: (b) with a hard atomicity rule.** `nextLicense` sets
`reason` from the `reason` parameter passed by the calling branch (literals in
§6; see §1.4). P2's license writer MUST write the `LicenseEvent` row FIRST
(with the same reason string), then the `License` row. If the License write
fails, the orphaned event is detectable but the T-19 copy invariant is
TRANSIENTLY violated: the latest event carries the NEW reason while the stored
`License` still shows the OLD reason. What is NOT violated is the License row's
internal consistency — its level and reason still agree, both from the last
successful evaluation — and no level from a failed evaluation is ever shown. The
divergence lasts at most until the next successful writer transaction, which
rewrites both rows consistently (test T-19b, §6.5). The event-first order is
kept, not reversed: the mirror failure window (License written first, event
write fails) would show the new reason with NO event at all — violating T-19
the same way while ALSO losing the audit trail, which is worse. A test must
assert `License.reason === latest LicenseEvent.reason` after every successful
writer transaction (see §6, test T-19). The field comment on the type must
state: "Denormalised copy of the latest `LicenseEvent.reason`. Source of truth
is the event log."

**Why not (a) alone:** the consumers that need `reason` (dashboard, `actionLicense`)
read the License row, not the event log, and P2's writer is the only code that
touches both. Forcing every reader to do an event lookup for a display string
is cost without benefit; the copy is one string attribute.

### 2.3 `lastDemotionAt` — STORE (mandatory). Not computable.

For completeness (this is §1.1's conclusion, restated for the verdict table):
the only alternative source is scanning the `LicenseEvent` history for the
latest `to < from` event. That is O(events) per evaluation, requires the
`(agentId, at)` index to exist, and — critically — requires events to exist at
all, which they do not in P0/P1. The `License` row is the only O(1),
always-available home for it. `passesNoDemotionWindow` already takes it as a
parameter (`evaluate.ts:238`) precisely because the evaluator cannot see history.
Store it.

### 2.4 Staleness rules (adopt with any stored field)

If the Owner approves ANY stored derived field (`status` and/or `reason` as
stored attributes), these rules are part of the approval:

1. The field is written ONLY by `nextLicense` (sole construction site) — never
   by handlers, the dashboard, or P2 ad-hoc code.
2. The field is a snapshot of the transition that produced the row; it is
   NEVER updated independently of a level/evidence re-evaluation.
3. `reason` on `License` must equal the latest `LicenseEvent.reason` for the
   same `(agentId, categoryId)` after every successful writer transaction; P2's
   writer enforces event-first ordering (§2.2) and the invariant test (§6,
   T-19). In the failure window (event written, `License` write failed) the
   invariant is transiently violated — see §2.2 and test T-19b.
4. `status`, if stored, is re-derived on every `evaluateLicense` call from the
   CURRENT policy (never copied forward from `current.status`).

### 2.5 OPEN DECISION D-OPEN-1: the NEE threshold for non-SHADOW levels

**The evidence is thin here — flagging it, not guessing.** Blueprint §3.6
(line 146) states the NEE rule generically: "Bukti kurang (`n` di bawah minimum)
→ status `NOT_ENOUGH_EVIDENCE`". But the blueprint §7 pseudocode applies it
ONLY to SHADOW (line 444: `if (all.length < args.policy.minForAssisted &&
args.current === 'SHADOW')`). Neither section states which minimum applies to an
ASSISTED agent (is it `minForAssisted` = 20 on `n`, or `minLiveForAutonomous` = 15
on `nLive`?) or to an AUTONOMOUS agent. The P1 implementation follows the
pseudocode (SHADOW-only, `evaluate.ts:304-306`); Lebrel finding 17 notes the
gap without defining the threshold either.

**Consequence:** until the Owner defines the per-level minimum, `status` is NOT
computable for ASSISTED/AUTONOMOUS — neither stored nor computed. This gates the
whole §1.2 finding-17 benefit: the `status` field as recommended is SHADOW-only
until this decision is ratified, and test T-17 (§6.5) stays blocked. The Owner
is therefore asked to decide D-OPEN-1 together with the field, not after it.
The proposal therefore asks the Owner to pick one of:

- **(i) NEE stays SHADOW-only.** Non-SHADOW agents below the minimum keep
  holding with `status: 'OK'` (today's behaviour, documented as a known
  limitation). Simplest; leaves finding 17 open.
- **(ii) NEE applies at every level against that level's entry minimum.**
  ASSISTED: `n < minForAssisted` (20) → NEE. AUTONOMOUS: `nLive <
  minLiveForAutonomous` (15) → NEE. (Recommended if the Owner wants finding 17
  closed: it reuses the entry thresholds, which are the only minima the
  blueprint defines per level.)
- **(iii) NEE applies at every level against `minForAssisted` on `n`.** Simpler
  to state, but an AUTONOMOUS agent with `n = 25, nLive = 3` would report OK
  while failing its own level's live condition — misleading.

**Recommendation: (ii).** It is the only option derivable from numbers the
blueprint already defines, and it makes `status` computable at every level. If
the Owner picks (i), then `status` for non-SHADOW is always `'OK'` and finding 17
stays open by decision (record it as such). The helper in §2.1 implements (ii),
with `nLive` in the pinned D-P1-4 sense (§2.1).

---

## 3. Migration of old licenses (no `lastDemotionAt`)

### 3.1 What "old licenses" actually are — there are none stored

**There is no stored `License` row anywhere in P0.** The freeze doc §2.4 is
explicit: "No other entities exist in P0: no `agent`, `license`, `licenseEvent`,
`gateDecision`, `contract`, `reference`, or `settings` entity." `actionLicense`
(`actions.ts:112-125`) does not read a license entity — it counts forecast rows
and returns a hardcoded `licenseLevel: 'SHADOW'`. The only P0 rows are `forecast`
rows (S1: TD-2, 3 points, 0.75; S7: CLSD-6, 1 point, 0.75 — freeze doc §1) and
`smoke` rows. The blueprint §6 storage table (`license`, key
`agentId#categoryId`) is aspirational until P2 creates the entity (flag F4,
deferred to P2).

**Consequence:** there is NO data migration. No row needs a backfill, no KVS
scan, no `lastDemotionAt` default to write into existing data — because the
data does not exist. The migration is a CONSTRUCTION RULE for the first
`License` rows P2 will create, stated in §3.2–§3.4. If the Owner approves
R-P1-1, P2's license writer is the only code that ever creates a `License` row,
and it follows this rule from the first row.

### 3.2 The value for pre-change licenses: `undefined` (absent, not a sentinel)

**Rule:** every `License` constructed from pre-change evidence gets
`lastDemotionAt: undefined` — i.e. the attribute is ABSENT from the stored row,
not set to a sentinel date.

**Why `undefined` and not a sentinel.** Two candidate sentinels were considered
and rejected:

- **Epoch (`1970-01-01T00:00:00.000Z`).** Would make the 14-day check trivially
  pass — but it is a LIE in the audit log: it claims a demotion happened in
  1970. An auditor reading the row cannot distinguish "demoted in 1970" from
  "never demoted". Rejected.
- **`updatedAt` of the constructed row (i.e. "assume demoted at construction").**
  Would BLOCK the first AUTONOMOUS promotion for 14 days after P2 first
  constructs the license — punishing agents for a demotion that never happened.
  Rejected as fail-closed in the wrong direction (see §3.3).

`undefined` is honest: it means "no demotion is known". It is also the value
`passesNoDemotionWindow` already treats as "no constraint" (`evaluate.ts:242`).

**Why "no known demotion" is TRUE here, not an assumption.** A demotion can only
be decided by `evaluateLicense`. In P0 it was a stub that threw on call (freeze
doc §2.5) — so it never ran and no demotion could occur in P0. In P1 it is
implemented, with `lower()` at `evaluate.ts:328` as the sole demotion path — but
no handler calls it yet (the handler rewiring is P2 work — freeze doc §7, flags
F2/F3/F4) and no `License` entity exists, so still no demotion has occurred in
the live system. (The line numbers cite P1 code; the 'never ran' claim is about
P0 — the two versions must not be conflated.) No `LicenseEvent` row was ever
written. Therefore no agent in the system has ever been demoted, by
construction. `undefined` is the factually correct value for every pre-change
license, not a lenient default.

### 3.3 How the 14-day rule treats a missing value: fail-open (and why that is correct)

`passesNoDemotionWindow(undefined, now, days)` returns `true`
(`evaluate.ts:242`) — the promotion is allowed. This is fail-open, and for the
two populations that can carry `undefined` it is the CORRECT outcome:

| Population with `lastDemotionAt === undefined` | Why fail-open is correct |
|---|---|
| Pre-change licenses (§3.2) | No demotion could have occurred (§3.2). "No known demotion" is true. Blocking would punish a non-event. |
| Post-change licenses of agents never demoted | The agent genuinely has no demotion; the check must pass. This is the normal case for every new agent (all start SHADOW, §3.6). |

**The risk case is different:** a post-change license whose demotion event was
LOST (writer bug, event write failed). Fail-open would then wrongly allow a
promotion. That risk is mitigated, not by changing the missing-value rule, but
by the writer discipline in §2.2/§2.4 (event-first ordering + the T-19 invariant
test, with the failure window pinned by T-19b) and by the fact that the ONLY
writer of `lastDemotionAt` is `nextLicense` (§1.4) — there is no second writer
that can forget it. For the taxonomy: the future-timestamp case (§3.5) is a
third row — 'allowed by arithmetic, blocked in effect': the value is accepted
at the boundary but the check's arithmetic blocks the promotion, so it behaves
as fail-closed without a special case. Changing the missing-value
rule to fail-closed would break the normal case (every never-demoted agent would
be permanently blocked from AUTONOMOUS, since `undefined` can never become a
date without a demotion) — fail-closed on a missing value is incoherent here
because "missing" IS the normal state. The correct fail-closed behaviour is
reserved for a CORRUPT value (§3.5).

### 3.4 Exact migration step (code + data)

**Data step: none.** No rows exist; no backfill; no KVS scan. (If a future audit
finds a `license` row predating this change — e.g. written by a P2 build that
ran before approval — that row is by definition a pre-change row and is treated
per §3.2: `lastDemotionAt` absent. P2's reader must not invent a value for it.)

**Code step (to be implemented only after Owner approval, per §8):**

1. `src/core/domain/types.ts:46-58` — add the approved optional field(s) to
   `License` (see §5 for the exact diff per variant).
2. `src/core/licensing/evaluate.ts:176-189` (`narrowLicense`) — accept
   `lastDemotionAt?: string` when present; validate it is a string parsing to
   a valid date; reject `null`/non-string/non-date (throw — §3.5). Accept
   `status?`/`reason?` when present; validate enum membership / string type.
3. `src/core/licensing/evaluate.ts:270-287` (`nextLicense`) — implement §1.4:
   `nextLicense` gains a fifth `reason` parameter (a local signature change —
   `nextLicense` is module-local, not a frozen signature, freeze doc §2.5);
   each of the five `evaluateLicense` return paths passes its branch literal;
   demotion → `lastDemotionAt = now.toISOString()`; otherwise preserve
   `current.lastDemotionAt`; set `status` from the §2.1 helper if the field is
   approved.
4. `src/core/licensing/evaluate.ts:289-353` (`evaluateLicense`) — at the
   AUTONOMOUS branch (line ~350), call `passesNoDemotionWindow(current.
   lastDemotionAt, now, policy.evidence.noDemotionDaysForAutonomous)` and
   withhold the promotion (return the ASSISTED hold, with reason `'COOLDOWN_14D'`
   if ratified — §6.3 note) when it returns false.
   Delete/replace the "caller MUST check" comment (`evaluate.ts:338-348`) —
   the precondition is now enforced here. ALSO: `narrowPolicy` must start
   validating `noDemotionDaysForAutonomous` (positive integer ≥ 1) — it
   currently validates `demotionWindow` (`evaluate.ts:148,164`) but NOT
   `noDemotionDaysForAutonomous` (`policy.default.ts:20`), so a policy with
   `noDemotionDaysForAutonomous: 0` would silently disable the rule. This
   validation is part of the migration, not an optional extra (test T-23,
   §6.5).
5. P2 (separate work, already scoped): the license writer creates the
   `license` entity (blueprint §6, key `agentId#categoryId`), writes the
   `LicenseEvent` row FIRST, then the `License` row, omitting `lastDemotionAt`
   when `undefined` (see A1, §7).
6. Regression: the full P1 suite (105 tests) + the new tests in §6, then the
   freeze §8 step 5 gates (local CI + every live gate the change touches —
   see §5.4).

### 3.5 Null and invalid timestamps (the fail-closed cases)

| Input value for `lastDemotionAt` | Treatment | Rationale |
|---|---|---|
| `undefined` (attribute absent) | Allowed; 14-day check passes (§3.3). | Normal state: never demoted. |
| Valid ISO date string | Parsed; 14-day check applied (§4). | Normal state: demoted before. |
| `null` (JSON null in the row) | **Throw** (`narrowLicense`). | Fail-closed, consistent with the codebase's narrowing style: every other field in `narrowLicense`/`narrowResolved` throws on a wrong type. A `null` here means a corrupt row or a writer bug; silently treating it as "never demoted" would be fail-open on corrupt data. P2's writer must never write `null` (omit the attribute instead — §3.4 step 5). |
| Non-string (number, object) | **Throw.** | Same as above. |
| String that is not a date (`"yesterday"`, `""`) | **Throw.** | `passesNoDemotionWindow` already throws on an unparseable date (`evaluate.ts:244`); `narrowLicense` must reject it at the boundary so the error surfaces at input time, not deep in the check. |
| Valid date in the FUTURE (after `now`) | Allowed by the check (`now - last` is negative → `< 14d` → promotion BLOCKED). | A future demotion timestamp is suspicious (clock skew or a bug), but the safe outcome is to block the promotion, which the arithmetic already does. No special case needed; a test pins it (§6, T-11). |

---

## 4. Semantics and calculation of the 14-day period

### 4.1 The existing operational definition (ratify it, don't reinvent it)

The period is ALREADY defined in code — `passesNoDemotionWindow`
(`evaluate.ts:237-246`):

```ts
export function passesNoDemotionWindow(
  lastDemotionAt: string | undefined,
  now: Date,
  days: number,
): boolean {
  if (lastDemotionAt === undefined) return true;
  const last = Date.parse(lastDemotionAt);
  if (Number.isNaN(last)) throw new Error('passesNoDemotionWindow: lastDemotionAt is not a date');
  return now.getTime() - last >= days * 24 * 60 * 60 * 1000;
}
```

**Semantics, stated exactly:**

- **Start event:** the demotion transition — the `now` of the `evaluateLicense`
  call that returned a lower level. `lastDemotionAt` is that `now`, serialised
  as ISO 8601 UTC (`now.toISOString()` in `nextLicense`).
- **End event:** the `now` of the `evaluateLicense` call that is considering an
  AUTONOMOUS promotion.
- **Unit: 24-hour periods, not calendar days.** The comparison is
  `now_ms − last_ms ≥ 14 × 86,400,000 ms` (1,209,600,000 ms). A "day" here is
  86,400,000 ms, always — no calendar logic, no DST adjustment.
- **Boundary: inclusive (`>=`).** Exactly 14 × 24h after the demotion, promotion
  is ALLOWED. One millisecond less, it is BLOCKED. The Lebrel review confirmed
  this: "`>=` on the exact ms window — correct for 'at least 14 days'."
- **Timezone: none.** All timestamps are UTC epoch milliseconds (`Date.parse`
  on ISO strings, `toISOString()` on write). A demotion recorded as
  `"2026-12-01T07:00:00+07:00"` parses to the identical instant as
  `"2026-12-01T00:00:00.000Z"`. Timezones cannot shift the outcome; UTC has no
  DST, so DST cannot shift it either.
- **Parameter:** `days` comes from `policy.evidence.noDemotionDaysForAutonomous`
  (= 14, `policy.default.ts:20`). It is NOT hardcoded in the helper — but note
  `narrowPolicy` does not validate it today (§3.4 step 4 fixes that).

**What the blueprint does NOT define (UNVERIFIED — do not assume).** The blueprint
states the rule only as a table row (§3.6 line 142: "tanpa demosi 14 hari
terakhir") and a policy constant (Lampiran A line 991). The §7 pseudocode CALLS
`passesAutonomous(ev, args.policy, live.length, args.now)` (line 454) — passing
`now` as the 4th argument, which SUGGESTS the 14-day check lives inside
`passesAutonomous` — but `passesAutonomous` is NEVER DEFINED anywhere in the
blueprint (grep: only the call site exists). So the blueprint does not say
whether "14 hari" means 24h periods or calendar days, whether the boundary is
inclusive, or what starts the clock. The P1 helper's answers (24h periods,
inclusive, demotion-transition time) are the only operational definitions in the
project, and the Lebrel review confirmed the inclusive-ms semantics. **This
proposal asks the Owner to RATIFY those answers (D-OPEN-2).** If the Owner meant
calendar days, §4.4 states the alternative formula.

### 4.2 Worked examples

Fixed demotion: `lastDemotionAt = "2026-12-01T00:00:00.000Z"` (call this **T**).
14 days = 1,209,600,000 ms. Promotion to AUTONOMOUS is considered at various
`now`:

| `now` | `now − T` (ms) | `passesNoDemotionWindow` | Outcome |
|---|---|---|---|
| `2026-12-14T00:00:00.000Z` (T+13d) | 1,123,200,000 | `false` | Promotion BLOCKED; agent stays ASSISTED |
| `2026-12-14T23:59:59.999Z` (T+14d − 1ms) | 1,209,599,999 | `false` | Promotion BLOCKED (one millisecond short) |
| `2026-12-15T00:00:00.000Z` (T+14d exactly) | 1,209,600,000 | `true` | Promotion ALLOWED (boundary inclusive) |
| `2026-12-15T00:00:00.001Z` (T+14d + 1ms) | 1,209,600,001 | `true` | Promotion ALLOWED |
| `2026-12-16T00:00:00.000Z` (T+15d) | 1,296,000,000 | `true` | Promotion ALLOWED |

**Timezone example.** Demotion recorded by a caller in WIB as
`"2026-12-01T07:00:00+07:00"`. `Date.parse` → `2026-12-01T00:00:00.000Z`
(the same instant as T above). A promotion considered at
`"2026-12-15T07:00:00+07:00"` → `2026-12-15T00:00:00.000Z` → exactly
1,209,600,000 ms → ALLOWED. The `+07:00` offsets cancel exactly; the outcome
is identical to the all-`Z` case.

**Multiple demotions.** Only the LATEST demotion matters: `lastDemotionAt` is
overwritten on every demotion (§1.4). An agent demoted 1 Dec, promoted 16 Dec,
demoted again 20 Dec has `lastDemotionAt = 2026-12-20…`; its next AUTONOMOUS
attempt is blocked until 2027-01-03T… (20 Dec + 14d). There is no cumulative or
escalating cooldown in the blueprint — each demotion restarts a single 14-day
clock. (If the Owner wants escalation, that is a policy change, not part of
R-P1-1.)

**Interaction with the one-level-per-call rule.** A demotion and a promotion
never happen in the same `evaluateLicense` call: the demotion branch returns
early (`evaluate.ts:328`), and promotion is one level per call (D-P1-2 /
blueprint §5.5). So an agent demoted in call N can earliest be re-promoted in a
LATER call — and only after the 14-day clock expires. The clock is therefore
never "spent" inside the demoting call itself. (Pinned by test T-10b, §6.3.)

### 4.3 Formula (for the implementation)

```
eligibleForAutonomous(now) :=
  lastDemotionAt === undefined
  OR ( now.getTime() − Date.parse(lastDemotionAt) ≥ policy.evidence.noDemotionDaysForAutonomous × 86_400_000 )
```

Placed inside `evaluateLicense` at the AUTONOMOUS branch (`evaluate.ts:350`),
as a conjunct of `passesAutonomous(...)`: promotion requires BOTH the evidence
conditions AND the clock. The existing helper is reused unchanged (its
signature already takes `days`); the call site passes
`policy.evidence.noDemotionDaysForAutonomous`.

### 4.4 Alternative: calendar days (NOT recommended — stated for the decision)

If the Owner meant calendar days (UTC dates), the formula would be:

```
eligible := lastDemotionAt === undefined
  OR ( utcDate(now) − utcDate(lastDemotionAt) ≥ 14 )   // date difference, time-of-day ignored
```

Under this formula, a demotion at `2026-12-01T23:00:00Z` and a promotion attempt
at `2026-12-15T00:30:00Z` would be ALLOWED (14 calendar dates later) although
only 13 days 1.5 hours have elapsed — up to ~24h earlier than the 24h-period
rule. It also requires defining WHICH calendar (UTC is the only sane choice,
given all timestamps are UTC ISO). **Recommendation: reject this alternative.**
The 24h-period rule is already implemented, already reviewed, already tested
(`passesNoDemotionWindow` has tests in `tests/licensing.test.ts`), and "at
least 14 days" in ordinary language means 14×24h have passed, not "the date
number differs by 14". Ratify D-OPEN-2 as 24h periods.

### 4.5 OPEN DECISION D-OPEN-2

Ratify: "14 hari" = 14 × 24h periods from the demotion transition instant,
boundary inclusive, computed on UTC epoch milliseconds, per the existing
`passesNoDemotionWindow` (`evaluate.ts:237-246`). If the Owner disagrees, the
alternative (§4.4) must be specified before implementation.

---

## 5. Impact on the P0 contract and compatibility

### 5.1 Frozen-interface impact table

| Frozen interface (freeze doc) | Touched? | Change | Compatibility |
|---|---|---|---|
| §2.5 `License` type (`types.ts:46-58`) | **YES** | Add optional field(s) — see §5.2 for the per-variant diff. | **Additive, backward-compatible** for TypeScript consumers: optional fields do not break existing construction (fields may be omitted) or existing reads (new fields are ignored). `narrowLicense`/`nextLicense` updated (implementation, not signature). |
| §2.5 `evaluateLicense` signature | NO | Signature text unchanged (`evaluateLicense(input: EvaluateInput): License`). `EvaluateInput.current` is a `License`, whose shape widens additively. | No signature change; no caller update required. |
| §2.5 `gate` signature | NO | `gate` reads only `license.level` (`evaluate.ts:439`). | Unaffected. |
| §2.5 `lockContract` / `snapshot` | NO | Unrelated. | Unaffected. |
| §2.2 `actionPropose` | NO | Does not read a `License`. | Unaffected. |
| §2.2 `actionLicense` | NO (by the type change alone) | It never reads a `License` entity (returns hardcoded SHADOW + a count, `actions.ts:112-125`). It is the natural FUTURE consumer of `status` — its rewiring to real license data is P2 work, already anticipated by flags F2/F3, and is a SEPARATE §8 item when P2 does it. | Unaffected now. The 'NO' covers R-P1-1 proper only: the P2 rewiring IS a response-shape change — an additive one (new keys, existing keys unchanged) — see §5.3. |
| §2.4 KVS schema | NO (by the type change alone) | No `license` entity exists in P0, so there is no stored row to alter. P2's ADDITION of the `license` entity (blueprint §6, key `agentId#categoryId`) IS a schema change — already anticipated by flag F4 (deferred to P2) and requiring its own §8 step-5 regression (S5 + S1/S7) when it lands. The three fields would be attributes of that new entity. | No stored data is altered by R-P1-1 itself. |
| §2.1 Manifest | NO | No new module, no new scope, no new function. | Unaffected. |
| §2.3 Event schema | NO | `onIssueUpdated`/`sweep` do not touch licenses. | Unaffected. |
| §3 Security invariants | **STRENGTHENED** | Invariant 1 (licence gate): the 14-day precondition moves from "documented, caller-enforced" (D-P1-3) to "enforced inside `evaluateLicense`". | Behaviour change (intended): see §5.3. No invariant is weakened. |
| §2.5 `LicenseEvent` type | NO | Already has `reason`, `evidence`, `createdAt` (`types.ts:60-68`). It is the audit companion, not the changed interface. | Unaffected. |
| Freeze doc itself (§8 steps 2–4) | **YES (process)** | §2.5 updated to the new `License` shape; §9 changelog appended; freeze-document version bumped (+1) with date + approving Owner decision. | Process, not code. |

### 5.2 Exact type diff (per variant)

**Recommended variant (two stored, one computed — §0):**

```diff
 export interface License {
   agentId: string;
   categoryId: string;
   level: Level;
   n: number;
   nLive: number;
   hitRate?: number;
   wilsonLow?: number;
   brier?: number;
   bss?: number;
   naiveHit?: number;
   updatedAt: string;
+  /** ISO 8601 UTC timestamp of the most recent demotion (level decrease).
+      Absent (undefined) when the agent has never been demoted. Read by
+      evaluateLicense to enforce the §3.6 14-day rule. */
+  lastDemotionAt?: string;
+  /** Denormalised copy of the latest LicenseEvent.reason. Source of truth
+      is the event log; this copy is written by nextLicense from the branch
+      taken (§1.4) and by the P2 writer together with the event (§2.2). */
+  reason?: string;
 }
```

Plus one pure helper in core (not on the type): `licenseStatus(license, policy)`
(§2.1) — `status` stays computed-only. The honest accounting is:
**recommended variant = `lastDemotionAt` + `reason` stored, `status` computed**
— two of the three fields stored, not one. If the Owner wants `status` stored
too, that is the full variant (one more optional field, staleness rules §2.4
apply).

**Full variant (if approved as proposed):** the diff above plus:

```diff
+  /** Verdict snapshot, re-derived on every evaluation from the current policy.
+      NOT a source of truth — see licenseStatus(). */
+  status?: 'OK' | 'NOT_ENOUGH_EVIDENCE';
```

### 5.3 Behaviour change (not a wire break — but real)

Once `evaluateLicense` enforces the 14-day rule internally, its OBSERVABLE
OUTPUT changes for exactly one population: ASSISTED agents whose evidence
passes the AUTONOMOUS conditions AND whose `lastDemotionAt` is within 14 days.
Today such a call returns `AUTONOMOUS` (and relies on the caller to catch it);
after the change it returns `ASSISTED` (hold). That is the intended correctness
fix — but it IS a behaviour change to a frozen function's output, and it must
be named as such in the §8 change note (freeze doc §8 step 2). It is NOT a
wire-format break: the return type is still `License`, the level values are
unchanged, no consumer's type breaks. The populations NOT affected: agents with
`lastDemotionAt === undefined` (behaviour identical — the check passes, §3.3);
agents whose last demotion is older than 14 days (identical); SHADOW agents
(the 14-day rule only gates AUTONOMOUS promotion).

**`actionLicense` response shape.** The type change alone does not alter it
(it returns its own object literal, `actions.ts:112-125`). When P2 rewires it
to real license data, its response SHOULD gain `status`/`reason`/`lastDemotionAt`
fields — that is a response-shape ADDITION (new keys, existing keys unchanged),
backward-compatible for readers that ignore unknown keys. The rewiring itself
is a separate §8 item (it changes a frozen handler's behaviour, F2/F3).

**Dashboard (P3/P4).** New optional fields are additive; the P0 static dashboard
reads no license data at all (freeze doc §2.5), so nothing breaks. The P4
dashboard is the first consumer that will display `status`/`reason`.

### 5.4 Regression required if approved (freeze doc §8 step 5)

- Local: `npm ci && npm run ci` must exit 0 (typecheck, lint, 105 existing
  tests + the new §6 tests, build:ui, check-manifest).
- Live gates touched: NONE by the type change alone (no handler, no manifest,
  no KVS schema change — see §5.1). The P2 license-entity addition (separate
  item) re-runs S5 + S1/S7 per §8 step 5. The 14-day behaviour change is
  covered by unit tests (§6), not by a live gate — there is no live agent with
  a demotion to exercise it against (no demotion has ever occurred, §3.2).
- Commit: code + freeze doc together, message `freeze: License R-P1-1 — v2`
  (§8 step 6), push, GitHub Actions green on the new HEAD (§8 step 7).

---

## 6. Tests (concrete list)

All P1 tests live in `tests/licensing.test.ts` (46 tests at P1 HEAD) using the
existing `mk()` helper (builds `ResolvedForecast` rows with date arithmetic).
New tests go there unless noted. Reason literals are the blueprint §7
pseudocode's: `'DEMOTION_BRIER'`, `'PROMOTION_ASSISTED'`,
`'PROMOTION_AUTONOMOUS'`, `'NO_CHANGE'`, `` `need ${minForAssisted − n} more` ``
(the deficit — blueprint line 444), plus the proposed new `'COOLDOWN_14D'`
literal for a cooldown-blocked hold (§6.3 note).

### 6.1 Demotion (sets `lastDemotionAt`)

- **T-01 `demotion sets lastDemotionAt to now`.** `current` = AUTONOMOUS license
  (no `lastDemotionAt`), `resolved` = 10+ live HIDDEN rows whose last-10
  window has `meanBrier >= r10·(1−r10)` with `0.05 < r10 < 0.95` (D-P1-9),
  `now` = fixed `2026-12-01T00:00:00.000Z`. Assert: returned `level ===
  'ASSISTED'`, `lastDemotionAt === '2026-12-01T00:00:00.000Z'`,
  `reason === 'DEMOTION_BRIER'`.
- **T-02 `demotion overwrites a stale lastDemotionAt`.** Same as T-01 but
  `current.lastDemotionAt = '2026-01-01T00:00:00.000Z'`. Assert:
  `lastDemotionAt === '2026-12-01T00:00:00.000Z'` (the new demotion wins;
  the old value is not preserved).
- **T-03 `demotion from ASSISTED sets lastDemotionAt`.** `current` = ASSISTED,
  failing last-10 window. Assert: `level === 'SHADOW'`,
  `lastDemotionAt === now`. (Pins that the rule applies to every level
  decrease, not only AUTONOMOUS→ASSISTED.)

### 6.2 Promotion (preserves `lastDemotionAt`)

- **T-04 `promotion preserves an existing lastDemotionAt`.** `current` = SHADOW
  with `lastDemotionAt = '2026-01-01T00:00:00.000Z'`, evidence passing
  ASSISTED. Assert: `level === 'ASSISTED'`,
  `lastDemotionAt === '2026-01-01T00:00:00.000Z'` (unchanged),
  `reason === 'PROMOTION_ASSISTED'`.
- **T-05 `promotion with undefined lastDemotionAt stays undefined`.**
  `current` = SHADOW, no `lastDemotionAt`, evidence passing. Assert:
  `lastDemotionAt === undefined`. (Pins that promotion never invents a
  demotion timestamp.)

### 6.3 Cooldown (the 14-day rule, inside `evaluateLicense`)

Fixed demotion `T = 2026-12-01T00:00:00.000Z` on `current.lastDemotionAt`;
`current` = ASSISTED; evidence passing all AUTONOMOUS conditions
(`nLive ≥ 15`, Wilson ≥ naive+0.05, BSS ≥ 0.05).

- **T-06 `cooldown blocks promotion at T+13d`.** `now = 2026-12-14T00:00:00.000Z`.
  Assert: `level === 'ASSISTED'` (hold), `reason === 'COOLDOWN_14D'` (the
  committed literal — §6.3 note; if the Owner directs `'NO_CHANGE'` instead,
  this assertion changes with it), `lastDemotionAt` unchanged.
- **T-07 `cooldown boundary T+14d minus 1ms blocks`.**
  `now = 2026-12-14T23:59:59.999Z`. Assert: `level === 'ASSISTED'`.
- **T-08 `cooldown boundary T+14d exactly allows`.**
  `now = 2026-12-15T00:00:00.000Z`. Assert: `level === 'AUTONOMOUS'`,
  `reason === 'PROMOTION_AUTONOMOUS'`.
- **T-09 `cooldown expired T+15d allows`.** `now = 2026-12-16T00:00:00.000Z`.
  Assert: `level === 'AUTONOMOUS'`.
- **T-10 `cooldown uses the LATEST demotion only`.** `current.lastDemotionAt`
  = second demotion `2026-12-20T00:00:00.000Z` (an earlier demotion on
  1 Dec is superseded — construct `current` with the later value only, since
  `nextLicense` overwrites). `now = 2026-12-29T00:00:00.000Z` (14d after the
  FIRST demotion, 9d after the second). Assert: `level === 'ASSISTED'`
  (blocked by the second demotion's clock).
- **T-10b `a demoting call does not also promote` (M4 test).** Evidence that
  triggers the demotion branch (failing last-10 window) AND would pass
  `passesAutonomous` on the full set. Assert: the call returns the DEMOTED
  level (not AUTONOMOUS) with `lastDemotionAt === now` — pinning the early
  return at `evaluate.ts:328` and the one-level-per-call rule (D-P1-2), on
  which §4.2's 'clock is never spent inside the demoting call' depends.

> Note on the hold reason: the blueprint §7 reason literals have no cooldown
> literal (`'NO_CHANGE'` is the closest). The implementation must pick either
> `'NO_CHANGE'` or a new `'COOLDOWN_14D'` literal. Recommend `'COOLDOWN_14D'`
> — a hold caused by the clock is diagnostically different from a hold caused
> by failing evidence, and the dashboard/`actionLicense` cannot distinguish
> them from `'NO_CHANGE'`. This is a NEW literal not in the blueprint; the
> Owner's approval of R-P1-1 should ratify it (or direct `'NO_CHANGE'`). The
> test list below commits to `'COOLDOWN_14D'` (T-06/T-07 assert it). If the
> Owner instead directs `'NO_CHANGE'`, T-06/T-07's reason assertion collapses
> into the same string as an evidence-hold (T-18's hold branch) and the
> clock-vs-evidence diagnostic is lost — that is the cost of the blueprint
> literal.

### 6.4 Null-timestamp conditions

- **T-11 `undefined lastDemotionAt allows promotion (legacy path)`.**
  `current` = ASSISTED, no `lastDemotionAt`, evidence passing. Assert:
  `level === 'AUTONOMOUS'`. (Pins §3.3: fail-open for never-demoted agents.)
- **T-12 `null lastDemotionAt throws`.** `current` = `{...license,
  lastDemotionAt: null}` (cast through `unknown`, as the existing tests do
  for invalid literals). Assert: `evaluateLicense` throws (fail-closed,
  §3.5). This test exists to pin the narrowing rule — a future "be lenient"
  change must consciously delete it.
- **T-13 `invalid lastDemotionAt string throws`.** `lastDemotionAt:
  'not-a-date'` and `lastDemotionAt: ''`. Assert: throws. (Mirrors the
  existing `passesNoDemotionWindow` throw, `evaluate.ts:244`, moved to the
  input boundary.)
- **T-14 `future lastDemotionAt blocks promotion`.**
  `lastDemotionAt = now + 1d` (a demotion timestamp after `now` — clock skew
  or bug). Assert: `level === 'ASSISTED'` (the arithmetic yields a negative
  difference, which is `< 14d`, so the promotion is blocked — §3.5). Pins
  that no special case is needed and that the safe direction holds.

### 6.5 `status` and `reason` (per §2 verdicts)

- **T-15 `status NOT_ENOUGH_EVIDENCE for SHADOW below minimum`.**
  `current` = SHADOW, `nTotal = 5 < 20`. Assert: `licenseStatus(license,
  policy) === 'NOT_ENOUGH_EVIDENCE'` (computed variant) — or, if the full
  variant is approved, the returned `License.status ===
  'NOT_ENOUGH_EVIDENCE'` and `reason === 'need 15 more'`.
- **T-16 `status OK when evidence sufficient`.** `current` = SHADOW,
  `nTotal = 25`, evidence passing ASSISTED. Assert: status `'OK'`,
  `level === 'ASSISTED'`.
- **T-17 `status for non-SHADOW below minimum` — BLOCKED on D-OPEN-1.**
  Write this test ONLY after the Owner picks D-OPEN-1 (ii) or (iii). If (i)
  is picked, this test asserts the opposite: ASSISTED with `n < 20` holds
  with status `'OK'`. List it here so the decision's test consequence is
  visible. Until D-OPEN-1 is ratified, the `status` field is not shippable for
  non-SHADOW levels (M2 — see §1.2, §2.5).
- **T-18 `reason literals per branch`.** One test per branch, asserting the
  §6 reason strings: demotion → `'DEMOTION_BRIER'`; SHADOW→ASSISTED →
  `'PROMOTION_ASSISTED'`; ASSISTED→AUTONOMOUS → `'PROMOTION_AUTONOMOUS'`;
  hold with sufficient evidence but failing promotion → `'NO_CHANGE'`;
  cooldown-hold (ASSISTED, within 14d of demotion, evidence passing) →
  `'COOLDOWN_14D'` — distinct from the evidence-hold `'NO_CHANGE'`;
  NEE → `` `need ${20 − n} more` ``.
- **T-18b `reason distinguishes branches nextLicense cannot` (B1 test).** Two
  inputs that reach `nextLicense` with identical `(current, level, ev, now)`
  arguments: (a) SHADOW with `nTotal = 5` → NEE, reason `` `need 15 more` ``;
  (b) SHADOW with `nTotal = 25` but failing `passesAssisted` → hold, reason
  `'NO_CHANGE'`. Assert the returned `License` rows have the same level
  (`'SHADOW'`) but different reasons. Without the §1.4 fix (reason passed as a
  parameter), both would return the same reason — this test is the one that
  catches the B1 defect.
- **T-19 `reason copy equals latest LicenseEvent.reason` (P2 test).** At the
  P2 writer level (not P1 — P1 has no writer): after each successful writer
  transaction, assert the stored `License.reason` equals the stored
  `LicenseEvent.reason` for the same `(agentId, categoryId)`, and
  `License.lastDemotionAt === LicenseEvent.createdAt` for the demotion event.
  (Invariant from §2.2/§3.4 — scoped to successful transactions; see T-19b
  for the failure window.)
- **T-19b `failure window: event written, License write fails` (P2 test, B2).**
  Simulate a writer transaction that writes the `LicenseEvent` row then fails
  before the `License` write. Assert: (i) the stored `License` still shows the
  OLD level and OLD reason — self-consistent, no level from the failed
  evaluation; (ii) the latest event's reason differs from the stored
  `License.reason` — the T-19 invariant is transiently violated, which is
  EXPECTED here, not a bug; (iii) the next successful writer transaction
  restores T-19. Pins the invariant precisely: the LEVEL is never transiently
  violated; the reason-copy invariant may be, for at most one failed write.
- **T-20 `lastDemotionAt survives the KVS round-trip` (P2 test).** P2's
  license writer/reader: write a License with `lastDemotionAt` set → read
  back identical ISO string; write one with it `undefined` → read back
  `undefined` (attribute absent, not `null`) — pins assumption A1 (§7).

### 6.6 Regression (no behaviour change for the unaffected)

- **T-21 `existing 105 P1 tests still pass`.** Full `npm run ci` exit 0 after
  the change (typecheck, lint, 105 existing + new tests, build:ui,
  check-manifest). The change is additive; no existing test may need
  editing — if one does, that is a behaviour change the proposal did not
  disclose, and it must be reported, not silently fixed.
- **T-22 `undefined-lastDemotionAt behaviour is identical to pre-change`.**
  A golden test: a fixed `EvaluateInput` with no `lastDemotionAt` returns
  byte-identical `level`/`n`/`evidence` to the pre-change implementation
  (compare against the recorded P1 golden values, e.g. fixture A → ASSISTED
  with BSS 0, fixture B → AUTONOMOUS with BSS 0.697222 — build log, final
  verification). Pins §3.3: legacy agents see zero behaviour change. The
  fixture inputs are pre-change `License` rows (the `lastDemotionAt` attribute
  appears nowhere in `tests/licensing.test.ts` or `tests/golden.test.ts`), and
  `tests/golden.test.ts` exercises only pure scoring functions
  (`brier`/`bss`/`wilsonLower`) with no `License` input, so it is unaffected
  by the change.
- **T-23 `narrowPolicy rejects noDemotionDaysForAutonomous: 0 / negative / non-integer / non-number` (M5 test).**
  `narrowPolicy` validates `minForAssisted`, `minLiveForAutonomous`,
  `demotionWindow`, `eceMinN` as integers ≥ 1 (`evaluate.ts:162-165`) but does
  NOT validate `noDemotionDaysForAutonomous` at all — a policy with
  `noDemotionDaysForAutonomous: 0` would silently disable the 14-day rule (the
  check becomes `now − last ≥ 0`, always true). Assert: policies with
  `noDemotionDaysForAutonomous` = 0, −1, 14.5, `"14"`, or missing → throw. The
  other count fields need no new test: they are already `posInt`-validated.

---

## 7. Assumptions, UNVERIFIED items, and open decisions

| # | Item | Status |
|---|---|---|
| A1 | Forge KVS omits `undefined` attributes on write (sparse attributes), so a `License` with `lastDemotionAt: undefined` round-trips as "absent". | **UNVERIFIED.** No KVS license write exists yet to test against. P2 must pin it with test T-20 before relying on it. If KVS rejects `undefined` or stores `null`, the writer must strip the key explicitly and the `null` rule (§3.5) still applies on read. |
| A2 | P2 will persist `LicenseEvent` rows (blueprint §6 entity, index `(agentId, at)`). | **Assumption.** The `reason` computation alternative (§2.2a) and the T-19 invariant depend on it. If P2 does not persist events, `reason` has no audit source of truth and the denormalised copy on `License` becomes the ONLY record — the proposal's atomicity rule (§2.4) becomes load-bearing AND is insufficient in the failure window: the copy invariant may be transiently violated until the next successful write (B2 fix, test T-19b). |
| A3 | The blueprint's `passesAutonomous(ev, policy, live.length, now)` (line 454) was INTENDED to contain the 14-day check (the `now` parameter suggests it), but the function is never defined in the blueprint. | **UNVERIFIED.** The 14-day enforcement placement inside `evaluateLicense` (rather than in a caller) is this proposal's design choice, consistent with the §3.6 table row — not a blueprint directive. Flagged, not assumed silently. |
| A4 | `noDemotionDaysForAutonomous: 14` is the intended constant for the rule (policy.default.ts:20; blueprint Lampiran A line 991). | Verified in both sources; the constant exists. What is NOT verified is that `narrowPolicy` validates it — it does not (§3.4 step 4). |
| A5 | Demotion is decided ONLY by `evaluateLicense` (the sole demotion path). | Verified: `lower()` is called only from `evaluateLicense` (`evaluate.ts:328`); no handler, trigger, or dashboard code changes levels. This is what makes §3.2's "no demotion could have occurred" true. |
| A6 | The blueprint's 'live' set is defined two ways: §3.6 line 142 'live-shadow saja' vs §7 line 440 `mode === 'live'` only. | **PINNED by this proposal (M3, §2.1):** P1's D-P1-4 definition governs — `nLive` = HIDDEN, mode live OR shadow (`evaluate.ts:190-192`). Recorded here so P2 does not re-derive it from the pseudocode. |
| A7 | Evidence staleness of the stored row: §2.1's 'never stale' claim covers the policy minima only. The stored `n`/`nLive` are snapshots from the last evaluation, so `licenseStatus` computed from a stale row uses stale counts. | **Noted; no action.** The level has the same property (a stale row's level is equally old); a dashboard reading `status` from an old row must also show `updatedAt`. Stated so the 'never stale' claim is not over-read. |
| D-OPEN-1 | NEE threshold for non-SHADOW levels (finding 17). Options (i)/(ii)/(iii) in §2.5. | **Owner decision required.** Recommend (ii). Gates the `status` field for non-SHADOW levels (M2) and blocks test T-17 and the `status` computation for non-SHADOW. |
| D-OPEN-2 | "14 hari" = 14 × 24h periods (ratify existing helper) vs calendar days. | **Owner decision required.** Recommend 24h periods (§4.4). |
| D-OPEN-3 | `null` `lastDemotionAt` → throw (fail-closed). | **Owner decision required.** Recommend throw (§3.5). |
| D-OPEN-4 | `status` stored vs computed; `reason` copy vs event-only. | **Owner decision required.** Recommend: `status` computed, `reason` denormalised copy (§0, §2). §0 now states the honest scope (two stored, one computed) — M1. |
| D-OPEN-5 | Hold reason literal for a cooldown-blocked promotion: `'NO_CHANGE'` (blueprint literal) vs new `'COOLDOWN_14D'`. | **Owner decision required.** Recommend `'COOLDOWN_14D'` (§6.3 note). |

---

## 8. Sources

- Blueprint: `~/workspace/user/files/EARNED_BLUEPRINT.md` — §3.4 (scoring),
  §3.5 (naive baseline), §3.6 (levels + NEE, lines 136-148), §3.8 (gate),
  §5.5 (state machine), §6 (data model + storage table, lines 350-430),
  §7 (pseudocode, lines 432-472), Lampiran A (policy defaults, line 991).
- Freeze doc: `~/workspace/earned/docs/p0-freeze.md` — §1 (baselines), §2.1
  (manifest), §2.2 (`actionPropose`/`actionLicense`), §2.4 (KVS schema),
  §2.5 (core + frozen stubs + `License` type), §3 (invariants), §7 (flags
  F1–F15, limitations L1–L6), §8 (reopen procedure), §9 (changelog).
- P1 build log: `~/workspace/earned/docs/p1-build-log.md` — D-P1-1..D-P1-9,
  F1–F15 disposition, §8 reopen proposals (R-P1-1), commit log, Lebrel
  review entry (2026-12-01 ~00:09 WIB).
- Lebrel P1 review: `~/workspace/earned/docs/p1-lebrel-review.md` — finding 2
  (MAJOR, 14-day not wired), finding 17 (MINOR, NEE for non-SHADOW),
  "Correctness confirmed" (`passesNoDemotionWindow` `>=` semantics),
  "Missing coverage" (a)–(e).
- Implementation (P1 HEAD `5e8f51d`, read-only for this proposal):
  `src/core/domain/types.ts:46-58` (`License`), `:60-68` (`LicenseEvent`);
  `src/core/licensing/evaluate.ts:42-47` (`EvaluateInput`), `:176-189`
  (`narrowLicense`), `:237-246` (`passesNoDemotionWindow`), `:270-287`
  (`nextLicense`), `:289-353` (`evaluateLicense`), `:430-439` (`gate`,
  reads only `level`); `src/config/policy.default.ts:12-20` (evidence
  minima + `noDemotionDaysForAutonomous: 14`); `src/handlers/actions.ts:112-125`
  (`actionLicense`, hardcoded SHADOW).
- P1 tests (existing): `tests/licensing.test.ts` (46 tests), `tests/golden.test.ts`
  (7 tests, incl. fixture A → ASSISTED BSS 0, fixture B → AUTONOMOUS BSS
  0.697222).

---

*End of proposal R-P1-1. Status: HOLD — awaiting Owner audit and decision. No
freeze opened, no code changed.*
