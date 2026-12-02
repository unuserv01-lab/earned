// Done-resolution + sweep core (P2, plan §2c/§2e).
// Pure logic with injected dependencies: the Forge handlers in
// trigger.ts supply the live Jira/KVS adapters; tests inject fakes, so
// this module never imports @forge/api or @forge/kvs.
//
// Flow (plan §2c steps 2–12): Done-category check → PENDING forecasts
// → final value (empty → VOID/NO_FINAL_VALUE) → VISIBLE rows record the
// outcome only, HIDDEN rows get the naive baseline (0 closed issues
// before cutoff → defer PENDING with NO_BASELINE, never void, never
// resolve without a baseline, D-P2-6) → evaluateLicense → persist
// LicenseEvent first, then License (two-step writer, D-P2-5: an event on
// every evaluation, including from === to).
import { defaultPolicy } from '../config/policy.default';
import { isHit } from '../core/domain/fibonacci';
import { brier } from '../core/scoring/brier';
import { naivePredict } from '../core/estimators/naiveMedian';
import { evaluateLicense, type ResolvedForecast } from '../core/licensing/evaluate';
import { writeLicenseChange, type LicenseStore } from '../adapters/storage/licenseWriter';
import type { License, LicenseEvent, Level } from '../core/domain/types';
import type { ForecastEntry, ForecastRow } from '../adapters/storage/ledger';

export const AGENT_LABEL = 'earned-estimator';
const CATEGORY_ID = defaultPolicy.category.id;

export interface JiraRead {
  getIssue(issueKey: string): Promise<{ key: string; fields: Record<string, unknown> }>;
  findEstimateFieldId(fields: Record<string, unknown>): Promise<{
    id: string;
    name: string;
    value: unknown;
  } | null>;
  searchClosedIssueFinals(args: {
    projectKey: string;
    issueType: string;
    estimateFieldId: string;
    beforeMs: number;
    maxResults: number;
  }): Promise<number[]>;
}

export interface ForecastStore {
  listByIssue(issueKey: string): Promise<ForecastEntry[]>;
  update(key: string, patch: Partial<ForecastRow>): Promise<void>;
  listAllByAgent(agentLabel: string): Promise<ForecastEntry[]>;
}

export interface ResolutionDeps {
  jira: JiraRead;
  store: ForecastStore;
  licenseStore: LicenseStore;
  agentLabel: string;
  now: Date;
}

export interface ResolveOutcome {
  resolved: number;
  voided: number;
  deferred: number;
  licenseLevel?: Level;
  licenseReason?: string;
  error?: string;
}

function statusCategoryOf(issue: { fields: Record<string, unknown> }): string | undefined {
  const status = issue.fields.status as { statusCategory?: { key?: string } } | undefined;
  // The Jira API returns the category KEY in lowercase ('done'), while
  // the display NAME is 'Done' — comparing to 'Done' could never match
  // live data (second live bug, 1 Dec: TD-2's Done transition resolved
  // nothing, silently). Normalize here so the check below is immune.
  return status?.statusCategory?.key?.toLowerCase();
}

function projectKeyOf(issue: { fields: Record<string, unknown> }): string | undefined {
  return (issue.fields.project as { key?: string } | undefined)?.key;
}

function issueTypeOf(issue: { fields: Record<string, unknown> }): string | undefined {
  return (issue.fields.issuetype as { name?: string } | undefined)?.name;
}

export function toResolved(row: ForecastRow): ResolvedForecast {
  const outcome = row.outcome ?? { finalPoints: row.points, hit: false, brier: 0 };
  return {
    issueKey: row.issueKey,
    points: row.points,
    confidence: row.confidence,
    finalPoints: outcome.finalPoints,
    hit: outcome.hit,
    brier: outcome.brier,
    // Unknown origin/visibility is conservative (Lebrel trigger-flow
    // review, BLOCKER 2) — with one correction. A row with no mode
    // counts toward nTotal like backtest but NEVER toward nLive. A row
    // with no visibility counts as HIDDEN, not VISIBLE: the P0
    // actionPropose stamped neither field (only from P2 Wave 1,
    // commit 553a96a), and every P0 forecast was a live Rovo SHADOW
    // forecast — and the resolve loop below already defaults missing
    // visibility to 'HIDDEN'. The previous 'VISIBLE' default here
    // (on the assumption that missing fields were "unreachable
    // through current writers") resolved TD-2 as hidden but excluded
    // it from evidence live 1 Dec: nTotal hit 0, naiveHitRate came
    // out NaN, and KVS rejected the License write. Defaulting a
    // missing mode to 'live' would silently inflate live evidence,
    // so mode stays 'backtest' when missing.
    mode: row.mode ?? 'backtest',
    visibility: row.visibility ?? 'HIDDEN',
    naivePoints: row.naivePoints,
    resolvedAt: new Date(row.resolvedAt ?? row.created).toISOString(),
    createdAt: new Date(row.created).toISOString(),
  };
}

function freshLicense(agentId: string, now: Date): License {
  return {
    agentId,
    categoryId: CATEGORY_ID,
    level: 'SHADOW',
    n: 0,
    nLive: 0,
    updatedAt: now.toISOString(),
  };
}

export async function resolveDoneIssue(
  issueKey: string,
  deps: ResolutionDeps,
): Promise<ResolveOutcome> {
  const { jira, store, licenseStore, agentLabel, now } = deps;
  const outcome: ResolveOutcome = { resolved: 0, voided: 0, deferred: 0 };
  let issue;
  try {
    issue = await jira.getIssue(issueKey);
  } catch (e) {
    console.log(`resolveDoneIssue ${issueKey}: cannot read issue: ${(e as Error).message}`);
    return outcome;
  }
  // Step 3: Done-category check. The changelog's toString is a status
  // NAME, not a category — only the category decides.
  if (statusCategoryOf(issue) !== 'done') return outcome;
  // Step 4: PENDING forecasts for this ticket (first-transition rule:
  // a RESOLVED forecast is never re-scored).
  const entries = await store.listByIssue(issueKey);
  const pending = entries.filter(
    (e) => e.row.agentLabel === agentLabel && e.row.status === 'PENDING',
  );
  if (pending.length === 0) return outcome;
  // Step 5: final value from the estimate field. `null` means the
  // field is NOT CONFIGURED in this project — defer, never void:
  // voiding would destroy forecasts over a config problem (Lebrel
  // trigger-flow review, MAJOR). A configured-but-empty field returns
  // value `undefined` and voids below as NO_FINAL_VALUE.
  const estimateField = await jira.findEstimateFieldId(issue.fields);
  if (estimateField === null) {
    // The rows stay PENDING in place; the sweep retries them once the
    // field is configured.
    outcome.deferred += pending.length;
    console.log(
      `resolveDoneIssue ${issueKey}: NO_ESTIMATE_FIELD — estimate field not configured, deferring ${pending.length} forecast(s)`,
    );
    return outcome;
  }
  const finalValue = estimateField.value;
  if (typeof finalValue !== 'number' || !Number.isFinite(finalValue) || finalValue <= 0) {
    for (const { key } of pending) {
      await store.update(key, { status: 'VOID', voidReason: 'NO_FINAL_VALUE' });
      outcome.voided++;
    }
    console.log(
      `resolveDoneIssue ${issueKey}: no final value — voided ${outcome.voided} forecast(s) (NO_FINAL_VALUE)`,
    );
    return outcome;
  }
  // Step 7: naive baseline per HIDDEN forecast (its own cutoff).
  const projectKey = projectKeyOf(issue);
  const issueType = issueTypeOf(issue);
  const naiveByKey = new Map<string, number>();
  for (const { key, row } of pending) {
    if ((row.visibility ?? 'HIDDEN') !== 'HIDDEN') continue;
    if (projectKey === undefined || issueType === undefined) {
      console.log(`resolveDoneIssue ${issueKey}: NO_BASELINE — project/issue-type unknown`);
      continue;
    }
    const finals = await jira.searchClosedIssueFinals({
      projectKey,
      issueType,
      estimateFieldId: estimateField.id,
      beforeMs: row.created,
      maxResults: defaultPolicy.naive.lookbackClosedIssues,
    });
    if (finals.length === 0) {
      console.log(
        `resolveDoneIssue ${issueKey}: NO_BASELINE — 0 closed issues before cutoff for forecast ${key}`,
      );
      continue;
    }
    naiveByKey.set(key, naivePredict(finals, defaultPolicy.category.scale));
  }
  // Step 6: resolve each PENDING forecast.
  const scale = defaultPolicy.category.scale;
  const tolerance = defaultPolicy.category.tolerance;
  let hiddenResolved = 0;
  for (const { key, row } of pending) {
    const visibility = row.visibility ?? 'HIDDEN';
    const hit = isHit(row.points, finalValue, scale, tolerance);
    const brierValue = brier(row.confidence, hit ? 1 : 0);
    if (visibility === 'VISIBLE') {
      await store.update(key, {
        status: 'RESOLVED',
        outcome: { finalPoints: finalValue, hit, brier: brierValue },
        resolvedAt: now.getTime(),
      });
      outcome.resolved++;
      continue;
    }
    const naivePoints = naiveByKey.get(key);
    if (naivePoints === undefined) {
      outcome.deferred++;
      continue;
    }
    await store.update(key, {
      status: 'RESOLVED',
      outcome: { finalPoints: finalValue, hit, brier: brierValue },
      naivePoints,
      resolvedAt: now.getTime(),
    });
    outcome.resolved++;
    hiddenResolved++;
  }
  if (hiddenResolved === 0) return outcome;
  // Steps 8–10: load the evidence set and evaluate.
  const resolvedRows = (await store.listAllByAgent(agentLabel))
    .filter((e) => e.row.status === 'RESOLVED')
    .map((e) => toResolved(e.row));
  const current =
    (await licenseStore.getLicense(agentLabel, CATEGORY_ID)) ?? freshLicense(agentLabel, now);
  let next: License;
  try {
    next = evaluateLicense({ current, resolved: resolvedRows, policy: defaultPolicy, now });
  } catch (e) {
    // Fail-closed (plan §2c step 10): the forecast stays resolved but
    // unlicensed; no License row is written. The next resolution over
    // the full evidence set retries the licensing.
    const message = (e as Error).message;
    console.log(
      `resolveDoneIssue ${issueKey}: evaluateLicense failed (fail-closed, no License row written): ${message}`,
    );
    return { ...outcome, error: message };
  }
  // Step 11: persist — event first, then License (D-P2-5).
  const evidence: Record<string, number> = { n: next.n, nLive: next.nLive };
  if (next.hitRate !== undefined) evidence.hitRate = next.hitRate;
  if (next.wilsonLow !== undefined) evidence.wilsonLow = next.wilsonLow;
  if (next.brier !== undefined) evidence.brier = next.brier;
  if (next.bss !== undefined) evidence.bss = next.bss;
  if (next.naiveHit !== undefined) evidence.naiveHit = next.naiveHit;
  const event: LicenseEvent = {
    id: `le_${agentLabel}_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
    agentId: agentLabel,
    categoryId: CATEGORY_ID,
    from: current.level,
    to: next.level,
    reason: next.reason ?? 'NO_CHANGE',
    evidence,
    createdAt: now.toISOString(),
  };
  await writeLicenseChange(licenseStore, event, next);
  // Step 12: one log line per resolution.
  console.log(
    `resolveDoneIssue ${issueKey}: resolved ${outcome.resolved} forecast(s), license ${current.level} -> ${next.level} (${next.reason ?? 'NO_CHANGE'})`,
  );
  return { ...outcome, licenseLevel: next.level, licenseReason: next.reason };
}

export interface SweepDeps extends ResolutionDeps {
  listMarkers(kind: string, limit: number): Promise<unknown[]>;
}

export interface SweepOutcome {
  voided: number;
  retried: number;
  resolved: number;
}

// Sweep (plan §2e): (1) void PENDING forecasts older than ttlDays;
// (2) retry deferred resolutions on issues that are currently Done.
// The existing `sweep tick: <n> recent trigger markers in KVS` log line
// is preserved, with the voided/retried/resolved counts appended.
export async function runSweep(deps: SweepDeps): Promise<SweepOutcome> {
  const markers = await deps.listMarkers('trigger', 5);
  const nowMs = deps.now.getTime();
  const ttlMs = defaultPolicy.category.ttlDays * 24 * 60 * 60 * 1000;
  const all = await deps.store.listAllByAgent(deps.agentLabel);
  let voided = 0;
  for (const { key, row } of all) {
    if (row.status !== 'PENDING') continue;
    if (row.created < nowMs - ttlMs) {
      await deps.store.update(key, { status: 'VOID', voidReason: 'TTL_EXPIRED' });
      voided++;
    }
  }
  // Retry: one resolve attempt per distinct PENDING issue. `retried`
  // counts only issues where the attempt did something (resolved,
  // voided, or deferred) — a non-Done issue is a silent no-op.
  const pendingIssues = [
    ...new Set(
      all
        .filter((e) => e.row.status === 'PENDING' && e.row.created >= nowMs - ttlMs)
        .map((e) => e.row.issueKey),
    ),
  ];
  let retried = 0;
  let resolved = 0;
  for (const issueKey of pendingIssues) {
    const r = await resolveDoneIssue(issueKey, deps);
    if (r.resolved + r.voided + r.deferred > 0) retried++;
    resolved += r.resolved;
  }
  console.log(
    `sweep tick: ${markers.length} recent trigger markers in KVS (voided ${voided}, retried ${retried}, resolved ${resolved})`,
  );
  return { voided, retried, resolved };
}
