VERDICT: APPROVE-WITH-FIXES

Findings ordered by severity. References are to the proposal; where the cited source matters, the source is named. I have not read the actual files — claims about file:line are checked against the proposal's own text and its internal consistency, and flagged UNVERIFIABLE where the source is not reproduced.

BLOCKERS

B1. §1.4 vs §6 — `nextLicense` cannot set `reason` "from the branch taken" as specified.
§1.4 says `nextLicense(current, level, ev, now)` sets `reason` from the branch taken (NEE/demotion/promotion/hold). But `nextLicense` receives only (current, level, ev, now) — it does not receive the branch. The NEE path (evaluate.ts:304-306) and the hold path both return `level === current.level === 'SHADOW'` with identical arguments to `nextLicense`. So `nextLicense` cannot distinguish NEE from SHADOW-hold, and cannot distinguish the cooldown-hold from an evidence-hold at ASSISTED (both return level===current.level===ASSISTED). §1.4's "set `reason` from the transition just computed" is therefore false as written: the transition is not passed in. Fix: either (a) add a `reason`/branch parameter to `nextLicense` (local signature change — fine, it is not frozen), or (b) have `evaluateLicense` set `reason` on the returned object after calling `nextLicense` (which then contradicts the "sole construction site" claim). The proposal must pick one. As written §1.4 and §6.5/T-18 cannot be implemented.

B2. §2.2 vs T-19 — the "orphaned event is harmless" claim does NOT hold against T-19.
§2.2 says write the event FIRST, then the License; "if the License write fails, the orphaned event is harmless (the License still shows the OLD reason — stale, not wrong-level)". But T-19 asserts `License.reason === latest LicenseEvent.reason`. In the failure window (event written, License write fails), the latest event's reason is the NEW reason while the License still carries the OLD reason — T-19 is violated until the next successful write. "Harmless" is true for the LEVEL (unchanged) but false for the T-19 invariant as stated. Fix: either scope T-19 to "after a successful writer transaction" (and add a test for the failure window asserting the divergence is visible/expected), or reverse the order (License first, then event) and accept the opposite failure window (License shows new reason, no event — also violates T-19). The proposal must state which invariant is allowed to be transiently violated and for how long.

MAJOR

M1. §0 vs §5.2 — the "reduced variant" is mislabelled and internally inconsistent.
§0's table says `reason` STORE, `status` COMPUTE, `lastDemotionAt` STORE — that is already TWO stored fields. §5.2 then admits "reduced variant = `lastDemotionAt` + `reason` stored, `status` computed" — contradicting §0's framing of a "reduced variant, not the full three-field stored variant" and the summary table header "Recommendation: approve a REDUCED variant". The honest diff in §5.2 is the real recommendation; §0's framing overstates the reduction (it is 2 of 3 fields, not 1). Fix: relabel §0 to match §5.2 exactly (two stored, one computed) and drop "reduced variant" as a euphemism for "two of three".

M2. §1.2 vs §2.5 — `status` is declared a needed ergonomic field but is admitted undefined for non-SHADOW levels until D-OPEN-1 is settled.
§1.2's whole justification is the missing status signal for non-SHADOW agents (finding 17). §2.5 then concedes `status` "is NOT computable for ASSISTED/AUTONOMOUS" until the Owner decides. So the field as recommended does not deliver the benefit §1.2 claims for it. This is a real ordering problem: D-OPEN-1 must be settled BEFORE the field is worth adding at all, else the proposal ships a field that is `'OK'`-or-undefined for the exact population that motivated it. Fix: gate the field's inclusion on D-OPEN-1, or explicitly scope the field to SHADOW-only and drop the finding-17 sales pitch.

M3. §2.1 `licenseStatus` signature is underspecified for the D-OPEN-1 (ii) case it recommends.
The recommended helper is `licenseStatus(license, policy)` returning SHADOW-only NEE. But D-OPEN-1's recommendation (ii) requires ASSISTED→n<20, AUTONOMOUS→nLive<15. The helper as written (§2.1) does not implement (ii); it implements (i). §2.1 and §2.5 are not reconciled. Fix: write the helper body for the recommended (ii) branch (switch on level with the per-level minimum), and keep the (i)/(iii) variants as documented alternatives.

M4. §4.2 "Interaction with the one-level-per-call rule" is asserted, not shown, and is load-bearing for T-10.
The claim "the demotion branch returns early (evaluate.ts:328), and promotion is one level per call" underpins the "clock is never spent inside the demoting call" argument and T-10's construction. The early-return at line 328 is cited but the "one level per call" claim (D-P1-2) is not re-verified here. If promotion can ever co-occur with a demotion in one call, §4.2's arithmetic is wrong. Flag as UNVERIFIABLE from the proposal text alone; add a positive assertion (a test that a demote-and-promote-in-one-call case preserves the new `lastDemotionAt`).

M5. §3.4 step 4 — `narrowPolicy` validation of `noDemotionDaysForAutonomous` is correct and necessary, but the proposal buries it as a sub-step and does not test it.
The gap is real (a `0` would silently disable the rule). But §6 has no test for `noDemotionDaysForAutonomous: 0` (or negative, or non-integer) being rejected by `narrowPolicy`. Add T-23. Also confirm the proposal's own claim that `narrowPolicy` validates `demotionWindow` at evaluate.ts:148,164 and not this field — UNVERIFIABLE from the text.

M6. §3.2 "no demotion could have occurred" leans on `evaluateLicense` being a stub in P0 — but §1.1 says the helper exists and is unreferenced, and §3.2 says `lower()` is called only from `evaluateLicense` (evaluate.ts:328).
If `evaluateLicense` "NEVER RAN in P0 — it was a stub that threw", how can `lower()` at evaluate.ts:328 be reachable? Either the stub threw at entry (so 328 is dead) or it ran partially. The proposal uses both facts to support `undefined`-is-factually-correct. Flag: reconcile "stub that threw" with "sole demotion path at line 328"; if the stub threw before reaching 328, the line number is decorative and the argument is weaker than stated. (UNVERIFIABLE without the source.)

MINOR

m1. §3.5 future-timestamp row and T-14: the "safe outcome" reasoning is right, but §3.3's fail-open/fail-closed taxonomy should name the future-timestamp case explicitly as "allowed by arithmetic, blocked in effect" so the two sections do not read as contradictory (future → blocked, but `undefined` → allowed).

m2. §6.3 note and D-OPEN-5: recommending a new `'COOLDOWN_14D'` literal diverging from the blueprint's `'NO_CHANGE'` is defensible, but T-06/T-07/T-08 must be written against ONE literal, and T-08 asserts `'PROMOTION_AUTONOMOUS'` while T-06/T-07 assert the cooldown literal — fine, but the proposal should state that picking `'NO_CHANGE'` collapses T-06/T-07's assertion into the same string as an evidence-hold, losing the diagnostic the note argues for.

m3. §8 source list cites `tests/golden.test.ts` (7 tests) and fixture B "BSS 0.697222"; T-22 depends on these golden values. Confirm the golden file is stable across the change (the change is additive, but T-22's "byte-identical" claim against recorded values needs the fixture to not itself carry `lastDemotionAt`). State it.

m4. §5.1 lists `actionLicense` as "NO (by the type change alone)" and then says P2 rewiring "must not silently change its response shape" — but §5.3 says the P2 response SHOULD gain the new fields. Reconcile: adding keys IS a shape change (additive, backward-compatible) and §5.1's "NO" is only true for R-P1-1 proper.

RECOMMENDATIONS CONFIRMED / REFUTED

(a) `lastDemotionAt` MUST be stored — CONFIRMED. The only O(1), always-available home; helper is detached (D-P1-3).
(b) `status` COMPUTED not stored — CONFIRMED in principle, but see M2: as recommended it is undefined for the population that motivates it until D-OPEN-1 lands.
(c) `reason` stored as denormalised copy, event is source of truth — CONFIRMED, but B2 shows the atomicity rule does not actually preserve T-19 in the failure window.
(d) D-OPEN-1 option (ii) — CONFIRMED as the only option derivable from defined minima, but §2.1's helper does not implement it (M3).
(e) D-OPEN-2 ratify 24h periods — CONFIRMED; the worked examples (§4.2) are arithmetically correct (1,209,600,000 ms boundary; T+14d−1ms = 1,209,599,999 blocks; T+14d exactly allows), the timezone example cancels correctly, and the inclusive `>=` matches the quoted helper.
(f) D-OPEN-3 null throws — CONFIRMED as fail-closed; consistent with narrowing style.
(g) new `'COOLDOWN_14D'` literal vs blueprint `'NO_CHANGE'` — CONFIRMED as the better diagnostic, but see m2: it is a blueprint divergence and must be ratified, and the test list must commit to one literal.

TEST COVERAGE

Present and correctly specified: demotion (T-01..T-03), promotion (T-04..T-05), cooldown boundary T+13d / T+14d−1ms / T+14d / T+15d (T-06..T-09), latest-demotion-only (T-10), null/invalid/future (T-12, T-13, T-14), undefined fail-open (T-11), status/reason (T-15, T-16, T-18), regression (T-21, T-22). The boundary arithmetic in T-06..T-09 matches §4.2 and is correct.

Missing or wrong:
- No test for `narrowPolicy` rejecting `noDemotionDaysForAutonomous` = 0 / negative / non-integer (M5). Add T-23.
- T-17 is listed but BLOCKED on D-OPEN-1 and asserts nothing concrete — acceptable as a placeholder, but the proposal should state the field is not shippable until D-OPEN-1 is decided (M2).
- T-19 has no companion test for the failure window (B2) — add T-19b (event written, License write fails → divergence visible; next successful write restores T-19).
- T-18 "one test per branch" has no branch for the cooldown-hold distinct from the evidence-hold if `'COOLDOWN_14D'` is adopted; add it explicitly, else T-06/T-07's literal assertion is the only cover.
- T-22 depends on golden fixtures; no test that the golden fixture itself does not carry `lastDemotionAt` (m3).
- No test that `nextLicense` receives and honours the branch (B1) — the test list cannot catch the §1.4 defect as written.

OPEN POINTS

- D-OPEN-1 (non-SHADOW NEE threshold): a REAL gap; the blueprint defines the rule generically (§3.6 line 146) but applies it SHADOW-only in the pseudocode (line 444), and never defines a per-level minimum. The proposal's handling (present three options, recommend (ii)) is sound, but it under-delivers: §2.1's helper implements (i), not (ii) (M3), and §1.2 sells a benefit that is undefined until the decision (M2). Real gap, partially mishandled.
- D-OPEN-2 (24h vs calendar): a REAL semantic gap; the blueprint only says "14 hari" and never defines `passesAutonomous`. The proposal's ratification request is the right move and its arithmetic is correct. Sound.
- D-OPEN-3 (null throws): a REAL gap; the blueprint does not specify null handling. Recommend-throw is sound and consistent with the codebase. Sound.
- D-OPEN-4 (`status` stored vs computed, `reason` copy vs event-only): a REAL design gap; the proposal's reasoning is largely correct but §0 mislabels the outcome (M1) and the atomicity claim is over-stated (B2). Sound in substance, wrong in framing.
- D-OPEN-5 (`'COOLDOWN_14D'` vs `'NO_CHANGE'`): a REAL gap; the blueprint has no cooldown literal. Recommendation is sound but is a blueprint divergence requiring ratification, and the test list must commit (m2). Sound.
- A1 (KVS sparse-attribute round-trip): a REAL UNVERIFIED assumption; P2 must pin with T-20 before relying on it. Sound to flag.
- A2 (P2 persists LicenseEvent): a REAL assumption; §2.2's alternative (a) and T-19 both depend on it. Sound to flag, but see B2 — the proposal treats the atomicity rule as sufficient mitigation when it is not.
- A3 (`passesAutonomous` intended to hold the 14-day check): a REAL UNVERIFIED reading; the proposal correctly refuses to assume it and places the check in `evaluateLicense`. Sound.
- MISSED by the open points: (i) the "live" set definitional inconsistency the audit asks about — blueprint §3.6 says "live-shadow saja" while §7 pseudocode uses `live = all.filter(f => f.mode === 'live')`; the proposal's `nLive` handling (§1.1, §2.1) assumes a single definition and never flags the divergence. (ii) Evidence staleness of the stored `n`/`nLive` — §2.1's "never stale" argument is about policy minima only; the stored row's `n` is only as fresh as the last evaluation, and the proposal does not address it. (iii) `narrowPolicy` validation gap is noted (§3.4 step 4) but not raised as an open decision or tested (M5). These three belong in §7 and are absent.