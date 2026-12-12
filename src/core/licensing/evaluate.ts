// Licensing engine — blueprint §3.4–§3.6, §7. Frozen signatures
// (freeze doc §2.5): evaluateLicense(input: EvaluateInput): License and
// gate(forecast, license, proven): GateDecision.
//
// Design decisions:
// - D-P1-2: keep the frozen signature; blueprint {level, status, evidence,
//   reason} is implemented inside the frozen License shape (level +
//   evidence numbers). The verdict is derivable from (old level, new
//   level, n).
// - D-P1-3 (resolved by R-P1-1, freeze v2): the 14-day no-demotion rule is
//   now enforced INSIDE evaluateLicense — License carries lastDemotionAt
//   and evaluateLicense calls passesNoDemotionWindow() on it at the
//   AUTONOMOUS branch. Previously the rule could not be verified from the
//   frozen inputs (no demotion history) and the caller had to check.
// - D-P1-4: live = mode 'live' OR 'shadow' (live-origin); counting (K3)
//   is by visibility HIDDEN only.
// - D-P1-7: promotion requires a naive baseline; without naivePoints the
//   Wilson-vs-naive check fails (no promotion).
// - D-P1-8: evaluateLicense trusts the stored resolution record
//   (hit/brier written by P2 at Done time); it does not recompute them.
// - D-P1-9: demotion compares the last-10 live window against the
//   window's OWN base rate (ref10 = r10·(1−r10)), and skips demotion when
//   the window rate is degenerate (r10 ≤ 0.05 or ≥ 0.95, where §3.4 says
//   BSS is n/a). The §7 pseudocode's set-level ev.brierRef would demote a
//   perfect agent (ref 0 when r = 1); the window rate + n/a guard is the
//   faithful application of §3.4.
// - D-P1-5: gate check order is blueprint §3.8, first match wins.
import { createHash } from 'node:crypto';
import type {
  GateDecision,
  GateDecisionValue,
  License,
  Level,
  Mode,
  Reason,
  Visibility,
} from '../domain/types';
import { defaultPolicy, type Policy } from '../../config/policy.default';
import { isHit } from '../domain/fibonacci';
import { bss } from '../scoring/brier';
import { ece } from '../scoring/calibration';
import { wilsonLower } from '../scoring/wilson';

export interface EvaluateInput {
  current: License;
  resolved: unknown;
  policy: unknown;
  now: Date;
}

// A forecast resolved at Done time (written by P2). `hit`/`brier` are the
// stored resolution record (D-P1-8). `naivePoints` is the naive predictor's
// value for this issue at the forecast cutoff (D-P1-7); when absent the
// forecast does not contribute to the naive baseline.
export interface ResolvedForecast {
  issueKey: string;
  points: number;
  confidence: number;
  finalPoints: number;
  hit: boolean;
  brier: number;
  mode: Mode;
  visibility: Visibility;
  naivePoints?: number;
  resolvedAt: string;
  createdAt: string;
}

export interface Evidence {
  nTotal: number;
  nLive: number;
  hitRate: number | null;
  wilsonLow: number;
  naiveHitRate: number | null;
  brier: number | null;
  brierRef: number | null;
  bss: number | null;
  ece: number | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function narrowResolved(item: unknown, i: number): ResolvedForecast {
  const at = `resolved[${i}]`;
  if (!isRecord(item)) throw new Error(`evaluateLicense: ${at} must be an object`);
  const fail = (msg: string): never => {
    throw new Error(`evaluateLicense: ${at} ${msg}`);
  };
  if (typeof item.issueKey !== 'string' || item.issueKey.length === 0) fail('issueKey is required');
  if (typeof item.points !== 'number' || !Number.isFinite(item.points) || item.points <= 0) {
    fail('points must be a positive finite number');
  }
  if (typeof item.confidence !== 'number' || item.confidence < 0 || item.confidence > 1) {
    fail('confidence must be in [0, 1]');
  }
  if (typeof item.finalPoints !== 'number' || !Number.isFinite(item.finalPoints) || item.finalPoints <= 0) {
    fail('finalPoints must be a positive finite number');
  }
  if (typeof item.hit !== 'boolean') fail('hit must be a boolean');
  if (typeof item.brier !== 'number' || !Number.isFinite(item.brier) || item.brier < 0) {
    fail('brier must be a non-negative finite number');
  }
  if (item.mode !== 'shadow' && item.mode !== 'backtest' && item.mode !== 'live') {
    fail("mode must be 'shadow', 'backtest' or 'live'");
  }
  if (item.visibility !== 'HIDDEN' && item.visibility !== 'VISIBLE') {
    fail("visibility must be 'HIDDEN' or 'VISIBLE'");
  }
  if (item.naivePoints !== undefined) {
    if (typeof item.naivePoints !== 'number' || !Number.isFinite(item.naivePoints) || item.naivePoints <= 0) {
      fail('naivePoints must be a positive finite number');
    }
  }
  if (typeof item.resolvedAt !== 'string' || Number.isNaN(Date.parse(item.resolvedAt))) {
    fail('resolvedAt must be an ISO date string');
  }
  if (typeof item.createdAt !== 'string' || Number.isNaN(Date.parse(item.createdAt))) {
    fail('createdAt must be an ISO date string');
  }
  return item as unknown as ResolvedForecast;
}

function narrowPolicy(policy: unknown): Policy {
  if (policy === undefined || policy === null) return defaultPolicy;
  if (!isRecord(policy)) throw new Error('evaluateLicense: policy must be an object');
  const num = (obj: Record<string, unknown>, key: string): number => {
    const v = obj[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`evaluateLicense: policy.${key} must be a finite number`);
    }
    return v;
  };
  if (!isRecord(policy.category)) throw new Error('evaluateLicense: policy.category is required');
  const scale = policy.category.scale;
  if (!Array.isArray(scale) || scale.length === 0 || !scale.every((v) => typeof v === 'number' && v > 0)) {
    throw new Error('evaluateLicense: policy.category.scale must be a non-empty array of positive numbers');
  }
  num(policy.category, 'tolerance');
  if (!isRecord(policy.evidence)) throw new Error('evaluateLicense: policy.evidence is required');
  for (const k of [
    'minForAssisted',
    'minLiveForAutonomous',
    'wilsonZ',
    'eceMinN',
    'bssMinForAssisted',
    'bssMinForAutonomous',
    'naiveMarginAutonomous',
    'demotionWindow',
  ]) {
    num(policy.evidence, k);
  }
  // Count/threshold fields must be usable as counts: a demotionWindow of 0
  // would silently disable demotion, a minForAssisted of 0 would promote
  // on no evidence (review finding), and a noDemotionDaysForAutonomous
  // of 0 would silently disable the 14-day rule (T-23). wilsonZ must be
  // a positive z-score.
  const ev = policy.evidence as Record<string, unknown>;
  const posInt = (key: string): void => {
    const v = ev[key];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
      throw new Error(`evaluateLicense: policy.evidence.${key} must be an integer >= 1`);
    }
  };
  posInt('minForAssisted');
  posInt('minLiveForAutonomous');
  posInt('demotionWindow');
  posInt('eceMinN');
  posInt('noDemotionDaysForAutonomous');
  if (typeof ev.wilsonZ !== 'number' || ev.wilsonZ <= 0) {
    throw new Error('evaluateLicense: policy.evidence.wilsonZ must be positive');
  }
  const tol = (policy.category as Record<string, unknown>).tolerance;
  if (typeof tol !== 'number' || !Number.isInteger(tol) || tol < 0) {
    throw new Error('evaluateLicense: policy.category.tolerance must be a non-negative integer');
  }
  return policy as unknown as Policy;
}

function narrowLicense(license: unknown): License {
  if (!isRecord(license)) throw new Error('evaluateLicense: current must be a License object');
  if (typeof license.agentId !== 'string' || license.agentId.length === 0) {
    throw new Error('evaluateLicense: current.agentId is required');
  }
  if (typeof license.categoryId !== 'string' || license.categoryId.length === 0) {
    throw new Error('evaluateLicense: current.categoryId is required');
  }
  if (license.level !== 'SHADOW' && license.level !== 'ASSISTED' && license.level !== 'AUTONOMOUS') {
    throw new Error("evaluateLicense: current.level must be 'SHADOW', 'ASSISTED' or 'AUTONOMOUS'");
  }
  // lastDemotionAt (R-P1-1): absent means never demoted (§3.3); a present
  // value must be a string parsing to a valid date. null / non-string /
  // non-date is corrupt input and throws (fail-closed, §3.5, D-OPEN-3).
  if (license.lastDemotionAt !== undefined) {
    if (typeof license.lastDemotionAt !== 'string' || Number.isNaN(Date.parse(license.lastDemotionAt))) {
      throw new Error('evaluateLicense: current.lastDemotionAt must be an ISO date string');
    }
  }
  if (license.reason !== undefined && typeof license.reason !== 'string') {
    throw new Error('evaluateLicense: current.reason must be a string');
  }
  return license as unknown as License;
}

// Full evidence for a set of resolved forecasts (blueprint §3.4–§3.6).
// Only HIDDEN forecasts count (K3); live = live-origin (D-P1-4).
export function computeEvidence(resolved: ResolvedForecast[], policy: Policy): Evidence {
  const counted = resolved.filter((f) => f.visibility === 'HIDDEN');
  const live = counted.filter((f) => f.mode === 'live' || f.mode === 'shadow');
  const nTotal = counted.length;
  const nLive = live.length;
  const hits = counted.filter((f) => f.hit).length;
  const hitRate = nTotal > 0 ? hits / nTotal : null;
  const wilsonLow = hitRate === null ? 0 : wilsonLower(hitRate, nTotal, policy.evidence.wilsonZ);
  const meanBrier =
    nTotal > 0 ? counted.reduce((sum, f) => sum + f.brier, 0) / nTotal : null;
  const brierRef = hitRate === null ? null : hitRate * (1 - hitRate);
  // BSS is n/a outside 0.05 < r < 0.95 (§3.4). A null BSS never passes a
  // promotion gate: the comparisons below treat null as -Infinity.
  const bssValue =
    meanBrier !== null && hitRate !== null && hitRate > 0.05 && hitRate < 0.95
      ? bss(meanBrier, brierRef as number)
      : null;
  // The naive baseline is computed on the SAME set as the agent evaluation
  // (blueprint §3.5). Every counted forecast must therefore carry
  // naivePoints; a missing one is a fail-closed error, not a silent
  // denominator change (review finding: a 3-row naive rate must never be
  // compared against a 40-row Wilson bound). P2 must supply naivePoints
  // for every resolved forecast (median of the 50 closed issues before
  // the forecast cutoff).
  const missingNaive = counted.filter((f) => typeof f.naivePoints !== 'number');
  if (missingNaive.length > 0) {
    throw new Error(
      `computeEvidence: ${missingNaive.length} of ${counted.length} counted forecasts lack naivePoints (same-set baseline required, blueprint §3.5)`,
    );
  }
  // Guard the empty-set case: an evidence set with no counted forecasts
  // must yield null (omitted from the License), never NaN. The other
  // rates are all guarded (hitRate / meanBrier / brierRef / ece); this
  // one was not — and NaN survives `?? undefined` in nextLicense, then
  // serialises to null in Forge KVS, which rejects the whole License
  // write ("Value for attribute naiveHit cannot be null", live 1 Dec:
  // TD-2's P0 row was resolved-but-uncounted, nTotal hit 0, the write
  // failed and no License row was stored).
  const naiveHitRate =
    nTotal > 0
      ? counted.filter((f) =>
          isHit(f.naivePoints as number, f.finalPoints, policy.category.scale, policy.category.tolerance),
        ).length / nTotal
      : null;
  const eceValue =
    nTotal >= policy.evidence.eceMinN
      ? ece(counted.map((f) => ({ confidence: f.confidence, hit: f.hit })))
      : null;
  return { nTotal, nLive, hitRate, wilsonLow, naiveHitRate, brier: meanBrier, brierRef, bss: bssValue, ece: eceValue };
}

// The §3.6 no-demotion rule (D-P1-3, resolved by R-P1-1): evaluateLicense
// calls this internally with current.lastDemotionAt at the AUTONOMOUS
// branch. The helper stays exported so callers and tests can check the
// window directly. Returns true when a promotion is allowed on this rule.
export function passesNoDemotionWindow(
  lastDemotionAt: string | undefined,
  now: Date,
  days: number,
): boolean {
  if (lastDemotionAt === undefined) return true;
  const last = Date.parse(lastDemotionAt);
  if (Number.isNaN(last)) throw new Error('passesNoDemotionWindow: lastDemotionAt is not a date');
  return now.getTime() - last >= days * 24 * 60 * 60 * 1000;
}

// Computed license status (R-P1-1, D-OPEN-1 option (ii)): each level is
// checked against its own entry minimum — SHADOW/ASSISTED against
// minForAssisted on n, AUTONOMOUS against minLiveForAutonomous on nLive
// (nLive in the pinned D-P1-4 sense: the License row already carries it).
// `status` is NEVER stored; callers compute it with this helper. caller
// wajib menampilkan `updatedAt` bersama hasil — the counts on a stored row
// are a snapshot from the last evaluation, so the verdict is only
// meaningful together with the row's `updatedAt` (proposal A7).
export function licenseStatus(
  license: License,
  policy: Policy,
): 'OK' | 'NOT_ENOUGH_EVIDENCE' {
  return license.level === 'SHADOW' && license.n < policy.evidence.minForAssisted
    ? 'NOT_ENOUGH_EVIDENCE'
    : license.level === 'ASSISTED' && license.n < policy.evidence.minForAssisted
      ? 'NOT_ENOUGH_EVIDENCE'
      : license.level === 'AUTONOMOUS' && license.nLive < policy.evidence.minLiveForAutonomous
        ? 'NOT_ENOUGH_EVIDENCE'
        : 'OK';
}

const LEVEL_ORDER: Record<Level, number> = { SHADOW: 0, ASSISTED: 1, AUTONOMOUS: 2 };

function lower(level: Level): Level {
  return level === 'AUTONOMOUS' ? 'ASSISTED' : 'SHADOW';
}

// BSS is undefined at extreme hit rates (reference Brier near zero). A
// near-perfect record then rests on the Wilson-vs-naive check alone; a
// near-zero record never passes.
function passesBss(ev: Evidence, min: number): boolean {
  if (ev.bss !== null) return ev.bss >= min;
  return ev.hitRate !== null && ev.hitRate >= 0.95;
}

function passesAssisted(ev: Evidence, policy: Policy): boolean {
  return (
    ev.nTotal >= policy.evidence.minForAssisted &&
    ev.naiveHitRate !== null &&
    ev.wilsonLow >= ev.naiveHitRate &&
    passesBss(ev, policy.evidence.bssMinForAssisted)
  );
}

function passesAutonomous(ev: Evidence, policy: Policy): boolean {
  return (
    ev.nLive >= policy.evidence.minLiveForAutonomous &&
    ev.naiveHitRate !== null &&
    ev.wilsonLow >= ev.naiveHitRate + policy.evidence.naiveMarginAutonomous &&
    passesBss(ev, policy.evidence.bssMinForAutonomous)
  );
}

function nextLicense(
  current: License,
  level: Level,
  ev: Evidence,
  now: Date,
  reason: Reason,
): License {
  // A level decrease IS a demotion: stamp it. Otherwise preserve the
  // previous demotion time (including undefined — a promotion never
  // invents a demotion timestamp). The reason comes from the caller as
  // the branch literal; it cannot be derived here — the NEE path and the
  // SHADOW-hold path (and the cooldown-hold and the evidence-hold at
  // ASSISTED) reach this function with no other distinguishing
  // information, and this function sees no policy (B1).
  const out: License = {
    agentId: current.agentId,
    categoryId: current.categoryId,
    level,
    n: ev.nTotal,
    nLive: ev.nLive,
    hitRate: ev.hitRate ?? undefined,
    // wilsonLow is only meaningful once evidence exists (nTotal > 0); an
    // evidence-less license omits the bound instead of carrying a
    // misleading 0 (a computed lower bound of 0 would look identical).
    wilsonLow: ev.nTotal > 0 ? ev.wilsonLow : undefined,
    brier: ev.brier ?? undefined,
    bss: ev.bss ?? undefined,
    naiveHit: ev.naiveHitRate ?? undefined,
    updatedAt: now.toISOString(),
    reason,
  };
  if (LEVEL_ORDER[level] < LEVEL_ORDER[current.level]) {
    out.lastDemotionAt = now.toISOString();
  } else if (current.lastDemotionAt !== undefined) {
    out.lastDemotionAt = current.lastDemotionAt;
  }
  return out;
}

export function evaluateLicense(input: EvaluateInput): License {
  if (!isRecord(input)) throw new Error('evaluateLicense: input must be an object');
  const current = narrowLicense(input.current);
  if (!Array.isArray(input.resolved)) {
    throw new Error('evaluateLicense: resolved must be an array');
  }
  const resolved = input.resolved.map((item, i) => narrowResolved(item, i));
  const policy = narrowPolicy(input.policy);
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    throw new Error('evaluateLicense: now must be a valid Date');
  }
  const now = input.now;
  const ev = computeEvidence(resolved, policy);

  // Not enough evidence: SHADOW with too few counted forecasts (§3.6).
  if (current.level === 'SHADOW' && ev.nTotal < policy.evidence.minForAssisted) {
    return nextLicense(current, 'SHADOW', ev, now, `need ${policy.evidence.minForAssisted - ev.nTotal} more`);
  }

  // Demotion first (blueprint §7): the last `demotionWindow` live forecasts
  // score at or worse than the constant predictor on their own base rate.
  // The window uses the same live set as the AUTONOMOUS gate — mode live
  // OR shadow, HIDDEN only (§3.6's "live-shadow"; D-P1-4). Shadow-mode
  // rows are live-origin forecasts, so demotion on shadow-only evidence
  // is correct: those ARE the agent's live track record.
  const liveSorted = resolved
    .filter((f) => f.visibility === 'HIDDEN' && (f.mode === 'live' || f.mode === 'shadow'))
    .sort(
      (a, b) =>
        Date.parse(a.resolvedAt) - Date.parse(b.resolvedAt) ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
        (a.issueKey < b.issueKey ? -1 : a.issueKey > b.issueKey ? 1 : 0),
    );
  const last10 = liveSorted.slice(-policy.evidence.demotionWindow);
  if (current.level !== 'SHADOW' && last10.length === policy.evidence.demotionWindow) {
    const r10 = last10.filter((f) => f.hit).length / last10.length;
    const meanBrier10 = last10.reduce((sum, f) => sum + f.brier, 0) / last10.length;
    if (r10 <= 0.05 || (r10 < 0.95 && meanBrier10 >= r10 * (1 - r10))) {
      return nextLicense(current, lower(current.level), ev, now, 'DEMOTION_BRIER');
    }
    // Degenerate window (r10 ≤ 0.05 or ≥ 0.95): BSS is n/a (§3.4), so no
    // demotion is inferred (D-P1-9).
  }

  // Promotion, one level per call (§5.5 state machine).
  if (current.level === 'SHADOW' && passesAssisted(ev, policy)) {
    return nextLicense(current, 'ASSISTED', ev, now, 'PROMOTION_ASSISTED');
  }
  // Promotion to AUTONOMOUS is gated on the 14-day no-demotion rule
  // (§3.6), enforced HERE from current.lastDemotionAt (R-P1-1, D-P1-3):
  // a demotion inside the window holds the agent at ASSISTED with the
  // 'COOLDOWN_14D' reason, distinct from an evidence hold ('NO_CHANGE',
  // D-OPEN-5). A missing lastDemotionAt (never demoted) passes (§3.3).
  if (current.level === 'ASSISTED' && passesAutonomous(ev, policy)) {
    if (
      !passesNoDemotionWindow(
        current.lastDemotionAt,
        now,
        policy.evidence.noDemotionDaysForAutonomous,
      )
    ) {
      return nextLicense(current, 'ASSISTED', ev, now, 'COOLDOWN_14D');
    }
    return nextLicense(current, 'AUTONOMOUS', ev, now, 'PROMOTION_AUTONOMOUS');
  }
  return nextLicense(current, current.level, ev, now, 'NO_CHANGE');
}

// Autonomy gate — blueprint §3.8. Frozen signature (freeze doc §2.5):
// gate(forecast, license, proven): GateDecision. Check order, first
// match wins (D-P1-5): LICENSE_LEVEL -> HOLDOUT -> ALREADY_ESTIMATED ->
// LOW_CONFIDENCE -> OVERCLAIM -> ALLOW. Thresholds come from
// defaultPolicy.gate (the frozen signature carries no policy parameter).

// The forecast asking to write, as the P4 caller sees it. `fieldEmpty`
// reports whether the estimate field is currently empty on the ticket
// (D6, checked again here as defence in depth).
export interface GateForecast {
  forecastId: string;
  issueKey: string;
  points: number;
  confidence: number;
  fieldEmpty: boolean;
}

// The agent's proven track record, as computed by computeEvidence.
export interface ProvenRecord {
  wilsonLow: number;
  hitRate?: number;
  n?: number;
}

// Salt for the deterministic holdout hash. Changing it reshuffles which
// issues are holdout, so it is a P1 constant (D-P1-5).
export const HOLDOUT_SALT = 'earned-holdout-v1';

// Deterministic holdout (blueprint §3.8): hash(issueKey + salt) mod 100 <
// holdoutRate*100. Reproducible at audit from the issue key alone. The
// concatenation is exactly the spec's `issueKey + salt` (no separator),
// so an independent audit recomputing from the blueprint gets the same
// buckets; the salt value itself is this module's documented constant.
export function isHoldout(issueKey: string, holdoutRate: number): boolean {
  if (holdoutRate <= 0) return false;
  if (holdoutRate >= 1) return true;
  const hash = createHash('sha256').update(`${issueKey}${HOLDOUT_SALT}`, 'utf8').digest('hex');
  const bucket = parseInt(hash.slice(0, 8), 16) % 100;
  return bucket < holdoutRate * 100;
}

function narrowGateForecast(forecast: unknown): GateForecast {
  if (!isRecord(forecast)) throw new Error('gate: forecast must be an object');
  if (typeof forecast.forecastId !== 'string' || forecast.forecastId.length === 0) {
    throw new Error('gate: forecast.forecastId is required');
  }
  if (typeof forecast.issueKey !== 'string' || forecast.issueKey.length === 0) {
    throw new Error('gate: forecast.issueKey is required');
  }
  if (typeof forecast.points !== 'number' || !Number.isFinite(forecast.points) || forecast.points <= 0) {
    throw new Error('gate: forecast.points must be a positive finite number');
  }
  if (typeof forecast.confidence !== 'number' || forecast.confidence < 0 || forecast.confidence > 1) {
    throw new Error('gate: forecast.confidence must be in [0, 1]');
  }
  if (typeof forecast.fieldEmpty !== 'boolean') {
    throw new Error('gate: forecast.fieldEmpty must be a boolean');
  }
  return forecast as unknown as GateForecast;
}

function narrowProven(proven: unknown): ProvenRecord {
  if (!isRecord(proven)) throw new Error('gate: proven must be an object');
  if (typeof proven.wilsonLow !== 'number' || !Number.isFinite(proven.wilsonLow) || proven.wilsonLow < 0 || proven.wilsonLow > 1) {
    throw new Error('gate: proven.wilsonLow must be in [0, 1]');
  }
  if (proven.hitRate !== undefined && (typeof proven.hitRate !== 'number' || proven.hitRate < 0 || proven.hitRate > 1)) {
    throw new Error('gate: proven.hitRate must be in [0, 1]');
  }
  if (proven.n !== undefined && (typeof proven.n !== 'number' || !Number.isInteger(proven.n) || proven.n < 0)) {
    throw new Error('gate: proven.n must be a non-negative integer');
  }
  return proven as unknown as ProvenRecord;
}

export function gate(forecast: unknown, license: License, proven: unknown): GateDecision {
  const f = narrowGateForecast(forecast);
  const p = narrowProven(proven);
  if (!isRecord(license) || (license.level !== 'SHADOW' && license.level !== 'ASSISTED' && license.level !== 'AUTONOMOUS')) {
    throw new Error("gate: license.level must be 'SHADOW', 'ASSISTED' or 'AUTONOMOUS'");
  }
  const g = defaultPolicy.gate;
  let decision: GateDecisionValue;
  let reasons: string[];
  if (license.level !== 'AUTONOMOUS') {
    decision = 'HOLD';
    reasons = ['LICENSE_LEVEL'];
  } else if (isHoldout(f.issueKey, g.holdoutRate)) {
    decision = 'SHADOW_ONLY';
    reasons = ['HOLDOUT'];
  } else if (!f.fieldEmpty) {
    decision = 'REJECT';
    reasons = ['ALREADY_ESTIMATED'];
  } else if (f.confidence < g.minConfidence) {
    decision = 'HOLD';
    reasons = ['LOW_CONFIDENCE'];
  } else if (f.confidence - p.wilsonLow > g.overclaimMargin) {
    decision = 'HOLD';
    reasons = ['OVERCLAIM'];
  } else {
    decision = 'ALLOW';
    reasons = [];
  }
  // The decision itself is deterministic in its inputs; only the record's
  // creation time is wall-clock. The id is content-addressed (sha256 of
  // every input that determines the decision) so re-gating the same
  // forecast with the same inputs yields the same record — the decision
  // is idempotent, and an audit replay reproduces the same id. `createdAt`
  // is the record's creation time, not part of the decision.
  const at = new Date();
  const decisionId = createHash('sha256')
    .update(
      [f.forecastId, decision, reasons.join(','), String(f.confidence), String(p.wilsonLow)].join('|'),
      'utf8',
    )
    .digest('hex')
    .slice(0, 16);
  return {
    id: `gd-${decisionId}`,
    forecastId: f.forecastId,
    decision,
    reasons,
    claimConfidence: f.confidence,
    provenHitRate: p.hitRate,
    createdAt: at.toISOString(),
  };
}
