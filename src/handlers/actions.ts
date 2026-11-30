// Rovo action handlers (blueprint §5.1, §11.2).
// P0: validate, read the ticket via asApp, record a SHADOW forecast in KVS.
// License evaluation + gate live in P1/P2; every new agent starts SHADOW.
import { createHash } from 'node:crypto';
import { defaultPolicy } from '../config/policy.default';
import { getIssue, listFields } from '../adapters/jira/client';
import { listForecastsByAgent, listForecastsByIssue, saveForecast } from '../adapters/storage/ledger';

const AGENT_LABEL = 'earned-estimator';
const SCALE = defaultPolicy.category.scale as unknown as number[];

interface ProposePayload {
  issueKey?: string;
  storyPoints?: number;
  confidence?: number;
  rationale?: string;
}

interface LicensePayload {
  agentLabel?: string;
}

function contractHash(issueKey: string, now: string): string {
  const canonical = JSON.stringify({
    categoryId: defaultPolicy.category.id,
    createdAt: now,
    issueKey,
    scale: SCALE,
    tolerance: defaultPolicy.category.tolerance,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

async function findEstimateFieldId(issueFields: Record<string, unknown>): Promise<{
  id: string;
  name: string;
  value: unknown;
} | null> {
  const res = (await listFields('Story Point')) as { values?: Array<{ id: string; name: string }> };
  for (const f of res.values ?? []) {
    if (Object.prototype.hasOwnProperty.call(issueFields, f.id)) {
      return { id: f.id, name: f.name, value: issueFields[f.id] };
    }
  }
  return null;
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
    await saveForecast(`fc-${AGENT_LABEL}-${issueKey}-${Date.now()}`, {
      agentLabel: AGENT_LABEL,
      issueKey,
      points,
      confidence,
      status: 'SUPERSEDED',
      created: Date.now(),
    });
    console.log(`actionPropose superseded repeat forecast for ${issueKey} at ${now}`);
    return { status: 'RECORDED_UNSCORED', reasons: ['SUPERSEDED'], message: 'A forecast already exists for this ticket; this one is recorded as superseded and not scored.' };
  }

  const now = new Date().toISOString();
  const forecastId = `fc_${AGENT_LABEL}_${issueKey}_${Date.now()}`;
  await saveForecast(forecastId, {
    agentLabel: AGENT_LABEL,
    issueKey,
    points,
    confidence,
    status: 'PENDING',
    created: Date.now(),
  });
  const hash = contractHash(issueKey, now);
  console.log(`actionPropose recorded ${forecastId} points=${points} confidence=${confidence} contract=${hash.slice(0, 12)} rationale=${rationale.slice(0, 120)}`);
  return {
    status: 'RECORDED_SHADOW',
    forecastId,
    licenseLevel: 'SHADOW',
    reasons: ['LICENSE_LEVEL'],
    message: 'Forecast recorded and hidden. Evidence: 0/20.',
  };
}

export async function actionLicense(payload: LicensePayload): Promise<Record<string, unknown>> {
  const agentLabel = payload.agentLabel || AGENT_LABEL;
  const byAgent = await listForecastsByAgent(agentLabel, 100);
  const n = byAgent.filter((f) => f.status === 'PENDING' || f.status === 'RESOLVED').length;
  return {
    licenseLevel: 'SHADOW',
    agentLabel,
    n,
    minForAssisted: defaultPolicy.evidence.minForAssisted,
    minLiveForAutonomous: defaultPolicy.evidence.minLiveForAutonomous,
    message: `Agent ${agentLabel} is SHADOW with ${n} scored forecasts (${defaultPolicy.evidence.minForAssisted} needed for ASSISTED).`,
  };
}
