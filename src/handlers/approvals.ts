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
import { tryWriteEstimate, numericFieldValue } from './actions';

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
// src/index.ts. (The temporary smoke `check=approve` case used to call
// this same handler; removed with smoke in P5.)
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
  // P4b review fix (BLOCKER 2): this lookup is per-forecast
  // (by-forecast index), never the capped global list — a verdict
  // older than the newest 100 decisions must still decide.
  const siblings = await deps.gateStore.listDecisionsByForecast(decision.forecastId);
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
    try {
      await deps.gateStore.save(record);
    } catch (e) {
      return {
        status: 'ERROR',
        reasons: ['APPROVAL_NOT_RECORDED'],
        message: `Rejection could not be recorded: ${(e as Error).message}`,
      };
    }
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
  // P4b review fix (MAJOR 3 recovery): if the field already holds
  // exactly the forecast's points, the outcome the approval wants is
  // already true — a previous attempt wrote it but failed to record,
  // or a human wrote the same value. Record the approval instead of
  // refusing. A DIFFERENT value (or a non-numeric value) still
  // refuses: never overwrite a human's estimate. The strict numeric
  // read (re-review) means "" / " " / objects never count as our
  // points, even on a 0-point forecast.
  let alreadyWritten = false;
  if (field.value !== null && field.value !== undefined) {
    if (numericFieldValue(field.value) === forecast.points) {
      alreadyWritten = true;
    } else {
      return {
        status: 'WRITE_FAILED',
        reasons: ['ALREADY_ESTIMATED'],
        message: `${forecast.issueKey} already has an estimate; nothing written.`,
      };
    }
  }
  if (!alreadyWritten) {
    const written = await tryWriteEstimate(deps.jira, forecast.issueKey, field.id, forecast.points);
    if (!written.ok) {
      return {
        status: 'WRITE_FAILED',
        reasons: [written.reason],
        message: `Estimate NOT written to ${forecast.issueKey} (${written.reason}). Forecast stays shadow.`,
      };
    }
  }
  const record: GateDecision = {
    id: approvalRecordId(decision.id, 'ALLOW', [...decision.reasons, 'HUMAN_APPROVAL']),
    forecastId: decision.forecastId,
    decision: 'ALLOW',
    reasons: [...decision.reasons, 'HUMAN_APPROVAL'],
    claimConfidence: decision.claimConfidence,
    ...(decision.provenHitRate !== undefined ? { provenHitRate: decision.provenHitRate } : {}),
    createdAt: now.toISOString(),
  };
  // P4b review fix (MAJOR 3): save the ALLOW record BEFORE marking
  // the forecast VISIBLE — a failed save must not leave a VISIBLE
  // forecast with no ALLOW record. If either step fails, return ERROR:
  // the estimate is on the ticket, and retrying recognises it as
  // already written (above) or reports ALREADY_DECIDED.
  try {
    await deps.gateStore.save(record);
    await deps.updateForecast(decision.forecastId, { visibility: 'VISIBLE' });
  } catch (e) {
    return {
      status: 'ERROR',
      reasons: ['APPROVAL_NOT_RECORDED'],
      message: `Estimate is on ${forecast.issueKey} but the approval could not be recorded: ${(e as Error).message}. Retry the approval — it will be recognised as already written, or reported as already decided.`,
    };
  }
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
