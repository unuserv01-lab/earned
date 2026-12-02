REJECT

BLOCKER 2: FIXED — decide path now uses `listDecisionsByForecast`; KVS uses by-forecast index, InMemory filters+sorts. No capped global list on decide path.
MAJOR 3: FIXED — `save(record)` precedes `updateForecast(VISIBLE)`; both wrapped in try/catch returning ERROR; retry path hits `alreadyWritten` (field==points) or ALREADY_DECIDED.
MAJOR 4: FIXED — `Number(...) !== points` confirms "5"/5; see new finding on false-confirm.
MINOR 7: FIXED — `ok` now derived from `result.status`.

New findings:
- MAJOR — src/handlers/approvals.ts:167 `Number(field.value) === forecast.points` false-confirms: `Number(null)===0` (but null is guarded), `Number("")===0`, `Number(" ")===0`, and `Number(undefined)`→NaN. A human-set empty string or whitespace on a 0-point forecast is treated as already-written and the ALLOW is recorded without a write. Also `Number("5.0")===5` fine, but `Number("5 pts")`→NaN → WRITE_NOT_CONFIRMED false negative. Same coercion issue in tryWriteEstimate confirm (actions.ts:78).
- MAJOR — src/handlers/approvals.ts:167 `alreadyWritten` bypasses the REJECT-then-approve safety: after a REJECT the forecast is still shadow; if a human (or prior partial run) put the exact points on the ticket, approve records ALLOW with no write — acceptable, but combined with the empty-string case above a 0-point forecast with a blank field is approved with zero writes and no confirmation the field is actually set.
- MINOR — src/adapters/storage/gateDecisionStore.ts:83 KVS `listDecisionsByForecast` still `.limit(100)`; per-forecast so unlikely to overflow, but not unbounded — a forecast with >100 decisions (re-propose loops) could still miss an old ALLOW/REJECT. InMemory is unbounded → store drift.
- MINOR — src/handlers/approvals.ts:167 `Number(field.value)` where field.value type may be `unknown`; if it's an object/array, `Number({})`→NaN silently. No type guard.
- MINOR — src/handlers/approvals.ts:117 REJECT save now returns ERROR on throw, but the sibling check already ran; a retry after a partial REJECT save is fine (no record → not ALREADY_DECIDED), yet the ERROR message says "Rejection could not be recorded" while the HOLD may already be gone from caller's view — cosmetic only.