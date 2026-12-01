// License writer tests — R-P1-1 proposal §6.5 (T-19, T-19b, T-20).
// These test the REAL writer (writeLicenseChange + InMemoryLicenseStore),
// not a mock: the fault-injection seam is part of the writer itself.
//
// NOTE on T-20 (A1): the round-trip here runs against the in-memory store
// in CI. The run against real Forge KVS is a P2 gate — A1 is UNVERIFIED
// against real KVS until then, and the writer must not land in production
// before that run is green (brief §2 condition 7).
import { describe, expect, it } from 'vitest';
import { evaluateLicense, type ResolvedForecast } from '../src/core/licensing/evaluate';
import { defaultPolicy } from '../src/config/policy.default';
import type { License, LicenseEvent, Level } from '../src/core/domain/types';
import {
  InMemoryLicenseStore,
  writeLicenseChange,
} from '../src/adapters/storage/licenseWriter';

function mk(i: number, hit: boolean, confidence: number, naivePoints?: number): ResolvedForecast {
  return {
    issueKey: `TEST-${i}`,
    points: 5,
    confidence,
    finalPoints: hit ? 5 : 13,
    hit,
    brier: (confidence - (hit ? 1 : 0)) ** 2,
    mode: 'live',
    visibility: 'HIDDEN',
    naivePoints,
    resolvedAt: new Date(Date.parse('2026-11-30T10:00:00.000Z') + i * 60_000).toISOString(),
    createdAt: '2026-11-30T09:00:00.000Z',
  };
}

function lic(level: Level): License {
  return {
    agentId: 'rovo:earned-estimator',
    categoryId: 'story_point_estimation',
    level,
    n: 0,
    nLive: 0,
    updatedAt: '2026-11-30T00:00:00.000Z',
  };
}

function fixtureA(): ResolvedForecast[] {
  const out: ResolvedForecast[] = [];
  for (let i = 0; i < 17; i++) out.push(mk(i, true, 0.85, i < 11 ? 5 : 1));
  for (let i = 17; i < 20; i++) out.push(mk(i, false, 0.85, 5));
  return out;
}

function fixtureB(): ResolvedForecast[] {
  const out: ResolvedForecast[] = [];
  for (let i = 0; i < 18; i++) out.push(mk(i, true, 0.95, i < 10 ? 5 : 1));
  for (let i = 18; i < 20; i++) out.push(mk(i, false, 0.5, 5));
  return out;
}

function demotionRows(): ResolvedForecast[] {
  const rows: ResolvedForecast[] = [];
  for (let i = 0; i < 10; i++) {
    rows.push({ ...mk(i, true, 0.8, 5), resolvedAt: '2026-11-29T10:00:00.000Z' });
  }
  for (let i = 10; i < 15; i++) rows.push(mk(i, true, 0.9, 5));
  for (let i = 15; i < 20; i++) rows.push(mk(i, false, 0.9, 5));
  return rows;
}

// The LicenseEvent for a transition `from` -> `out.level`, with the caller
// supplying createdAt: the demotion instant for a demotion event (which
// must equal License.lastDemotionAt), the evaluation instant otherwise.
function mkEvent(from: Level, out: License, createdAt: string): LicenseEvent {
  return {
    id: `le-${from}-to-${out.level}-${createdAt}`,
    agentId: out.agentId,
    categoryId: out.categoryId,
    from,
    to: out.level,
    reason: out.reason as string,
    evidence: { n: out.n, nLive: out.nLive },
    createdAt,
  };
}

const NOW = new Date('2026-11-30T17:00:00.000Z');

describe('R-P1-1 license writer (two-step, event first)', () => {
  it('T-19 reason copy equals latest LicenseEvent.reason after a successful write', async () => {
    const store = new InMemoryLicenseStore();
    const agentId = 'rovo:earned-estimator';
    const categoryId = 'story_point_estimation';

    // Transaction 1: demotion AUTONOMOUS -> ASSISTED.
    const demoted = evaluateLicense({
      current: lic('AUTONOMOUS'),
      resolved: demotionRows(),
      policy: defaultPolicy,
      now: new Date('2026-12-01T00:00:00.000Z'),
    });
    expect(demoted.level).toBe('ASSISTED');
    expect(demoted.reason).toBe('DEMOTION_BRIER');
    expect(demoted.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
    const demotionEvent = mkEvent('AUTONOMOUS', demoted, demoted.lastDemotionAt as string);
    await writeLicenseChange(store, demotionEvent, demoted);
    const storedAfterDemotion = await store.getLicense(agentId, categoryId);
    expect(storedAfterDemotion?.reason).toBe(store.getLatestEvent(agentId, categoryId)?.reason);
    expect(storedAfterDemotion?.lastDemotionAt).toBe(demotionEvent.createdAt);

    // Transaction 2: promotion back to AUTONOMOUS after the cooldown.
    const promoted = evaluateLicense({
      current: demoted,
      resolved: fixtureB(),
      policy: defaultPolicy,
      now: new Date('2026-12-16T00:00:00.000Z'),
    });
    expect(promoted.level).toBe('AUTONOMOUS');
    expect(promoted.reason).toBe('PROMOTION_AUTONOMOUS');
    expect(promoted.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z'); // preserved
    const promotionEvent = mkEvent('ASSISTED', promoted, promoted.updatedAt);
    await writeLicenseChange(store, promotionEvent, promoted);
    const storedAfterPromotion = await store.getLicense(agentId, categoryId);
    expect(storedAfterPromotion?.reason).toBe(store.getLatestEvent(agentId, categoryId)?.reason);
    expect(storedAfterPromotion?.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('T-19b failure window: event written, License write fails', async () => {
    const store = new InMemoryLicenseStore();
    const agentId = 'rovo:earned-estimator';
    const categoryId = 'story_point_estimation';

    // Successful first transaction: SHADOW -> ASSISTED.
    const first = evaluateLicense({
      current: lic('SHADOW'),
      resolved: fixtureA(),
      policy: defaultPolicy,
      now: NOW,
    });
    await writeLicenseChange(store, mkEvent('SHADOW', first, first.updatedAt), first);
    expect((await store.getLicense(agentId, categoryId))?.level).toBe('ASSISTED');
    expect((await store.getLicense(agentId, categoryId))?.reason).toBe('PROMOTION_ASSISTED');

    // Second transaction (ASSISTED -> AUTONOMOUS) fails after the event
    // write, via the writer's own fault-injection seam.
    const second = evaluateLicense({
      current: first,
      resolved: fixtureB(),
      policy: defaultPolicy,
      now: new Date('2026-12-16T00:00:00.000Z'),
    });
    expect(second.level).toBe('AUTONOMOUS');
    await expect(
      writeLicenseChange(store, mkEvent('ASSISTED', second, second.updatedAt), second, {
        failAfterEvent: () => {
          throw new Error('simulated License write failure');
        },
      }),
    ).rejects.toThrow('simulated License write failure');

    // (i) The stored License still shows the OLD level and OLD reason —
    // self-consistent; no level from the failed evaluation is shown.
    const stored = await store.getLicense(agentId, categoryId);
    expect(stored?.level).toBe('ASSISTED');
    expect(stored?.reason).toBe('PROMOTION_ASSISTED');
    // (ii) The T-19 invariant is transiently violated — EXPECTED here,
    // not a bug: the latest event carries the NEW reason, and its
    // createdAt (the failed evaluation's instant) is newer than the
    // stored License's updatedAt (Lebrel R-P1-1 review F5).
    expect(store.getLatestEvent(agentId, categoryId)?.reason).toBe('PROMOTION_AUTONOMOUS');
    expect(store.getLatestEvent(agentId, categoryId)?.reason).not.toBe(stored?.reason);
    expect(store.getLatestEvent(agentId, categoryId)?.createdAt).toBe('2026-12-16T00:00:00.000Z');
    expect(store.getLatestEvent(agentId, categoryId)?.createdAt).not.toBe(stored?.updatedAt);
    // (iii) The next successful writer transaction restores the invariant.
    await writeLicenseChange(store, mkEvent('ASSISTED', second, second.updatedAt), second);
    const restored = await store.getLicense(agentId, categoryId);
    expect(restored?.level).toBe('AUTONOMOUS');
    expect(restored?.reason).toBe(store.getLatestEvent(agentId, categoryId)?.reason);
  });

  it('T-20 lastDemotionAt survives the round-trip; undefined stays absent, not null', async () => {
    const store = new InMemoryLicenseStore();
    const withDemotion: License = {
      ...lic('ASSISTED'),
      lastDemotionAt: '2026-12-01T00:00:00.000Z',
      reason: 'DEMOTION_BRIER',
    };
    await store.saveLicense(withDemotion);
    const back = await store.getLicense(withDemotion.agentId, withDemotion.categoryId);
    expect(back?.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');

    const neverDemoted: License = {
      ...lic('SHADOW'),
      agentId: 'rovo:other-agent',
      reason: 'need 15 more',
    };
    await store.saveLicense(neverDemoted);
    const back2 = await store.getLicense(neverDemoted.agentId, neverDemoted.categoryId);
    expect(back2?.lastDemotionAt).toBeUndefined();
    expect('lastDemotionAt' in (back2 as License)).toBe(false); // absent, not null
    expect(back2?.reason).toBe('need 15 more');
  });
});
