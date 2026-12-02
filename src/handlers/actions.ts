// Rovo action handlers (blueprint §5.1, §11.2).
// P0: validate, read the ticket via asApp, record a SHADOW forecast in KVS.
// P2: the forecast is locked to the canonical outcome contract
// (lockContract, D-P1-1) and stored with full domain fields (F4/F6/F14).
// P4a: the autonomy gate is evaluated on the stored evidence and the
// decision persisted before any write; an AUTONOMOUS ALLOW writes the
// estimate via asApp, anything else holds it for approval.
// License evaluation + gate live in P1/P2; every new agent starts SHADOW.
import { defaultPolicy } from '../config/policy.default';
import { lockContract } from '../core/contract/lock';
import { gate, licenseStatus } from '../core/licensing/evaluate';
import type { GateDecision, License } from '../core/domain/types';
import { getIssue, setIssueField } from '../adapters/jira/client';
import { findEstimateFieldId } from '../adapters/jira/fields';
import {
  listForecastsByIssue,
  saveContract,
  saveForecast,
  updateForecast,
} from '../adapters/storage/ledger';
import { KvsGateDecisionStore } from '../adapters/storage/gateDecisionStore';
import { KvsLicenseStore } from '../adapters/storage/kvsLicenseStore';
import { AGENT_LABEL } from './resolve';

interface ProposePayload {
  issueKey?: string;
  storyPoints?: number;
  confidence?: number;
  rationale?: string;
}

interface LicensePayload {
  agentLabel?: string;
}

const SCALE = defaultPolicy.category.scale as unknown as number[];

// P4b re-review fix: strict numeric reading of a Jira field value.
// Jira returns a numeric custom field as a number, or sometimes as a
// numeric string ("5"). Bare Number() is unsafe here — Number("") and
// Number(" ") are 0, Number({}) is NaN — so only a number, or a
// non-empty string that parses to a finite number, counts. Anything
// else (null, "", objects, "5 pts") is undefined: present but not a
// number, so callers treat it as "filled with something else".
export function numericFieldValue(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

// P4a: write one estimate via asApp, fail-closed. The Jira client is
// a parameter (not the module import) so both actionPropose and the
// approve-to-write handler (P4b) can share it with their own client —
// the live asApp client in production, injected fakes in tests.
// Re-reads the issue immediately before writing (a human may have
// filled the field since propose time) and confirms the write landed
// by re-reading after (the same confirm the removed smoke `write`
// check used).
// The re-read NARROWS the race but cannot close it: Jira's issue
// update is unconditional (no compare-and-set), so a human writing
// between the pre-read and the set would be overwritten. Accepted
// risk (Lebrel P4 review, MAJOR 5) — the window is two sequential
// API calls, and the alternative (never writing) defeats the feature.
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
  // P4b review fix (MAJOR 4): Jira may return a numeric custom field
  // as a string ("5") — compare numerically, or a landed write would
  // be reported WRITE_NOT_CONFIRMED. numericFieldValue is strict:
  // "" / " " / objects are NOT numbers (bare Number() would call
  // "" and " " zero).
  if (numericFieldValue((after.fields as Record<string, unknown>)[fieldId]) !== points) {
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

  // Ticket must exist and have no estimate yet.
  let issue;
  try {
    issue = await getIssue(issueKey);
  } catch (e) {
    return { status: 'REJECTED', reasons: ['ISSUE_NOT_FOUND'], message: `Cannot read ${issueKey}: ${(e as Error).message}` };
  }
  const estimateField = await findEstimateFieldId(issue.fields);
  if (estimateField && estimateField.value !== null && estimateField.value !== undefined) {
    return { status: 'REJECTED', reasons: ['ALREADY_ESTIMATED'], message: `Ticket already has an estimate (${estimateField.name}).` };
  }

  // One scored forecast per agent per ticket; a repeat is superseded, unscored.
  const existing = await listForecastsByIssue(issueKey);
  if (existing.some((f) => f.agentLabel === AGENT_LABEL && f.status !== 'SUPERSEDED')) {
    const now = new Date().toISOString();
    await saveForecast(`fc_${AGENT_LABEL}_${issueKey}_${Date.now()}`, {
      agentLabel: AGENT_LABEL,
      issueKey,
      points,
      confidence,
      status: 'SUPERSEDED',
      created: Date.now(),
      rationale: rationale.slice(0, 500),
      mode: 'live',
      visibility: 'HIDDEN',
    });
    console.log(`actionPropose superseded repeat forecast for ${issueKey} at ${now}`);
    return { status: 'RECORDED_UNSCORED', reasons: ['SUPERSEDED'], message: 'A forecast already exists for this ticket; this one is recorded as superseded and not scored.' };
  }

  const nowDate = new Date();
  const forecastId = `fc_${AGENT_LABEL}_${issueKey}_${Date.now()}`;
  const cfg = contractConfig(forecastId);
  const contract = lockContract(cfg, nowDate);
  await saveContract(contract.hash, {
    categoryId: cfg.categoryId,
    version: cfg.version,
    scale: cfg.scale,
    tolerance: cfg.tolerance,
    resolution: cfg.resolution,
    finalValueSource: cfg.finalValueSource,
    ttlDays: cfg.ttlDays,
    requireEmptyFieldAtLock: cfg.requireEmptyFieldAtLock,
    lockedAt: contract.createdAt,
  });
  await saveForecast(forecastId, {
    agentLabel: AGENT_LABEL,
    issueKey,
    points,
    confidence,
    status: 'PENDING',
    created: Date.now(),
    rationale: rationale.slice(0, 500),
    contractHash: contract.hash,
    visibility: 'HIDDEN',
    mode: 'live',
  });
  const hash = contract.hash;
  console.log(`actionPropose recorded ${forecastId} points=${points} confidence=${confidence} contract=${hash.slice(0, 12)} rationale=${rationale.slice(0, 120)}`);
  // Report the real stored evidence (plan §2d): the license row's
  // count, or 0/20 only when the stored count really is 0.
  const licenseStore = new KvsLicenseStore();
  const license = await licenseStore.getLicense(AGENT_LABEL, defaultPolicy.category.id);
  const n = license?.n ?? 0;
  const level = license?.level ?? 'SHADOW';
  const evidence = `Evidence: ${n}/20.`;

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

export async function actionLicense(payload: LicensePayload): Promise<Record<string, unknown>> {
  const agentLabel = payload.agentLabel || AGENT_LABEL;
  // Read the stored License row (plan §2d, F2/F3): `n` is the stored
  // count of RESOLVED (scored) forecasts, never PENDING rows.
  const store = new KvsLicenseStore();
  const license = await store.getLicense(agentLabel, defaultPolicy.category.id);
  if (license === undefined) {
    return {
      licenseLevel: 'SHADOW',
      agentLabel,
      n: 0,
      nLive: 0,
      minForAssisted: defaultPolicy.evidence.minForAssisted,
      minLiveForAutonomous: defaultPolicy.evidence.minLiveForAutonomous,
      message: `Agent ${agentLabel} is SHADOW with 0 scored forecasts (${defaultPolicy.evidence.minForAssisted} needed for ASSISTED). No stored license row yet.`,
    };
  }
  // A7: callers display `updatedAt` with the result — this action's
  // message is the caller here, so it carries the stored `updatedAt`.
  const status = licenseStatus(license, defaultPolicy);
  return {
    licenseLevel: license.level,
    agentLabel,
    n: license.n,
    nLive: license.nLive,
    hitRate: license.hitRate,
    wilsonLow: license.wilsonLow,
    naiveHit: license.naiveHit,
    bss: license.bss,
    status,
    updatedAt: license.updatedAt,
    minForAssisted: defaultPolicy.evidence.minForAssisted,
    minLiveForAutonomous: defaultPolicy.evidence.minLiveForAutonomous,
    message: `Agent ${agentLabel} is ${license.level} (${status}) with ${license.n} scored forecasts (${license.nLive} live) — updated ${license.updatedAt}.`,
  };
}
