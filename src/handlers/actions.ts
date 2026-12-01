// Rovo action handlers (blueprint §5.1, §11.2).
// P0: validate, read the ticket via asApp, record a SHADOW forecast in KVS.
// P2: the forecast is locked to the canonical outcome contract
// (lockContract, D-P1-1) and stored with full domain fields (F4/F6/F14).
// License evaluation + gate live in P1/P2; every new agent starts SHADOW.
import { defaultPolicy } from '../config/policy.default';
import { lockContract } from '../core/contract/lock';
import { licenseStatus } from '../core/licensing/evaluate';
import { getIssue } from '../adapters/jira/client';
import { findEstimateFieldId } from '../adapters/jira/fields';
import {
  listForecastsByIssue,
  saveContract,
  saveForecast,
} from '../adapters/storage/ledger';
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
  return {
    status: 'RECORDED_SHADOW',
    forecastId,
    licenseLevel: level,
    reasons: ['LICENSE_LEVEL'],
    message: `Forecast recorded and hidden. Evidence: ${n}/20.`,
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
