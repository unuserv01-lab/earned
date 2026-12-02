# Adversarial review — EARNED P4 write paths

## Findings

### BLOCKER 1 — Approve-after-ALLOW double-write (no sibling check against the gate's own ALLOW)
**File:** `src/handlers/approvals.ts`, the sibling check (~lines 88–100) and the ALLOW branch.

The sibling check only rejects when a sibling is `ALLOW` or `REJECT`. But `actionPropose`'s gate writer can itself produce an `ALLOW` record (AUTONOMOUS path) and then write. That ALLOW *is* a sibling with `decision === 'ALLOW'`, so the check does catch it — **but only if that ALLOW is within the newest 100 decisions** (see BLOCKER 2). More importantly, the check is done *before* the write, and there is no re-check after `tryWriteEstimate`. Two concurrent `decideApproval` calls on the same forecast both pass the sibling check (neither has saved its ALLOW yet), both call `tryWriteEstimate`. `tryWriteEstimate` re-reads the field and returns `ALREADY_ESTIMATED` for the loser — so the loser returns `WRITE_FAILED` and writes nothing. That part is actually safe. **However** the loser has already been told `WRITE_FAILED` while the winner wrote — acceptable. The real hole is BLOCKER 2.

**Trigger:** two approvals racing, or approve racing the gate writer. **Minimal fix:** none strictly required for the race (tryWriteEstimate's re-read covers it), but see BLOCKER 2 for the cap hole.

### BLOCKER 2 — `listDecisions(100)` cap lets an old ALLOW/REJECT be missed → double write
**File:** `src/handlers/approvals.ts`, sibling check.

`listDecisions(100)` returns the newest 100 across *all* forecasts. If a forecast's deciding sibling (its ALLOW or REJECT) is older than the newest 100 decisions, the filter finds no sibling and the decision is treated as pending again.

**Trigger:** a busy agent accumulates >100 decisions after a forecast was approved/rejected; a stale HOLD for that forecast is re-submitted to `decideApproval`. For an approve: `tryWriteEstimate` re-reads the field — if the field is still filled it returns `ALREADY_ESTIMATED` and no double write (safe-ish, but returns WRITE_FAILED and appends no record). For a **reject-after-approve** or **approve-after-reject** the field state does not protect you: a REJECT leaves the field empty, so a later approve of the same forecast *will write* even though a human already rejected it — and it appends a second ALLOW. Conversely a re-approve after a prior approve whose field was later cleared by a human will write again.

**Minimal fix:** don't rely on the capped list. Either (a) key the decision store by `forecastId` and do a direct lookup, or (b) have `listDecisions` support a `forecastId` filter that scans all values, or (c) store a `decidedForecastIds` marker. At minimum, the sibling check must be authoritative, not best-effort over a capped window.

### MAJOR 3 — Approve path marks VISIBLE before saving the ALLOW record; a KVS failure after write leaves VISIBLE with no ALLOW record
**File:** `src/handlers/approvals.ts`, ALLOW branch: `updateForecast(...VISIBLE)` then `gateStore.save(record)`.

If `gateStore.save(record)` throws after the estimate was written and the forecast marked VISIBLE, the handler rejects (unhandled) — but the write already happened and the forecast is VISIBLE with **no ALLOW record**. On retry, the sibling check finds no ALLOW (save failed), `tryWriteEstimate` sees the field filled → `ALREADY_ESTIMATED` → `WRITE_FAILED`, and the ALLOW record is *never* written. The audit trail permanently loses the human ALLOW for a written estimate.

**Trigger:** KVS `save` failure (throttle/transient) on the approve path after a successful Jira write. **Minimal fix:** save the ALLOW record *before* `updateForecast`, or wrap the save so a failure still records; and on the `ALREADY_ESTIMATED` branch, if the field already equals `forecast.points` and no ALLOW sibling exists, treat it as success and write the record rather than returning WRITE_FAILED.

### MAJOR 4 — `tryWriteEstimate` confirm uses `!==` on possibly-string Jira value
**File:** `src/handlers/actions.ts`, confirm block: `after.fields[fieldId] !== points`.

Jira commonly returns numeric custom fields as strings (`"5"`), or as `{ value: 5 }` for some field types. `"5" !== 5` is true → the write is reported `WRITE_NOT_CONFIRMED` even though it landed. On the approve path this returns `WRITE_FAILED` *after* the estimate was actually written, so the forecast stays shadow and no ALLOW record is appended — a written-but-not-marked state (violates fail-closed invariant #5).

**Trigger:** any Jira instance returning the story-point field as a string. **Minimal fix:** compare with `Number(after.fields[fieldId]) === points` (and handle the `{value}` shape), or coerce both sides.

### MAJOR 5 — `tryWriteEstimate` re-read race is not closed; confirm can pass on a stale/foreign value
**File:** `src/handlers/actions.ts`.

The pre-write re-read and the post-write confirm are two separate `getIssue` calls with the `setIssueField` between them. If a human fills the field between the pre-read and the set, the set overwrites the human's value (Jira set is unconditional), and the confirm sees `points` and reports success — the human's value is silently lost. The comment claims the re-read closes the race; it narrows but does not close it. This is inherent to a non-conditional set; note it, and if the field is a plain number the overwrite is the main risk.

**Minimal fix (if in scope):** acceptable to document; a true fix needs a conditional update or a compare-and-set. At minimum the confirm should also verify the value wasn't already `points` before the set (it does via the pre-read returning ALREADY_ESTIMATED — but only if the human's value differs from `points`; if the human set the *same* points, pre-read returns ALREADY_ESTIMATED and no write — fine).

### MINOR 6 — Approval record id can collide across two different source decisions with identical reasons
**File:** `src/handlers/approvals.ts`, `approvalRecordId`.

The id hashes `sourceId|decision|reasons`. `sourceId` is the source decision id, so two different source decisions differ — collision only if two source decisions share an id (they don't) or if the same source is decided twice with identical reasons (blocked by ALREADY_DECIDED). So no real collision with gate ids (different input shape) and none between approvals. **Note only** — but the claim "can never collide with a gate record" is only true because gate ids hash `forecastId|decision|reasons|confidence|wilsonLow` and approval ids hash `sourceId|...`; a gate id and an approval id *could* theoretically collide if a forecastId happened to equal a `gd-...` sourceId string — astronomically unlikely, note only.

### MINOR 7 — `check=approve` smoke returns HTTP 200 for all handler outcomes
**File:** `src/handlers/smoke.ts:355-356`.

`decideApproval` returns `DECISION_NOT_FOUND`, `ALREADY_DECIDED`, `WRITE_FAILED`, etc., all wrapped in `json(200, { ok: true, ...result })`. A curl caller sees `ok:true` for a failed write. Not a correctness bug in the handler, but the smoke can't distinguish success from failure by status. **Minimal fix:** map non-`APPROVED`/`REJECTED` statuses to a non-2xx or set `ok:false`. Also note the smoke passes `liveApprovalDeps()` which sets `now: new Date()` — fine.

### MINOR 8 — `decideApproval` does not validate `decisionId` shape
**File:** `src/handlers/approvals.ts`.

`getDecision(decisionId)` is called with whatever string arrives; a garbage id just yields `DECISION_NOT_FOUND`. Acceptable, note only. The smoke does require non-empty `decisionId` and `approve=true|false`, so no bypass there.

### MINOR 9 — Reject path saves the REJECT record with no forecast existence check
**File:** `src/handlers/approvals.ts`, reject branch.

Reject appends a REJECT record even if the forecast row is gone. Harmless (reject writes nothing), but the record references a nonexistent forecast. Note only.

## Things checked and found OK
- No path writes without ALLOW or human approval: gate writer only writes on `decision.decision === 'ALLOW'`; approve only writes after passing the pending + sibling checks. ✓
- Gate throw → no decision, no write (fail-closed). ✓
- `tryWriteEstimate` never throws; every failure is `{ok:false}`. ✓
- Approve re-checks field empty before write (via tryWriteEstimate pre-read) and returns WRITE_FAILED without marking VISIBLE on failure. ✓ (except MAJOR 4/3 interactions)
- Original gate record never overwritten (new record appended). ✓
- `field.value !== null && !== undefined` pre-check in approve is redundant with tryWriteEstimate but not harmful. ✓

## Verdict

The two BLOCKERs (capped sibling check → double write / reject-then-approve write; and the string-compare confirm causing written-but-shadow) plus the VISIBLE-before-record ordering are real. Fix BLOCKER 2, MAJOR 3, MAJOR 4 before deploy.

VERDICT: REJECT