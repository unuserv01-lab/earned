// Outcome contract locker — blueprint §3.3 / §7. Frozen signature
// (freeze doc §2.5): lockContract(cfg: unknown, now: Date): OutcomeContract.
// Canonical hash per decision D-P1-1: sha256 of the canonical definitional
// body (categoryId, version, scale, tolerance, resolution,
// finalValueSource, ttlDays, requireEmptyFieldAtLock). createdAt/lockedAt
// and forecastId are NOT part of the hash, so the hash is a stable contract
// id: two forecasts under the same category config share one contract hash.
// The frozen OutcomeContract stores the hash, not the full body — P2 must
// persist the body alongside the hash (blueprint §6 `contract` entity) so
// an audit can reconstruct what was locked.
import type { OutcomeContract } from '../domain/types';
import { contractHash } from './hash';

export interface LockConfig {
  forecastId: string;
  categoryId?: string;
  version?: number;
  scale: readonly number[];
  tolerance: number;
  resolution?: string;
  finalValueSource?: string;
  ttlDays?: number;
  requireEmptyFieldAtLock?: boolean;
}

export function lockContract(cfg: unknown, now: Date): OutcomeContract {
  if (typeof cfg !== 'object' || cfg === null) {
    throw new Error('lockContract: cfg must be an object');
  }
  const c = cfg as Partial<LockConfig>;
  if (typeof c.forecastId !== 'string' || c.forecastId.length === 0) {
    throw new Error('lockContract: cfg.forecastId is required');
  }
  if (!Array.isArray(c.scale) || c.scale.length === 0) {
    throw new Error('lockContract: cfg.scale must be a non-empty array');
  }
  const scale: readonly number[] = c.scale as readonly number[];
  if (!scale.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)) {
    throw new Error('lockContract: cfg.scale must contain only positive finite numbers');
  }
  if (typeof c.tolerance !== 'number' || !Number.isInteger(c.tolerance) || c.tolerance < 0) {
    throw new Error('lockContract: cfg.tolerance must be a non-negative integer');
  }
  const version = c.version ?? 1;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('lockContract: cfg.version must be an integer >= 1');
  }
  const ttlDays = c.ttlDays ?? 90;
  if (!Number.isInteger(ttlDays) || ttlDays <= 0) {
    throw new Error('lockContract: cfg.ttlDays must be a positive integer');
  }
  // Every string field that enters the hashed body is type-checked: a
  // caller passing `resolution: 42` would otherwise be silently hashed
  // as a different contract (review finding). Unknown/extra keys are
  // ignored by design — the body is built from a fixed allow-list, so
  // only the allow-listed fields determine the hash.
  const optStr = (v: unknown, key: string): void => {
    if (v !== undefined && (typeof v !== 'string' || v.length === 0)) {
      throw new Error(`lockContract: cfg.${key} must be a non-empty string`);
    }
  };
  optStr(c.categoryId, 'categoryId');
  optStr(c.resolution, 'resolution');
  optStr(c.finalValueSource, 'finalValueSource');
  if (c.requireEmptyFieldAtLock !== undefined && typeof c.requireEmptyFieldAtLock !== 'boolean') {
    throw new Error('lockContract: cfg.requireEmptyFieldAtLock must be a boolean');
  }
  const body = {
    categoryId: c.categoryId ?? 'story_point_estimation',
    version,
    scale: [...scale],
    tolerance: c.tolerance,
    resolution: c.resolution ?? 'first_transition_to_done',
    finalValueSource: c.finalValueSource ?? 'estimate_field_at_done',
    ttlDays,
    requireEmptyFieldAtLock: c.requireEmptyFieldAtLock ?? true,
  };
  return {
    forecastId: c.forecastId,
    categoryId: body.categoryId,
    scale: body.scale,
    tolerance: body.tolerance,
    createdAt: now.toISOString(),
    hash: contractHash(body),
  };
}
