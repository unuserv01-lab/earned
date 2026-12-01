# R-P1-1 — DeepSeek discussion: verification of the audit-driven revision

- Date: 1 Dec 2026, 10:01 WIB (03:01 UTC)
- Model: `lebrel/deepseek-v4.1-flash-uncensored` via Lebrel helper
- Prompt: full Rev-1 audit + revised proposal §§0, 1, 2, 5, 6, 7, 8 (67,795 chars)
- Cost: **$0.010650** (20,780 tokens est., chars÷4: 16,949 in / 3,831 out; list $0.33 in / $1.32 out per 1M) — logged to `~/workspace/lebrel-burn/out/_meta/budget.csv`, stream `earned-p1-review`
- Status: DISCUSSION ONLY. No code changed, no freeze opened, no proposal edited.

## Verdict summary (DeepSeek)

**APPROVE-WITH-CONDITIONS** — on the **TWO-STORED-ONE-COMPUTED** variant
(`lastDemotionAt` + `reason` stored, `status` computed). Do NOT approve the full
three-field stored variant. Strongest reason: the correctness-critical field
(`lastDemotionAt`) is now correctly specified, both blockers are genuinely fixed
with tests that would catch the original defects, and the remaining gaps are
scoping/process conditions rather than design errors.

## Per-finding verification (DeepSeek + agent cross-check)

| Finding | DeepSeek | Agent cross-check |
|---|---|---|
| B1 — `nextLicense` cannot set `reason` | VERIFIED-FIXED (§1.4 5th param + T-18b) | Agree |
| B2 — orphaned event vs T-19 | VERIFIED-FIXED (§2.2 transient violation + T-19 scoped + T-19b) | Agree |
| M1 — §0 mislabels "reduced variant" | VERIFIED-FIXED, cosmetic residue ("reduced" survives once, re-glossed) | Agree |
| M2 — `status` sold for non-SHADOW, undefined until D-OPEN-1 | PARTIALLY-FIXED (genuine: coupling named, but under option (i) the field still ships SHADOW-only and under-delivers) | Agree — genuine partial |
| M3 — `licenseStatus` implements (i) not (ii) | VERIFIED-FIXED (per-level minima + D-P1-4/A6 pinning) | Agree |
| M5 — no T-23 for `narrowPolicy` | VERIFIED-FIXED (T-23 added) | Agree |
| M4 — one-level-per-call asserted not shown | PARTIALLY-FIXED per DeepSeek (T-10b added, §4.2 prose "not re-shown") | **Corrected by agent: §4.2 IS in the full proposal text** ("Interaction with the one-level-per-call rule… demotion branch returns early (evaluate.ts:328)… Pinned by test T-10b"). DeepSeek's partial is an artifact of the prompt excerpt (§3–§4 were not included). In the full text: FIXED. |
| M6 — "stub that threw" vs "line 328" | PARTIALLY-FIXED per DeepSeek (§3.2 "claimed but not visible") | **Corrected by agent: §3.2 in the full text reconciles it explicitly** ("In P0 it was a stub that threw on call… so it never ran… In P1 it is implemented, with `lower()` at `evaluate.ts:328` as the sole demotion path — but no handler calls it yet… (The line numbers cite P1 code; the 'never ran' claim is about P0 — the two versions must not be conflated.)"). In the full text: FIXED. |
| m1 — future-timestamp taxonomy | VERIFIED-FIXED per DeepSeek (via T-14; §3.3 "claimed but not shown") | **Confirmed in full text: §3.3 names it** ("the future-timestamp case (§3.5) is a third row — 'allowed by arithmetic, blocked in effect'"). FIXED. |
| m2 — `'COOLDOWN_14D'` vs `'NO_CHANGE'` | VERIFIED-FIXED (§6.3 note commits) | Agree |
| m3 — golden fixture stability / T-22 | VERIFIED-FIXED | Agree |
| m4 — `actionLicense` "NO" vs "SHOULD gain fields" | VERIFIED-FIXED (§5.1/§5.3 reconciled) | Agree |

Nothing in the audit was silently dropped: the three "MISSED" open-points items are
addressed (A6 pinned, A7 noted, T-23 added); all five missing test-coverage items
are present or explicitly blocked (T-17).

## Conditions for approval (DeepSeek)

1. Decide D-OPEN-1 before shipping `status`; if (i), either drop `status` or accept in writing that it ships SHADOW-only with finding 17 open. If (ii), T-17 becomes a required test.
2. Ratify D-OPEN-5 explicitly (`'COOLDOWN_14D'` vs `'NO_CHANGE'`).
3. Ratify D-OPEN-2 (24h periods).
4. Ratify D-OPEN-3 (throw on `null`).
5. Make T-10b and T-23 mandatory in the merge gate.
6. Restore the §3.2 reconciliation in the final text (M6) — **agent note: it is already in §3.2 of the full proposal; condition already met in the text.**
7. Commit A1 (KVS sparse-attribute) as a P2 precondition with T-20 as the gate.

## Open decisions (DeepSeek)

- **D-OPEN-1: agree with (ii)** (per-level entry minima; `nLive` pinning via D-P1-4/A6 ratified with it). Condition: ratify (ii) together with the field.
- **D-OPEN-2: agree with 24h periods.** Calendar days would need a timezone contract the blueprint does not give.
- **D-OPEN-5: agree with `'COOLDOWN_14D'`**, with the m2 caveat honoured (ratify the divergence).

## New risks introduced by the revision (DeepSeek)

1. `reason` parameter is bare `string` — no compile-time guard against a wrong-branch literal. Use a `Reason` union/const enum for the parameter (field can stay `string`).
2. T-19b does not specify HOW the writer failure is simulated — P2 needs a fault-injection seam; otherwise the test drifts from the real writer.
3. A7 wrongly classified "noted; no action" — `licenseStatus` is a public core function reading possibly-stale `n`/`nLive`; it needs a staleness contract (take `updatedAt` into account, or document "callers must show `updatedAt` alongside the result").
4. §0's table lists `status` as COMPUTE while §5.2's recommended diff contains only `reason` + `lastDemotionAt` — an Owner reading §0's table could approve the full variant by accident. The `status` row should say "COMPUTE, do not store; ship on the type only if D-OPEN-1 is decided (ii)".
5. Freeze-reopen scope creep: the §8 step-2 change note must enumerate the `nextLicense` arity change + `licenseStatus` helper, not just the type change.
6. A2 under-weighted: if P2 does not persist events, `reason` has no source of truth AND T-19/T-19b are moot — A2 should be a P2 precondition, not just an "Assumption". (A1 correctly UNVERIFIED with T-20 as gate; A4/A6 correctly handled.)

---

# Full DeepSeek reply (verbatim)

# Review of R-P1-1 Rev 2 against the Rev-1 audit

## (a) Verification of each audit finding

**B1 — `nextLicense` cannot set `reason` "from the branch taken".**
**VERIFIED-FIXED.** §1.4 item 2 now explicitly adds a fifth `reason: string` parameter to `nextLicense` and states, correctly, why derivation is impossible ("the NEE path (`evaluate.ts:305`) and the SHADOW-hold path (`evaluate.ts:352`) call `nextLicense` with identical `(current, level, ev, now)` arguments"). It also names the rejected alternative (post-hoc field mutation) and why it loses. T-18b (§6.5) pins the parameter is honoured by constructing two inputs with identical `(current, level, ev, now)` and asserting different reasons — exactly the test the audit asked for. Signature-change scoping is correct: `nextLicense` is module-local and not in the frozen set. Verified.

**B2 — "orphaned event is harmless" does not hold against T-19.**
**VERIFIED-FIXED.** §2.2 now states the failure window plainly: "the T-19 copy invariant is TRANSIENTLY violated: the latest event carries the NEW reason while the stored `License` still shows the OLD reason", and T-19 is scoped to "after every successful writer transaction" (§2.2, §2.4 rule 3, T-19 header). T-19b (§6.5) is added and asserts the exact three things the audit asked for: (i) License self-consistent on old values, (ii) divergence visible, (iii) next successful write restores the invariant. The event-first order is kept with a stated reason (reversal loses the audit trail). The "harmless" claim is now qualified correctly ("detectable but the T-19 copy invariant is TRANSIENTLY violated"). Verified.

**M1 — §0 mislabels "reduced variant".**
**VERIFIED-FIXED, with a cosmetic residue.** §0 now says "approve a TWO-STORED-ONE-COMPUTED variant … (It is 'reduced' only relative to storing all three fields; the honest scope is two stored fields, one computed — see §5.2.)" §5.2 says the same in the type diff. The word "reduced" survives once, but is explicitly re-glossed. The substance matches §5.2. Verified.

**M2 — `status` sold for non-SHADOW but undefined until D-OPEN-1.**
**PARTIALLY-FIXED.** §1.2 now says "until D-OPEN-1 is ratified, `status` is defined only for SHADOW, and the field does not deliver the finding-17 benefit" and §2.5 says "the `status` field as recommended is SHADOW-only until this decision is ratified". Good. **But the recommendation still ships `status` as part of the variant** (it is in §5.2's "recommended variant" diff and in the §0 summary table as COMPUTE-not-store). The audit's fix option was "gate the field's inclusion on D-OPEN-1, or explicitly scope the field to SHADOW-only and drop the finding-17 sales pitch". The revision does the second (scope to SHADOW-only) but keeps the finding-17 pitch as the sole stated reason `status` exists. That is coherent only if the Owner decides D-OPEN-1 (ii) at the same time. §0's "Open decisions" header does list D-OPEN-1 as a decision to settle "with this proposal", and §1.2 says "decide D-OPEN-1 together with the field, not after it" — so the coupling is named. Still, the doc does not say "if the Owner picks (i), do not ship `status` at all" (it says "if (i), status for non-SHADOW is always 'OK' and finding 17 stays open by decision" — which implies the field still ships, SHADOW-only, for the SHADOW NEE case). That is defensible but is exactly the "ship a field that is `'OK'`-or-undefined for the population that motivated it" outcome the audit flagged. **Partial: the coupling is named, the consequence for the (i) branch is a field that still ships and still under-delivers.**

**M3 — `licenseStatus` does not implement (ii).**
**VERIFIED-FIXED.** §2.1's helper now switches on `license.level` with per-level minima (SHADOW→`n<minForAssisted`, ASSISTED→`n<minForAssisted`, AUTONOMOUS→`nLive<minLiveForAutonomous`), exactly option (ii). The `nLive` pinning is folded in via D-P1-4 (A6). The (i)/(iii) alternatives are documented in §2.5 as alternatives. Verified.

**M5 — no test for `narrowPolicy` rejecting `noDemotionDaysForAutonomous`.**
**VERIFIED-FIXED.** T-23 (§6.5) asserts throw for 0, −1, 14.5, `"14"`, missing. The audit's UNVERIFIABLE claim (that `narrowPolicy` validates `demotionWindow` but not this field) is now stated as a fact in §6.5 ("validates … but does NOT validate `noDemotionDaysForAutonomous` at all") — still UNVERIFIABLE from the proposal text, but the test is the right shape and would catch it.

**M4 — §4.2 "one-level-per-call" asserted not shown.**
**PARTIALLY-FIXED.** T-10b (§6.3) is added and is the right test: "Evidence that triggers the demotion branch AND would pass `passesAutonomous` on the full set. Assert: the call returns the DEMOTED level … pinning the early return at `evaluate.ts:328` and the one-level-per-call rule (D-P1-2)". This is the positive assertion the audit asked for. **But §4.2 itself is not reproduced in the revision excerpt** — the audit's claim that §4.2's arithmetic is "load-bearing for T-10" is now backed by T-10b, so the substance is covered. However, §4.2's text is not re-shown, so a reader cannot confirm the arithmetic was not quietly edited. Mark partial for that reason: the test is the fix, the prose is unverified in this excerpt.

**M6 — "stub that threw" vs "sole demotion path at 328".**
**PARTIALLY-FIXED.** §3.2 is cited in §0's revision history as "clarified" but §3.2 is not in the excerpt. §7 A5 restates the claim ("`lower()` is called only from `evaluateLicense` (`evaluate.ts:328`); no handler, trigger, or dashboard code changes levels") without reconciling the "stub that threw" fact. So the reconciliation is claimed but not visible. Partial.

**m1 — future-timestamp taxonomy.**
**VERIFIED-FIXED.** §3.3 is not in the excerpt, but T-14 (§6.4) now names the case explicitly: "future lastDemotionAt blocks promotion … the arithmetic yields a negative difference, which is `< 14d`, so the promotion is blocked — §3.5. Pins that no special case is needed and that the safe direction holds." The taxonomy naming the case is claimed at §3.3 but not shown. Partial (same reason as M6).

**m2 — `'COOLDOWN_14D'` vs `'NO_CHANGE'` literal commitment.**
**VERIFIED-FIXED.** §6.3 note commits: "The test list below commits to `'COOLDOWN_14D'` (T-06/T-07 assert it). If the Owner instead directs `'NO_CHANGE'`, T-06/T-07's reason assertion collapses into the same string as an evidence-hold (T-18's hold branch) and the clock-vs-evidence diagnostic is lost — that is the cost of the blueprint literal." Exactly the reconciliation asked for.

**m3 — golden fixture stability / T-22.**
**VERIFIED-FIXED.** T-22 (§6.6) now states: "The fixture inputs are pre-change `License` rows (the `lastDemotionAt` attribute appears nowhere in `tests/licensing.test.ts` or `tests/golden.test.ts`), and `tests/golden.test.ts` exercises only pure scoring functions … with no `License` input, so it is unaffected by the change." That is the confirmation requested.

**m4 — `actionLicense` "NO" vs "SHOULD gain fields".**
**VERIFIED-FIXED.** §5.1 now says: "The 'NO' covers R-P1-1 proper only: the P2 rewiring IS a response-shape change — an additive one (new keys, existing keys unchanged) — see §5.3." §5.3 repeats: "response SHOULD gain … that is a response-shape ADDITION … backward-compatible for readers that ignore unknown keys." Reconciled.

**Audit points the revision silently dropped:**
- **The audit's OPEN POINTS "MISSED" list** had three items the first audit explicitly said belong in §7 and are absent: (i) the "live" set definitional inconsistency — **partially addressed** as A6 (pinned, not merely flagged); (ii) evidence staleness of stored `n`/`nLive` — **addressed** as A7; (iii) the `narrowPolicy` validation gap as an open decision — **addressed** as T-23 but still not raised as an open decision (it is tested, not decided; acceptable since the fix is unambiguous). So none are silently dropped.
- **The audit's TEST COVERAGE "missing" list** had five items; four are now present (T-18b, T-19b, T-23, T-22 fixture note) and the fifth ("T-17 asserts nothing concrete") is now explicitly BLOCKED with the decision's test consequence stated. Nothing dropped.
- **The audit's B1 fix option (b)** (post-hoc mutation) is named and rejected in §1.4 — good.
- **One thing genuinely dropped:** the audit's M6 asked to "reconcile 'stub that threw' with 'sole demotion path at line 328'". The revision claims a §3.2 clarification but does not restate the reconciliation. A reviewer without §3.2 in front of them cannot verify it. That is a real omission in this excerpt.

## (b) Recommendation to the Owner

**APPROVE-WITH-CONDITIONS.** Strongest reason: the correctness-critical field (`lastDemotionAt`) is now correctly specified, the two blockers are genuinely fixed with tests that would catch the original defects, and the remaining gaps are scoping/process conditions rather than design errors. The conditions:

1. **Decide D-OPEN-1 before shipping `status`.** If (i) is chosen, either drop `status` from the variant or accept in writing that the field ships SHADOW-only and finding 17 stays open. If (ii) is chosen, T-17 becomes a required test, not a placeholder.
2. **Ratify D-OPEN-5 explicitly** (`'COOLDOWN_14D'` vs `'NO_CHANGE'`). The test list commits to the former; the Owner must either ratify the blueprint divergence or direct the latter and accept the collapsed diagnostic.
3. **Ratify D-OPEN-2** (24h periods) — the arithmetic is correct and the helper already exists; calendar days would be a larger change.
4. **Ratify D-OPEN-3** (throw on `null`) — fail-closed, consistent with the codebase.
5. **Make T-10b and T-23 mandatory in the merge gate**, not "nice to have" — they are the only coverage for the one-level-per-call and `narrowPolicy` gaps respectively.
6. **Restore the §3.2 reconciliation in the final text** (M6) so a reviewer can confirm the "stub that threw" vs "line 328" point without the source.
7. **Commit A1 (KVS sparse-attribute) as a P2 precondition** with T-20 as the gate — do not let the writer land before T-20 is green.

**Variant to approve: TWO-STORED-ONE-COMPUTED** (`lastDemotionAt` + `reason` stored, `status` computed). The full three-field variant adds a staleable derived value with no correctness gain; the codebase's F2/F3 history is the argument. If the Owner wants `status` on the type for API shape, add it as a read-time-populated optional, never persisted as truth.

## (c) Open decisions

**D-OPEN-1 — recommend (ii), agree.** (ii) is the only option derivable from numbers the blueprint defines (the entry minima). (i) leaves finding 17 open; (iii) is misleading for the AUTONOMOUS `n=25, nLive=3` case. The `nLive` pinning via D-P1-4/A6 is the right disambiguation and should be ratified with (ii). **Condition:** ratify (ii) at the same time as the field, per condition 1 above; do not let `status` ship under (i) without an explicit "finding 17 stays open" record.

**D-OPEN-2 — agree with 24h periods.** The helper `passesNoDemotionWindow` already implements the `>=` ms window and the audit confirmed the arithmetic (1,209,600,000 ms boundary; T+14d−1ms blocks; T+14d allows). Calendar days would require a timezone contract the blueprint does not give. Ratify.

**D-OPEN-5 — agree with `'COOLDOWN_14D'`, with the m2 caveat now honoured.** The §6.3 note commits the test list and states the cost of `'NO_CHANGE'` (diagnostic collapse). This is a blueprint divergence and must be ratified, not assumed; condition 2 covers it.

## (d) New risks introduced by the revision

1. **`reason` parameter widens `nextLicense`'s arity without a compile-time guard against wrong-branch literals.** T-18b catches the B1 case, but nothing catches a branch that passes the wrong literal (e.g. `'NO_CHANGE'` on the demotion path). Consider a union type `Reason` (or a const enum) for the parameter instead of bare `string`, so a typo is a type error. The `License.reason` field can stay `string` for forward-compat, but the parameter should be the union.
2. **T-19b simulates a writer failure but does not specify HOW** ("Simulate a writer transaction that writes the LicenseEvent row then fails"). P2 will need a fault-injection seam; if the writer is a single function with no seam, T-19b becomes a mock-heavy test that can drift from the real writer. Flag: the writer must be structured so the two writes are separable for test.
3. **`licenseStatus` reads `license.n` and `license.nLive` from a possibly-stale row (A7).** A7 marks this "noted; no action", but the helper is a public core function — a consumer that calls it on a stale row gets a confident wrong answer with no staleness signal. **A7 is wrongly classified as "no action":** the helper should either take `updatedAt` freshness into account or its doc comment must say "callers must show `updatedAt` alongside the result". Add that to §2.1's helper comment before approval.
4. **`status` field inclusion is coupled to D-OPEN-1 but the §5.2 "recommended variant" diff still contains `reason` and `lastDemotionAt` only** — good — while §0's table lists `status` as COMPUTE. If the Owner reads §0's table as "ship all three", they will get the full variant by accident. The table's `status` row should say "COMPUTE, do not store; ship on the type only if D-OPEN-1 is decided (ii)".
5. **Freeze-reopen scope creep risk.** §5.1 correctly says the `License` type is the only frozen thing touched, but the `nextLicense` arity change plus the `licenseStatus` helper are both new surface. Neither is frozen, but the freeze doc §8 step 2 change note must enumerate them so a later reviewer does not think only the type changed. Add to condition list.
6. **§7 assumption classification:** A7 is the one wrongly marked "noted; no action" (see item 3). A2 is correctly flagged but under-weighted — if P2 does not persist events, `reason` has no source of truth AND the T-19/T-19b invariant is moot; A2 should be a P2 precondition, not just an "Assumption". A1 is correctly UNVERIFIED with T-20 as the gate. A4 is correctly verified-but-incomplete (the `narrowPolicy` gap is now T-23). A6 is correctly PINNED. No other misclassifications.

---

**Verdict summary.** Both blockers are genuinely fixed with the right tests (T-18b, T-19/T-19b), and the major M1/M3/M5 and all four minors are substantively addressed. M2 and M4/M6 are partial: M2 names the D-OPEN-1 coupling but still ships `status` with the finding-17 pitch intact and does not say "drop `status` if (i)"; M4 is fixed by T-10b but §4.2's prose is not re-shown; M6's §3.2 reconciliation is claimed but not visible in the excerpt. The revision introduces four new risks worth naming: the bare-`string` `reason` parameter (use a union), the unspecified T-19b failure seam, A7 being wrongly marked "no action" when the public `licenseStatus` helper needs a staleness contract, and the §0 table's `status` row not stating the (i)-branch consequence. Recommendation: **APPROVE-WITH-CONDITIONS** on the TWO-STORED-ONE-COMPUTED variant, with D-OPEN-1/2/3/5 decided at approval time, T-10b and T-23 mandatory, A1 gated by T-20, and the §3.2 reconciliation restored. Do not approve the full three-field variant.