# Adversarial review — EARNED P4 write paths (gate writer + approve-to-write)

You are an adversarial code reviewer. The code below is the NEW P4 write path of EARNED, a Forge/Jira app that licences AI agents to write story-point estimates onto Jira tickets. A wrong write is the worst failure mode: an estimate the agent has not earned lands on a real ticket and corrupts the shadow scoring loop. Review ONLY for correctness/safety bugs. Do not praise, do not suggest style changes, do not redesign.

## Context you must use (do not re-derive)

- `gate(forecast, license, proven)` (frozen, already tested): check order LICENSE_LEVEL → HOLDOUT → ALREADY_ESTIMATED → LOW_CONFIDENCE → OVERCLAIM → ALLOW. Any license below AUTONOMOUS returns HOLD with reasons ['LICENSE_LEVEL']. ALLOW is possible only for AUTONOMOUS. Its decision id is `gd-` + first 16 hex of sha256(`forecastId|decision|reasons|confidence|wilsonLow`).
- `actionPropose` (P4a): after saving a PENDING/HIDDEN forecast, evaluates gate() on the stored License row (fresh SHADOW when absent), saves the GateDecision, then: ALLOW → tryWriteEstimate + mark forecast VISIBLE; HOLD/SHADOW_ONLY → no write. If gate() throws, fail-closed: no decision, no write.
- `decideApproval` (P4b): a human approves/rejects a pending decision from the dashboard. Approve writes via tryWriteEstimate + marks VISIBLE + appends a NEW GateDecision (ALLOW, reasons [...orig, 'HUMAN_APPROVAL']). Reject appends REJECT, writes nothing. The original gate record is never overwritten.
- `KvsGateDecisionStore.listDecisions(limit=100)` returns newest-first across all decision values, capped at `limit`.
- `tryWriteEstimate` re-reads the issue before writing and confirms the write by re-reading after.
- The smoke `check=approve` case calls the SAME decideApproval handler as the resolver; it is temporary and removed in P5.

## What to hunt for (in priority order)

1. Any path where an estimate is written WITHOUT a gate ALLOW or a human approval.
2. Double-write / double-approve: can the same forecast be written twice (two ALLOWs, approve-after-ALLOW, approve racing the gate writer, re-approve after a failed first write)?
3. The ALREADY_DECIDED sibling check: `listDecisions(100)` — is the cap a hole? What if the sibling verdict is older than the newest 100?
4. The approval record id scheme: can it collide with a gate() id, or with another approval record? Can two different approvals produce the same id?
5. Fail-closed: on every Jira/KVS failure, is the outcome "no write, no misleading record"? Is there a path where the forecast is marked VISIBLE but no estimate was written, or written but not marked?
6. The tryWriteEstimate confirm: is `confirmed !== points` the right check (types: Jira may return a string/number)? Is the re-read race actually closed?
7. Anything in the smoke `check=approve` case that lets a caller bypass the handler's checks (missing validation, wrong params).

## Verdict format

For EACH finding: severity (BLOCKER = must fix before deploy, MAJOR = real bug, fix unless there is a reason not to, MINOR = note only), file + line, what happens, the exact input/state that triggers it, and the minimal fix. Then one line: VERDICT: APPROVE / APPROVE-WITH-FIXES / REJECT. If you find nothing above MINOR, say so explicitly — do not invent findings.

## Code under review

### src/handlers/approvals.ts (full)

// Approve-to-write handler (P4b, blueprint §5.4).
// A human approves (or rejects) a pending gate decision from the
// Approvals tab. Approving writes the estimate to the ticket via asApp
// and appends a NEW GateDecision record (ALLOW, reasons carry
// 'HUMAN_APPROVAL') — the original gate verdict is never overwritten,
// so the audit trail keeps both the gate's HOLD and the human's ALLOW.
// Rejecting appends a REJECT record and writes nothing.
//
// Only a pending decision (HOLD / SHADOW_ONLY) can be decided, and
// only while no ALLOW/REJECT record exists for the same forecast —
// after one human decision the forecast is decided, and a second
// approve/reject returns ALREADY_DECIDED. The write re-verifies the
// field is still empty immediately before writing (shared
// tryWriteEstimate from actions.ts); any write failure writes nothing
// and appends no record.
import { createHash } from 'node:crypto';
import type { ForecastRow } from '../adapters/storage/ledger';
import { getForecast, updateForecast } from '../adapters/storage/ledger';
import type { GateDecisionStore } from '../adapters/storage/gateDecisionStore';
import { KvsGateDecisionStore } from '../adapters/storage/gateDecisionStore';
import type { GateDecision } from '../core/domain/types';
import { getIssue, setIssueField } from '../adapters/jira/client';
import { findEstimateFieldId } from '../adapters/jira/fields';
import { tryWriteEstimate } from './actions';

export interface ApprovalDeps {
  gateStore: GateDecisionStore;
  getForecast(key: string): Promise<ForecastRow | undefined>;
  updateForecast(key: string, patch: Partial<ForecastRow>): Promise<void>;
  jira: {
    getIssue(key: string): Promise<{ fields: Record<string, unknown> }>;
    findEstimateFieldId(
      fields: Record<string, unknown>,
    ): Promise<{ id: string; name: string; value: unknown } | null>;
    setIssueField(key: string, fieldId: string, value: unknown): Promise<unknown>;
  };
  now?: Date;
}

// Live dependencies for the Forge runtime: real KVS gate store, real
// ledger rows, real asApp Jira client. Shared by the resolver in
// src/index.ts and the temporary smoke `check=approve` case so both
// call exactly the same handler.
export function liveApprovalDeps(): ApprovalDeps {
  return {
    gateStore: new KvsGateDecisionStore(),
    getForecast,
    updateForecast,
    jira: { getIssue, findEstimateFieldId, setIssueField },
    now: new Date(),
  };
}

// The human-decision record's id is content-addressed on the source
// decision + the new verdict + the new reasons (same `gd-` + sha256
// shape as gate()'s ids, different inputs, so it can never collide
// with a gate record — and re-deciding the same source decision with
// the same verdict would reproduce the same id).
function approvalRecordId(
  sourceId: string,
  decision: 'ALLOW' | 'REJECT',
  reasons: string[],
): string {
  return `gd-${createHash('sha256')
    .update([sourceId, decision, reasons.join(',')].join('|'), 'utf8')
    .digest('hex')
    .slice(0, 16)}`;
}

export async function decideApproval(
  decisionId: string,
  approve: boolean,
  deps: ApprovalDeps,
): Promise<Record<string, unknown>> {
  const decision = await deps.gateStore.getDecision(decisionId);
  if (decision === undefined) {
    return {
      status: 'DECISION_NOT_FOUND',
      reasons: ['DECISION_NOT_FOUND'],
      message: `No gate decision with id ${decisionId}.`,
    };
  }
  if (decision.decision === 'ALLOW' || decision.decision === 'REJECT') {
    return {
      status: 'ALREADY_DECIDED',
      reasons: ['ALREADY_DECIDED'],
      message: `Decision ${decisionId} is already ${decision.decision}.`,
    };
  }
  // A sibling verdict for the same forecast decides it too: the
  // original HOLD stays in the store, but it is no longer pending.
  const siblings = (await deps.gateStore.listDecisions(100)).filter(
    (d) => d.forecastId === decision.forecastId,
  );
  if (siblings.some((d) => d.decision === 'ALLOW' || d.decision === 'REJECT')) {
    return {
      status: 'ALREADY_DECIDED',
      reasons: ['ALREADY_DECIDED'],
      message: `Forecast ${decision.forecastId} already has a human decision.`,
    };
  }

  const now = deps.now ?? new Date();
  if (!approve) {
    const record: GateDecision = {
      id: approvalRecordId(decision.id, 'REJECT', [...decision.reasons, 'HUMAN_REJECTION']),
      forecastId: decision.forecastId,
      decision: 'REJECT',
      reasons: [...decision.reasons, 'HUMAN_REJECTION'],
      claimConfidence: decision.claimConfidence,
      ...(decision.provenHitRate !== undefined ? { provenHitRate: decision.provenHitRate } : {}),
      createdAt: now.toISOString(),
    };
    await deps.gateStore.save(record);
    console.log(`decideApproval ${decisionId}: REJECTED (human) for ${decision.forecastId}`);
    return {
      status: 'REJECTED',
      decisionId: record.id,
      sourceDecisionId: decision.id,
      forecastId: decision.forecastId,
      reasons: record.reasons,
      message: `Rejected by a human. No estimate written for ${decision.forecastId}.`,
    };
  }

  const forecast = await deps.getForecast(decision.forecastId);
  if (forecast === undefined) {
    return {
      status: 'FORECAST_NOT_FOUND',
      reasons: ['FORECAST_NOT_FOUND'],
      message: `No forecast row for ${decision.forecastId}; nothing to write.`,
    };
  }
  let issue;
  try {
    issue = await deps.jira.getIssue(forecast.issueKey);
  } catch {
    return {
      status: 'WRITE_FAILED',
      reasons: ['ISSUE_NOT_FOUND'],
      message: `Cannot read ${forecast.issueKey}; nothing written.`,
    };
  }
  const field = await deps.jira.findEstimateFieldId(issue.fields);
  if (field === null) {
    return {
      status: 'WRITE_FAILED',
      reasons: ['NO_ESTIMATE_FIELD'],
      message: `No Story Point field on ${forecast.issueKey}; nothing written.`,
    };
  }
  if (field.value !== null && field.value !== undefined) {
    return {
      status: 'WRITE_FAILED',
      reasons: ['ALREADY_ESTIMATED'],
      message: `${forecast.issueKey} already has an estimate; nothing written.`,
    };
  }
  const written = await tryWriteEstimate(deps.jira, forecast.issueKey, field.id, forecast.points);
  if (!written.ok) {
    return {
      status: 'WRITE_FAILED',
      reasons: [written.reason],
      message: `Estimate NOT written to ${forecast.issueKey} (${written.reason}). Forecast stays shadow.`,
    };
  }
  await deps.updateForecast(decision.forecastId, { visibility: 'VISIBLE' });
  const record: GateDecision = {
    id: approvalRecordId(decision.id, 'ALLOW', [...decision.reasons, 'HUMAN_APPROVAL']),
    forecastId: decision.forecastId,
    decision: 'ALLOW',
    reasons: [...decision.reasons, 'HUMAN_APPROVAL'],
    claimConfidence: decision.claimConfidence,
    ...(decision.provenHitRate !== undefined ? { provenHitRate: decision.provenHitRate } : {}),
    createdAt: now.toISOString(),
  };
  await deps.gateStore.save(record);
  console.log(`decideApproval ${decisionId}: APPROVED (human), wrote ${forecast.points} to ${forecast.issueKey}`);
  return {
    status: 'APPROVED',
    decisionId: record.id,
    sourceDecisionId: decision.id,
    forecastId: decision.forecastId,
    issueKey: forecast.issueKey,
    points: forecast.points,
    reasons: record.reasons,
    message: `Approved by a human. Estimate written to ${forecast.issueKey}: ${forecast.points} points.`,
  };
}

### src/handlers/actions.ts — tryWriteEstimate + P4a tail of actionPropose

// P4a: write one estimate via asApp, fail-closed. The Jira client is
// a parameter (not the module import) so both actionPropose and the
// approve-to-write handler (P4b) can share it with their own client —
// the live asApp client in production, injected fakes in tests.
// Re-reads the issue immediately before writing (a human may have
// filled the field since propose time) and confirms the write landed
// by re-reading after (same confirm the smoke `write` check does).
// Never throws: every failure is a { ok: false, reason }.
export async function tryWriteEstimate(
  jira: {
    getIssue(key: string): Promise<{ fields: Record<string, unknown> }>;
    setIssueField(key: string, fieldId: string, value: unknown): Promise<unknown>;
  },
  issueKey: string,
  fieldId: string | undefined,
  points: number,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (fieldId === undefined) return { ok: false, reason: 'NO_ESTIMATE_FIELD' };
  let issue;
  try {
    issue = await jira.getIssue(issueKey);
  } catch {
    return { ok: false, reason: 'ISSUE_NOT_FOUND' };
  }
  const current = (issue.fields as Record<string, unknown>)[fieldId];
  if (current !== null && current !== undefined) {
    return { ok: false, reason: 'ALREADY_ESTIMATED' };
  }
  try {
    await jira.setIssueField(issueKey, fieldId, points);
  } catch (e) {
    console.log(`writeEstimate failed for ${issueKey}: ${(e as Error).message}`);
    return { ok: false, reason: 'WRITE_FAILED' };
  }
  const after = await jira.getIssue(issueKey);
  if ((after.fields as Record<string, unknown>)[fieldId] !== points) {
    console.log(
      `writeEstimate not confirmed for ${issueKey}: field ${fieldId} is ${String((after.fields as Record<string, unknown>)[fieldId])}`,
    );
    return { ok: false, reason: 'WRITE_NOT_CONFIRMED' };
  }
  return { ok: true };
}

function contractConfig(forecastId: string) {
  // The canonical locked body (D-P1-1): categoryId, version, scale,
  // tolerance, resolution, finalValueSource, ttlDays,
  // requireEmptyFieldAtLock. createdAt/lockedAt and forecastId are NOT
  // hashed, so the hash is a stable contract id shared by every forecast
  // under this category config.
  return {
    forecastId,
    categoryId: defaultPolicy.category.id,
    version: defaultPolicy.category.version,
    scale: [...SCALE],
    tolerance: defaultPolicy.category.tolerance,
    resolution: 'first_transition_to_done',
    finalValueSource: 'estimate_field_at_done',
    ttlDays: defaultPolicy.category.ttlDays,
    requireEmptyFieldAtLock: true,
  };
}

export async function actionPropose(payload: ProposePayload): Promise<Record<string, unknown>> {
  const issueKey = payload.issueKey;
  const points = payload.storyPoints;
  const confidence = payload.confidence;
  const rationale = payload.rationale ?? '';

  if (!issueKey || typeof points !== 'number' || typeof confidence !== 'number') {
    return { status: 'REJECTED', reasons: ['MISSING_INPUT'], message: 'issueKey, storyPoints and confidence are required.' };
  }
  if (!SCALE.includes(points)) {
    return { status: 'REJECTED', reasons: ['NOT_ON_SCALE'], message: `Estimate must be on scale ${SCALE.join(', ')}.` };
  }
  if (confidence < 0.01 || confidence > 0.99) {
    return { status: 'REJECTED', reasons: ['CONFIDENCE_OUT_OF_RANGE'], message: 'Confidence must be between 0.01 and 0.99.' };
  }

### src/handlers/smoke.ts — check=approve case

344:      case 'approve': {
345-        // TEMPORARY (P4 live verification only — REMOVED in P5 with
346-        // the whole smoke harness): approve/reject one gate decision
347-        // through the SAME decideApproval handler the resolver calls,
348-        // so the ASSISTED write path is verifiable live via curl.
349-        // Usage: ?check=approve&decisionId=gd-...&approve=true|false
350-        const decisionId = qp(params, 'decisionId');
351-        const approve = qp(params, 'approve');
352-        if (!decisionId || (approve !== 'true' && approve !== 'false')) {
353-          return json(400, { ok: false, error: 'decisionId and approve=true|false required' });
354-        }
355-        const result = await decideApproval(decisionId, approve === 'true', liveApprovalDeps());
356-        return json(200, { ok: true, ...result });
357-      }
358-

### src/adapters/storage/gateDecisionStore.ts — getDecision (both stores)

export interface GateDecisionStore {
  save(decision: GateDecision): Promise<void>;
  getDecision(id: string): Promise<GateDecision | undefined>;
  listDecisions(limit?: number): Promise<GateDecision[]>;
}

export class KvsGateDecisionStore implements GateDecisionStore {
  async save(decision: GateDecision): Promise<void> {
    await gateDecisionEntity().set(
      decision.id,
      stripUndefined({
        forecastId: decision.forecastId,
        decision: decision.decision,
        reasons: JSON.stringify(decision.reasons),
        claimConfidence: decision.claimConfidence,
        provenHitRate: decision.provenHitRate,
        createdAt: decision.createdAt,
      }),
    );
  }

  async getDecision(id: string): Promise<GateDecision | undefined> {
    const row = await gateDecisionEntity().get(id);
    return row === undefined ? undefined : fromKvsRow(id, row);
  }

  async listDecisions(limit = 100): Promise<GateDecision[]> {
    const out: GateDecision[] = [];
    for (const value of GATE_DECISION_VALUES) {
      const { results } = await gateDecisionEntity()

  async save(decision: GateDecision): Promise<void> {
    this.decisions.push({ ...decision, reasons: [...decision.reasons] });
  }

  async getDecision(id: string): Promise<GateDecision | undefined> {
    const found = this.decisions.find((d) => d.id === id);
    return found === undefined ? undefined : { ...found, reasons: [...found.reasons] };
  }

  async listDecisions(limit = 100): Promise<GateDecision[]> {
    return [...this.decisions]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      .slice(0, limit)
      .map((d) => ({ ...d, reasons: [...d.reasons] }));

### src/handlers/actions.ts — P4a tail (gate evaluation + ALLOW/HOLD branches, lines 185-260)

  // P4a — gate-decision writer (blueprint §5.1): evaluate the autonomy
  // gate on the stored evidence and persist the decision BEFORE any
  // write. A SHADOW or ASSISTED license can only HOLD; only AUTONOMOUS
  // can ALLOW. If the gate itself throws (e.g. a corrupt stored row),
  // fail closed: no decision, no write — the P3 observable state.
  const gateStore = new KvsGateDecisionStore();
  let decision: GateDecision | null = null;
  try {
    const proven = {
      wilsonLow: license?.wilsonLow ?? 0,
      hitRate: license?.hitRate,
      n: license?.n,
    };
    // No stored row yet: the agent is a fresh SHADOW. This row is
    // never persisted — it only gives gate() a well-formed license.
    const forGate: License =
      license ??
      {
        agentId: AGENT_LABEL,
        categoryId: defaultPolicy.category.id,
        level: 'SHADOW',
        n: 0,
        nLive: 0,
        updatedAt: new Date().toISOString(),
        reason: 'FRESH',
      };
    decision = gate(
      { forecastId, issueKey, points, confidence, fieldEmpty: true },
      forGate,
      proven,
    );
    await gateStore.save(decision);
  } catch (e) {
    console.log(`actionPropose gate evaluation failed for ${forecastId}: ${(e as Error).message}`);
  }

  if (decision?.decision === 'ALLOW') {
    // AUTONOMOUS: write the estimate via asApp — but re-verify the
    // field is still empty immediately before writing (the gate saw it
    // empty at propose time; a human may have filled it since).
    const written = await tryWriteEstimate({ getIssue, setIssueField }, issueKey, estimateField?.id, points);
    if (written.ok) {
      await updateForecast(forecastId, { visibility: 'VISIBLE' });
      return {
        status: 'WRITTEN_AUTONOMOUS',
        forecastId,
        licenseLevel: 'AUTONOMOUS',
        reasons: [],
        message: `Estimate written to ${issueKey}: ${points} points (gate: ALLOW). ${evidence}`,
      };
    }
    return {
      status: 'WRITE_FAILED',
      forecastId,
      licenseLevel: 'AUTONOMOUS',
      reasons: [written.reason],
      message: `Estimate NOT written to ${issueKey} (gate: ALLOW, ${written.reason}). Forecast stays shadow. ${evidence}`,
    };
  }
  if (decision !== null && level !== 'SHADOW') {
    return {
      status: 'HELD_FOR_APPROVAL',
      forecastId,
      licenseLevel: level,
      reasons: decision.reasons,
      message: `Forecast recorded and hidden. Held for approval (gate: ${decision.reasons.join(', ')}). ${evidence}`,
    };
  }
  return {
    status: 'RECORDED_SHADOW',
    forecastId,
    licenseLevel: level,
    reasons: decision?.reasons ?? ['LICENSE_LEVEL'],
    message: `Forecast recorded and hidden. ${evidence}`,
  };
}
