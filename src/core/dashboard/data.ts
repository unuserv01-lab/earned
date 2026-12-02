// Dashboard data layer (P3) — pure data functions behind the four
// resolver methods in src/index.ts (and the removed
// `check=dashboard-data` smoke check). No @forge/* imports here: the
// Forge adapters are injected through DashboardDeps, so every function
// is unit-testable against the InMemory stores / fakes.
//
// Contracts (names are the frontend worker's contract — do not rename):
// - getLicensesData → { licenses, events }
// - getBacktestData → { result, source: 'SAMPLE' }
// - getApprovalsData → { decisions, events }
// - getRealityCheckData → { enabled, spearman, n, note }
//
// Live verification happened AFTER deploy (P3 + P4, via the smoke
// check before its P5 removal): the data layer is verified live; the
// rendered UI is still UNVERIFIED-live.
import { defaultPolicy } from '../../config/policy.default';
import { createFixtureDataSource, parseFixtureIssues } from '../../adapters/datasource/fixtureSource';
import type { ForecastEntry } from '../../adapters/storage/ledger';
import type { GateDecisionStore } from '../../adapters/storage/gateDecisionStore';
import type { LicenseStore } from '../../adapters/storage/licenseWriter';
import { runBacktest } from '../backtest/runner';
import { toResolved } from '../../handlers/resolve';
import { computeEvidence, evaluateLicense } from '../licensing/evaluate';
import { ece } from '../scoring/calibration';
import { spearman } from '../scoring/spearman';
import type { GateDecision, License, LicenseEvent } from '../domain/types';

export const DASHBOARD_AGENT_LABEL = 'earned-estimator';
export const DASHBOARD_CATEGORY_ID = defaultPolicy.category.id;
export const DASHBOARD_EVENTS_LIMIT = 100;

export interface LicensesData {
  licenses: License[];
  events: LicenseEvent[];
}

export interface DashboardBacktestResult {
  // Counts are nTotal (all counted forecasts), never nLive: the
  // dashboard must not present a backtest-only count as live evidence.
  // No nLive field exists on this result on purpose.
  nTotal: number;
  hitRate: number | null;
  naiveHitRate: number | null;
  brier: number | null;
  wilsonLow: number;
  bss: number | null;
  ece: number | null;
  replayed: number;
  skipped: number;
}

export interface BacktestTicket {
  issueKey: string;
  points: number;
  confidence: number;
  finalPoints: number;
  hit: boolean;
  brier: number;
  naivePoints?: number;
}

export interface BacktestData {
  result: DashboardBacktestResult;
  source: 'SAMPLE';
  // P4c: one row per REPLAYED ticket, in replay (resolved) order,
  // plus every skipped issue with its reason. These come from the
  // replay itself — never fabricated, never hand-written.
  tickets: BacktestTicket[];
  skippedIssues: Array<{ key: string; reason: string }>;
  // Promotion demo (stage 1, 2 Dec 2026): a SECOND, separate SAMPLE
  // fixture (~25 simulated tickets in three interleaved regimes)
  // replayed through the same estimator. Its license is what
  // evaluateLicense WOULD write if these SAMPLE rows were the
  // agent's record — computed here, never stored, never a live row,
  // never shown on the Licenses tab.
  promotion: PromotionDemo;
}

// One gate check of the SHADOW → ASSISTED promotion, as displayed.
// `value`/`needs` are pre-formatted display strings; the numbers
// themselves live on promotion.result for tests to pin.
export interface PromotionGate {
  label: string;
  value: string;
  needs: string;
  pass: boolean;
}

export interface PromotionDemo {
  result: DashboardBacktestResult;
  tickets: BacktestTicket[];
  skippedIssues: Array<{ key: string; reason: string }>;
  gates: PromotionGate[];
  license: License;
}

export interface ApprovalsData {
  decisions: GateDecision[];
  events: LicenseEvent[];
}

export interface RealityCheckData {
  enabled: boolean;
  spearman: number | null;
  n: number;
  note: string;
}

export interface DashboardDeps {
  licenseStore: LicenseStore;
  gateStore: GateDecisionStore;
  // All forecast entries for the dashboard agent (paged read).
  listForecastEntries: () => Promise<ForecastEntry[]>;
  // Parsed SAMPLE fixture JSON (SAMPLE_FIXTURE_JSON in the Forge
  // runtime; the JSON file on disk in tests). Passed in so this
  // module never reads the filesystem.
  sampleFixture: unknown;
  // Parsed promotion-demo fixture JSON (PROMOTION_FIXTURE_JSON in
  // the Forge runtime; the JSON file on disk in tests). A separate,
  // clearly labelled SAMPLE data set — never mixed with the 8-row
  // fixture above and never with live data.
  promotionFixture: unknown;
}

// Re-exported from ./decisions (a dependency-free module) so
// existing importers keep working — and so the browser bundle can
// import the helpers without pulling in this file's node-only
// dependencies (evaluate.ts → node:crypto).
export { isPendingDecision, latestDecisions } from './decisions';

// KVS index-readiness errors (live shape, 2 Dec 2026): an index that
// is still CREATING rejects queries with e.g.
// "Cannot query index [by-category] yet because it is still being
// created. Try again later". ONLY this shape degrades gracefully —
// every other error still throws, so a fallback never masks a genuine
// failure.
export function isIndexNotReadyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message;
  if (/cannot query index/i.test(message)) return true;
  return (
    /index\s*\[[^\]]+\]\s+is still being created/i.test(message) ||
    /index\s*\[[^\]]+\]\s+not found/i.test(message)
  );
}

// Events for the dashboard, degrading while `license-event/by-category`
// is still CREATING: fall back to the `by-agent` index, which is ACTIVE
// (since P2) — the primary agent's events (incl. the TD-4 event) are
// still reachable. Other agents' events stay unavailable until the
// by-category index is ACTIVE.
async function listEventsForDashboard(deps: DashboardDeps): Promise<LicenseEvent[]> {
  try {
    return await deps.licenseStore.listEventsByCategory(
      DASHBOARD_CATEGORY_ID,
      DASHBOARD_EVENTS_LIMIT,
    );
  } catch (error) {
    if (!isIndexNotReadyError(error)) throw error;
    return deps.licenseStore.listEventsByAgent(DASHBOARD_AGENT_LABEL, DASHBOARD_EVENTS_LIMIT);
  }
}

export async function getLicensesData(deps: DashboardDeps): Promise<LicensesData> {
  let licenses: License[];
  try {
    licenses = await deps.licenseStore.listLicenses(DASHBOARD_CATEGORY_ID);
  } catch (error) {
    if (!isIndexNotReadyError(error)) throw error;
    // `license/by-category` still CREATING: no other-agent rows are
    // reachable through the index yet. Fall through with an empty
    // list — the direct-key fallback below still recovers the primary
    // agent's row.
    licenses = [];
  }
  // earned-estimator first, then any other agent rows by agentId.
  licenses.sort((a, b) =>
    a.agentId === DASHBOARD_AGENT_LABEL && b.agentId !== DASHBOARD_AGENT_LABEL
      ? -1
      : a.agentId !== DASHBOARD_AGENT_LABEL && b.agentId === DASHBOARD_AGENT_LABEL
        ? 1
        : a.agentId < b.agentId
          ? -1
          : a.agentId > b.agentId
            ? 1
            : 0,
  );
  // Fallback for a not-yet-backfilled index: the primary agent's row
  // is also readable by direct key. If the index missed it, fetch it
  // directly rather than showing an empty Licenses tab. (The index
  // query is still the source of truth for every other agent.)
  if (!licenses.some((l) => l.agentId === DASHBOARD_AGENT_LABEL)) {
    const primary = await deps.licenseStore.getLicense(
      DASHBOARD_AGENT_LABEL,
      DASHBOARD_CATEGORY_ID,
    );
    if (primary !== undefined) licenses.unshift(primary);
  }
  const events = await listEventsForDashboard(deps);
  return { licenses, events };
}

// Backtest metrics over the rows a replay produced. brier / bss /
// hitRate / naiveHitRate come from computeEvidence (same-set baseline
// rule); ece is computed directly, NOT through computeEvidence, whose
// n >= 30 display gate would null it for the 8-row SAMPLE fixture.
export function computeBacktestMetrics(
  rows: ForecastEntry['row'][],
  replayed: number,
  skipped: number,
): DashboardBacktestResult {
  const resolved = rows.map(toResolved);
  const ev = computeEvidence(resolved, defaultPolicy);
  const eceValue = ece(resolved.map((f) => ({ confidence: f.confidence, hit: f.hit })));
  return {
    nTotal: ev.nTotal,
    hitRate: ev.hitRate,
    naiveHitRate: ev.naiveHitRate,
    brier: ev.brier,
    wilsonLow: ev.wilsonLow,
    bss: ev.bss,
    ece: eceValue,
    replayed,
    skipped,
  };
}

export async function getBacktestData(deps: DashboardDeps): Promise<BacktestData> {
  // The replay writes into an in-memory collector, never into KVS:
  // reading the dashboard must not create forecast rows.
  const collected: ForecastEntry['row'][] = [];
  const { replayed, skipped, skippedIssues } = await runBacktest({
    source: createFixtureDataSource(parseFixtureIssues(deps.sampleFixture)),
    save: async (_key, row) => {
      collected.push(row);
    },
    agentLabel: DASHBOARD_AGENT_LABEL,
  });
  // P4c: per-ticket rows are the replay's own rows, mapped through
  // the same toResolved the metrics use — so the table and the
  // aggregates can never disagree.
  const tickets: BacktestTicket[] = collected.map((row) => {
    const f = toResolved(row);
    return {
      issueKey: f.issueKey,
      points: f.points,
      confidence: f.confidence,
      finalPoints: f.finalPoints,
      hit: f.hit,
      brier: f.brier,
      ...(f.naivePoints !== undefined ? { naivePoints: f.naivePoints } : {}),
    };
  });
  // Promotion demo: the same estimator, replayed over the separate
  // promotion fixture (in-memory collector, never KVS). The license
  // is evaluateLicense's real verdict on those SAMPLE rows from a
  // SHADOW starting point — computed, never stored.
  const promoCollected: ForecastEntry['row'][] = [];
  const promo = await runBacktest({
    source: createFixtureDataSource(parseFixtureIssues(deps.promotionFixture)),
    save: async (_key, row) => {
      promoCollected.push(row);
    },
    agentLabel: DASHBOARD_AGENT_LABEL,
  });
  const promoResult = computeBacktestMetrics(promoCollected, promo.replayed, promo.skipped);
  const promoTickets: BacktestTicket[] = promoCollected.map((row) => {
    const f = toResolved(row);
    return {
      issueKey: f.issueKey,
      points: f.points,
      confidence: f.confidence,
      finalPoints: f.finalPoints,
      hit: f.hit,
      brier: f.brier,
      ...(f.naivePoints !== undefined ? { naivePoints: f.naivePoints } : {}),
    };
  });
  const promoLicense = evaluateLicense({
    // Hypothetical starting point, never stored: epoch updatedAt
    // marks it as not-a-real-row. The verdict (level + reason) is
    // what the demo shows; the timestamp is not displayed.
    current: {
      agentId: DASHBOARD_AGENT_LABEL,
      categoryId: DASHBOARD_CATEGORY_ID,
      level: 'SHADOW',
      n: 0,
      nLive: 0,
      updatedAt: new Date(0).toISOString(),
    },
    resolved: promoCollected.map(toResolved),
    policy: defaultPolicy,
    now: new Date(),
  });
  const fmt3 = (v: number | null): string =>
    typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3) : '—';
  const promotion: PromotionDemo = {
    result: promoResult,
    tickets: promoTickets,
    skippedIssues: promo.skippedIssues,
    gates: [
      {
        label: 'Resolved SAMPLE forecasts (n)',
        value: String(promoResult.nTotal),
        needs: `≥ ${defaultPolicy.evidence.minForAssisted}`,
        pass: promoResult.nTotal >= defaultPolicy.evidence.minForAssisted,
      },
      {
        label: 'Wilson low vs naive hit rate',
        value: `${fmt3(promoResult.wilsonLow)} vs ${fmt3(promoResult.naiveHitRate)}`,
        needs: 'Wilson low ≥ naive',
        pass:
          promoResult.naiveHitRate !== null && promoResult.wilsonLow >= promoResult.naiveHitRate,
      },
      {
        label: 'Brier skill score (BSS)',
        value: fmt3(promoResult.bss),
        needs: `≥ ${defaultPolicy.evidence.bssMinForAssisted}`,
        pass: promoResult.bss !== null && promoResult.bss >= defaultPolicy.evidence.bssMinForAssisted,
      },
    ],
    license: promoLicense,
  };
  return {
    result: computeBacktestMetrics(collected, replayed, skipped),
    source: 'SAMPLE',
    tickets,
    skippedIssues,
    promotion,
  };
}

export async function getApprovalsData(deps: DashboardDeps): Promise<ApprovalsData> {
  let decisions: GateDecision[];
  try {
    decisions = await deps.gateStore.listDecisions(DASHBOARD_EVENTS_LIMIT);
  } catch (error) {
    if (!isIndexNotReadyError(error)) throw error;
    // `gate-decision/by-decision` still CREATING. Live decisions are
    // empty until a forecast is proposed — returning [] is honest,
    // not a fabrication.
    decisions = [];
  }
  const events = await listEventsForDashboard(deps);
  return { decisions, events };
}

// Spearman rank correlation between agent points and final values
// over RESOLVED live forecasts from the ledger (never the fixture).
// A row counts only when it is RESOLVED, live-origin (mode live or
// shadow — a missing mode defaults to 'backtest' in toResolved, the
// same conservative rule as the licensing evidence, so P0 rows with
// no mode are excluded), HIDDEN, and carries an outcome.
export function computeRealityCheck(entries: ForecastEntry[]): RealityCheckData {
  const enabled = defaultPolicy.reality.enabled;
  const pairs = entries
    .filter((e) => e.row.status === 'RESOLVED' && e.row.outcome !== undefined)
    .map((e) => toResolved(e.row))
    .filter((f) => (f.mode === 'live' || f.mode === 'shadow') && f.visibility === 'HIDDEN')
    .map((f) => ({ points: f.points, finalPoints: f.finalPoints }));
  const n = pairs.length;
  const rho = spearman(
    pairs.map((p) => p.points),
    pairs.map((p) => p.finalPoints),
  );
  let note: string;
  if (n === 0) {
    note = 'No resolved live forecasts yet, so the correlation cannot be computed.';
  } else if (n < 2) {
    note = 'Only 1 resolved live forecast exists, and at least 2 are needed for a rank correlation.';
  } else if (rho === null) {
    note = `Resolved live forecasts exist (n=${n}), but points or final values show no variation, so the correlation is undefined.`;
  } else {
    note = `Spearman rank correlation between agent points and final values over ${n} resolved live forecasts.`;
  }
  return { enabled, spearman: rho, n, note };
}

export async function getRealityCheckData(deps: DashboardDeps): Promise<RealityCheckData> {
  const entries = await deps.listForecastEntries();
  return computeRealityCheck(entries);
}
