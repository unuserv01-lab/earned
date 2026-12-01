# R-P1-1 — Lebrel Adversarial Review of the Implementation

| Field | Value |
|---|---|
| Date | 1 Dec 2026 ~17:49 WIB |
| Model | `lebrel/deepseek-v4.1-flash-uncensored` (Lebrel; fallback set to the same Lebrel model — routed `deepseek/*` models return HTTP 402 and were never used) |
| Prompt | `/tmp/rp11-review-prompt.txt` (4,477-byte instruction + full diff `fe5a17e..HEAD` of `src/core/domain/types.ts`, `src/core/licensing/evaluate.ts`, `src/adapters/storage/licenseWriter.ts`, `tests/licensing.test.ts`, `tests/license-writer.test.ts`; 43,168 bytes total) |
| Reply | 5,721 bytes, pasted verbatim below |
| Est. tokens | ~10,800 in / ~1,430 out (bytes ÷ 4) |
| Est. cost | ~$0.0055 ($0.33 in / $1.32 out per 1M tokens) |
| Parameters | `--max-tokens 4000 --temperature 0.2` |
| Scope | ONE adversarial review pass of the R-P1-1 implementation (code review only — no Lebrel code entered the repo) |

## Reply (verbatim)

**VERDICT: APPROVE-WITH-FIXES**

**FINDINGS**

F1. **MAJOR** — `src/core/licensing/evaluate.ts:361` (NEE branch) — `need ${policy.evidence.minForAssisted - ev.nTotal} more` uses `ev.nTotal`, but the SHADOW/ASSISTED gate `passesAssisted` and `licenseStatus` both key off `n` (HIDDEN count), and the spec's `n < minForAssisted` (point 1) is on `n`. `nTotal` counts all resolved forecasts including VISIBLE. If a SHADOW agent has VISIBLE forecasts, the deficit message understates the gap and can even go negative-ish relative to the real gate. Fix: use `ev.n` (the HIDDEN count) in the template, matching `licenseStatus` and `passesAssisted`. Add a test with VISIBLE rows present to pin it.

F2. **MAJOR** — `tests/licensing.test.ts` T-18b "reason distinguishes branches nextLicense cannot" — the `bRows` fixture appends 5 misses to `fixtureA`-with-confidence-0.8. `fixtureA` already has 3 misses at the tail; appending 5 more misses at 0.8 gives last-10 = 5 hits/5 misses at 0.8 → meanBrier10 = 0.5·0.04 + 0.5·0.64 = 0.34 ≥ ref10 0.25, so this actually **demotes**? No — level is SHADOW, `lower('SHADOW')` is SHADOW, so it returns via the demotion branch with reason `DEMOTION_BRIER`, not `NO_CHANGE`. The test asserts `b.reason === 'NO_CHANGE'` and it passes — meaning the fixture does NOT exercise the "hold" branch it claims; it exercises the demotion branch that happens to also yield SHADOW. The comment "nTotal 25 but failing passesAssisted -> hold" is wrong about which branch fires. Fix: build a fixture that clears the demotion window (or is too short for it) but fails `passesAssisted`, and assert the branch via a distinguishing signal (e.g. `lastDemotionAt` unchanged AND reason NO_CHANGE with a fixture that would demote if it could).

F3. **MAJOR** — `tests/licensing.test.ts` T-10b — the "setup guard" asserts `ev.wilsonLow >= naiveHitRate + 0.05` and `ev.bss >= 0.05`, but `passesAutonomous` also requires `nLive >= minLiveForAutonomous` (checked) and the demotion branch requires the last-10 Brier condition. The guard does not assert the demotion condition (`meanBrier10 >= r10*(1-r10)`) directly, so if the fixture drifts the test could pass the guard yet not actually be in the demotion branch — the `expect(out.level).toBe('ASSISTED')` would then be satisfied by a cooldown/hold, not a demotion. It does assert `reason === 'DEMOTION_BRIER'`, which pins it — acceptable, but the guard comment ("would pass passesAutonomous") is only half-verified. Minor hardening: assert the demotion predicate explicitly.

F4. **MINOR** — `src/adapters/storage/licenseWriter.ts:56` `stripUndefined` — shallow copy is fine for the current flat `License`, but `getLicense` returns `{ ...row }` of the already-stripped object, so `'lastDemotionAt' in back2 === false` holds only because `stripUndefined` ran on save. If a future caller mutates the returned object and re-saves, absent-vs-undefined is preserved only by luck of the strip-on-save. Not a bug now; note it. Also `saveEvent`/`getLatestEvent` shallow-copy `evidence` by reference — a caller mutating `event.evidence` after save corrupts stored history. Fix: deep-ish copy `evidence` in `saveEvent` and `getLatestEvent`.

F5. **MINOR** — `tests/license-writer.test.ts` T-19b — the "restore" step re-writes the *same* `second` license and asserts the invariant. It does not assert that the transiently-violated state is actually observable as a *stale License vs newer event* mismatch beyond `reason` (it checks `reason` only, not `level`/`lastDemotionAt` divergence). The spec point 5 says the stored License must show OLD level/reason — level is checked, good — but the "next successful write restores" is a tautology given the writer always writes the passed license. Acceptable; flag as weak, not wrong.

F6. **MINOR** — `tests/licensing.test.ts` T-17 — two `it` blocks share the identical name `'T-17 status for ASSISTED below minimum (D-OPEN-1 (ii))'` and `'T-17 status for AUTONOMOUS below live minimum (D-OPEN-1 (ii))'` — actually distinct, fine. But the AUTONOMOUS block's third assertion (`n:16, nLive:16 → OK`) is the only thing distinguishing option (ii) from (iii); it is present and correct. No fix.

F7. **MINOR** — `src/core/licensing/evaluate.ts` `licenseStatus` — the nested ternary is correct but the SHADOW and ASSISTED arms are identical (`n < minForAssisted`); collapsing them would be clearer. Not a bug.

**CORRECTNESS CONFIRMED**
- Cooldown boundary: `>=` at exactly 14d allows (T-08), 14d−1ms blocks (T-07); `passesNoDemotionWindow` uses `now - last >= days*ms` — correct direction.
- Future `lastDemotionAt` yields negative diff < window → blocks (T-14) — correct.
- Demotion detection via `LEVEL_ORDER` decrease, stamping `now`; promotion preserves prior value including undefined (T-04/T-05) — correct.
- Demotion returns early before promotion branch (T-10b) — correct ordering.
- `narrowPolicy` `posInt` on `noDemotionDaysForAutonomous` rejects 0/neg/non-int/non-number/missing (T-23) — correct.
- `narrowLicense` throws on null/non-string/non-date `lastDemotionAt` and non-string `reason` — correct.
- Writer order event-then-license with `failAfterEvent` seam — matches spec point 5.
- `Reason` union literals exact; template `need ${number} more` present; typo is compile error.

**TESTS**
- **T-18b**: not actually proven — fixture lands in the demotion branch, not the hold branch (F2).
- **T-10b**: proven via `reason === 'DEMOTION_BRIER'`, but the "would promote" guard is incomplete (F3).
- All other mandatory T-IDs (T-10b, T-17, T-18, T-19, T-19b, T-20, T-22, T-23) are genuinely exercised. T-20 in-memory-only is the known P2 gate, not re-flagged.
## Dispositions (implementer — every finding verified against the code before acting)

- **F1 (MAJOR, NEE deficit uses `ev.nTotal`) — REJECTED, reviewer misread.** `computeEvidence` filters HIDDEN first (`counted = resolved.filter(f => f.visibility === 'HIDDEN')`; `nTotal = counted.length`), so `ev.nTotal` IS the HIDDEN count and the deficit `minForAssisted − ev.nTotal` matches blueprint §7 line 444 exactly (`all` there is HIDDEN-filtered too). No code change. Cross-checked by T-15/T-18 (`'need 15 more'` for 5 HIDDEN rows).
- **F2 (MAJOR, T-18b fixture lands in the demotion branch) — REJECTED, reviewer misread.** The demotion branch is guarded by `current.level !== 'SHADOW'` (`evaluate.ts`); T-18b runs at SHADOW, so the branch cannot fire and the test genuinely exercises the hold path (`NO_CHANGE`). The reviewer also misread the fixture's last-10 composition. No code change.
- **F3 (MAJOR, T-10b guard incomplete) — FIXED in `4e88c24`.** The test now asserts the demotion predicate explicitly on the last 10 rows (r10 0.6, meanBrier10 0.25 ≥ ref10 0.24).
- **F4 (MINOR, `evidence` shared by reference) — FIXED in `2759ae8`.** `InMemoryLicenseStore.saveEvent` and `getLatestEvent` now copy `evidence` one level deep (`evidence` is flat `Record<string, number>`). The reviewer's `stripUndefined`/`getLicense` note needs no change: `License` is flat scalars, so `{ ...row }` is a full copy and strip-on-save is the deterministic mechanism T-20 pins.
- **F5 (MINOR, T-19b restore step weak) — STRENGTHENED in `4e88c24`.** Clause (ii) now also pins the `createdAt`/`updatedAt` divergence (latest event `2026-12-16` vs stored License `2026-11-30`). The restore step itself is kept as specified (proposal §6.5 (iii)).
- **F6 — NO ACTION.** Reviewer confirms correct.
- **F7 (MINOR, collapse identical ternary arms) — REJECTED as style.** The explicit per-level arms in `licenseStatus` document D-OPEN-1 (ii) — SHADOW/ASSISTED share a threshold by decision, not by accident; collapsing would hide the decision structure.

**Result:** verdict stands as APPROVE-WITH-FIXES with all fixes applied (2 fix commits above); the 2 rejected MAJORs were verified false against the code, not skipped. No Lebrel code entered the repo. Full `npm run ci` re-run after the fixes: see `docs/p1-build-log.md` (R-P1-1 entry).
