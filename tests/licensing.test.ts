// Licensing engine — blueprint §3.4–§3.6, §7. Goldens are hand-verified
// (see the scratch computation in the build log: wilsonLow(0.85,20) =
// 0.678762, wilsonLow(0.9,20) = 0.738933, BSS values recomputed by hand).
import { describe, expect, it } from 'vitest';
import {
  computeEvidence,
  evaluateLicense,
  gate,
  isHoldout,
  licenseStatus,
  passesNoDemotionWindow,
  type EvaluateInput,
  type GateForecast,
  type ResolvedForecast,
} from '../src/core/licensing/evaluate';
import { defaultPolicy } from '../src/config/policy.default';
import type { License, Level } from '../src/core/domain/types';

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
    // i minutes after 10:00, valid for any i (String(i) as minutes breaks at i >= 60).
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

const NOW = new Date('2026-11-30T17:00:00.000Z');

function run(current: License, resolved: ResolvedForecast[]): License {
  const input: EvaluateInput = { current, resolved, policy: defaultPolicy, now: NOW };
  return evaluateLicense(input);
}

// Fixture A: 17 hits @0.85, 3 misses @0.85; naive 11/20 (0.55).
// Hand-verified: meanBrier 0.1275, ref 0.1275, BSS 0, wilsonLow 0.678762.
function fixtureA(): ResolvedForecast[] {
  const out: ResolvedForecast[] = [];
  for (let i = 0; i < 17; i++) out.push(mk(i, true, 0.85, i < 11 ? 5 : 1));
  for (let i = 17; i < 20; i++) out.push(mk(i, false, 0.85, 5));
  return out;
}

// Fixture B: 18 hits @0.95, 2 misses @0.5; naive 10/20 (0.5).
// Hand-verified: meanBrier 0.02725, ref 0.09, BSS 0.697222, wilsonLow 0.738933.
function fixtureB(): ResolvedForecast[] {
  const out: ResolvedForecast[] = [];
  for (let i = 0; i < 18; i++) out.push(mk(i, true, 0.95, i < 10 ? 5 : 1));
  for (let i = 18; i < 20; i++) out.push(mk(i, false, 0.5, 5));
  return out;
}

describe('computeEvidence', () => {
  it('fixture A goldens (promotion edge: BSS exactly 0)', () => {
    const ev = computeEvidence(fixtureA(), defaultPolicy);
    expect(ev.nTotal).toBe(20);
    expect(ev.nLive).toBe(20);
    expect(ev.hitRate).toBeCloseTo(0.85, 10);
    expect(ev.wilsonLow).toBeCloseTo(0.678762, 5);
    expect(ev.naiveHitRate).toBeCloseTo(0.55, 10);
    expect(ev.brier).toBeCloseTo(0.1275, 10);
    expect(ev.brierRef).toBeCloseTo(0.1275, 10);
    expect(ev.bss).toBeCloseTo(0, 10);
    expect(ev.ece).toBeNull(); // n < eceMinN (30)
  });
  it('fixture B goldens (discrimination beats the constant predictor)', () => {
    const ev = computeEvidence(fixtureB(), defaultPolicy);
    expect(ev.hitRate).toBeCloseTo(0.9, 10);
    expect(ev.wilsonLow).toBeCloseTo(0.738933, 5);
    expect(ev.naiveHitRate).toBeCloseTo(0.5, 10);
    expect(ev.brier).toBeCloseTo(0.02725, 10);
    expect(ev.brierRef).toBeCloseTo(0.09, 10);
    expect(ev.bss).toBeCloseTo(0.697222, 5);
  });
  it('counts only HIDDEN forecasts (K3)', () => {
    const hidden = fixtureA();
    const visible = Array.from({ length: 10 }, (_, i) => ({
      ...mk(100 + i, true, 0.85, 5),
      visibility: 'VISIBLE' as const,
    }));
    const ev = computeEvidence([...hidden, ...visible], defaultPolicy);
    expect(ev.nTotal).toBe(20);
    expect(ev.hitRate).toBeCloseTo(0.85, 10);
  });
  it('backtest counts toward n but not toward nLive', () => {
    const backtest = fixtureA().map((f) => ({ ...f, mode: 'backtest' as const }));
    const ev = computeEvidence(backtest, defaultPolicy);
    expect(ev.nTotal).toBe(20);
    expect(ev.nLive).toBe(0);
  });
  it('throws when a counted forecast lacks naivePoints (same-set baseline, §3.5)', () => {
    const missing = fixtureA().map((f, i) => {
      if (i === 0) {
        const rest = { ...f };
        delete rest.naivePoints;
        return rest;
      }
      return f;
    });
    expect(() => computeEvidence(missing, defaultPolicy)).toThrow(/naivePoints/);
  });
  it('does not require naivePoints on VISIBLE forecasts (they are not counted)', () => {
    const visible = Array.from({ length: 5 }, (_, i) => {
      const rest = { ...mk(100 + i, true, 0.85, 5), visibility: 'VISIBLE' as const };
      delete rest.naivePoints;
      return rest;
    });
    expect(computeEvidence([...fixtureA(), ...visible], defaultPolicy).naiveHitRate).toBeCloseTo(0.55, 10);
  });
  it('ECE is computed only at n >= eceMinN', () => {
    const thirty = Array.from({ length: 30 }, (_, i) => mk(i, i < 24, 0.8, 5));
    expect(computeEvidence(thirty, defaultPolicy).ece).toBeCloseTo(0, 10);
    expect(computeEvidence(fixtureA(), defaultPolicy).ece).toBeNull();
  });
});

describe('evaluateLicense', () => {
  it('NOT_ENOUGH_EVIDENCE: SHADOW with 5 forecasts stays SHADOW', () => {
    const out = run(lic('SHADOW'), fixtureA().slice(0, 5));
    expect(out.level).toBe('SHADOW');
    expect(out.n).toBe(5);
  });
  it('promotes SHADOW -> ASSISTED on fixture A', () => {
    const out = run(lic('SHADOW'), fixtureA());
    expect(out.level).toBe('ASSISTED');
    expect(out.n).toBe(20);
    expect(out.nLive).toBe(20);
    expect(out.hitRate).toBeCloseTo(0.85, 10);
    expect(out.updatedAt).toBe('2026-11-30T17:00:00.000Z');
  });
  it('does not promote when BSS < 0 (confidence 0.8 instead of 0.85)', () => {
    const a2 = fixtureA().map((f) => ({
      ...f,
      confidence: 0.8,
      brier: (0.8 - (f.hit ? 1 : 0)) ** 2,
    }));
    expect(run(lic('SHADOW'), a2).level).toBe('SHADOW');
  });
  it('does not promote when the naive baseline is strong (16/20)', () => {
    const strong = fixtureA().map((f, i) => ({
      ...f,
      naivePoints: i < 16 ? 5 : 1,
    }));
    // naive hits: 16 of the 17 hit-forecasts (final 5) + 0 of the misses
    expect(computeEvidence(strong, defaultPolicy).naiveHitRate).toBeCloseTo(0.8, 10);
    expect(run(lic('SHADOW'), strong).level).toBe('SHADOW');
  });
  it('fails closed when a counted forecast lacks naivePoints (D-P1-7 superseded)', () => {
    const noNaive = fixtureA().map((f) => {
      const rest = { ...f };
      delete rest.naivePoints;
      return rest;
    });
    expect(() => run(lic('SHADOW'), noNaive)).toThrow(/naivePoints/);
  });
  it('omits wilsonLow on an evidence-less license (n = 0)', () => {
    const out = run(lic('SHADOW'), []);
    expect(out.level).toBe('SHADOW');
    expect(out.n).toBe(0);
    expect(out.wilsonLow).toBeUndefined();
  });
  it('VISIBLE forecasts do not count toward the minimum', () => {
    const hidden = fixtureA().slice(0, 10);
    const visible = Array.from({ length: 10 }, (_, i) => ({
      ...mk(100 + i, true, 0.85, 5),
      visibility: 'VISIBLE' as const,
    }));
    expect(run(lic('SHADOW'), [...hidden, ...visible]).level).toBe('SHADOW');
  });
  it('backtest can open ASSISTED (provisional) but not AUTONOMOUS', () => {
    const backtest = fixtureB().map((f) => ({ ...f, mode: 'backtest' as const }));
    const out = run(lic('SHADOW'), backtest);
    expect(out.level).toBe('ASSISTED');
    expect(out.nLive).toBe(0);
  });
  it('needs 15 live forecasts for AUTONOMOUS (14 is not enough)', () => {
    const backtest = fixtureB().map((f) => ({ ...f, mode: 'backtest' as const }));
    const live14 = fixtureB()
      .slice(0, 14)
      .map((f, i) => ({ ...f, issueKey: `LIVE-${i}` }));
    expect(run(lic('ASSISTED'), [...backtest, ...live14]).level).toBe('ASSISTED');
  });
  it('promotes ASSISTED -> AUTONOMOUS on fixture B', () => {
    expect(run(lic('ASSISTED'), fixtureB()).level).toBe('AUTONOMOUS');
  });
  it('promotes at most one level per call', () => {
    expect(run(lic('SHADOW'), fixtureB()).level).toBe('ASSISTED');
  });
  it('demotes AUTONOMOUS -> ASSISTED when the last 10 live score worse than constant', () => {
    const rows: ResolvedForecast[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push({ ...mk(i, true, 0.8, 5), resolvedAt: '2026-11-29T10:00:00.000Z' });
    }
    for (let i = 10; i < 15; i++) rows.push(mk(i, true, 0.9, 5));
    for (let i = 15; i < 20; i++) rows.push(mk(i, false, 0.9, 5));
    // last 10: 5 hits / 5 misses @0.9 -> mean Brier 0.41 >= ref10 0.25
    expect(run(lic('AUTONOMOUS'), rows).level).toBe('ASSISTED');
  });
  it('does not demote on a degenerate all-hit window (D-P1-9)', () => {
    const rows: ResolvedForecast[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push({ ...mk(i, true, 0.8, 5), resolvedAt: '2026-11-29T10:00:00.000Z' });
    }
    for (let i = 10; i < 20; i++) rows.push(mk(i, true, 0.8, 5));
    expect(run(lic('ASSISTED'), rows).level).toBe('ASSISTED');
  });
  it('does not mutate its inputs', () => {
    const current = lic('SHADOW');
    const resolved = fixtureA();
    const before = JSON.stringify({ current, resolved });
    run(current, resolved);
    expect(JSON.stringify({ current, resolved })).toBe(before);
  });
  it('rejects invalid inputs', () => {
    const now = NOW;
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: 'nope', policy: defaultPolicy, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [{ issueKey: 'X' }], policy: defaultPolicy, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: { evidence: {} }, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: defaultPolicy, now: new Date('bad') })).toThrow();
    expect(() => evaluateLicense({ current: { ...lic('SHADOW'), level: 'GOD' } as unknown as License, resolved: [], policy: defaultPolicy, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: { ...defaultPolicy, evidence: { ...defaultPolicy.evidence, demotionWindow: 0 } }, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: { ...defaultPolicy, evidence: { ...defaultPolicy.evidence, minForAssisted: 0 } }, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: { ...defaultPolicy, evidence: { ...defaultPolicy.evidence, wilsonZ: 0 } }, now })).toThrow();
    expect(() => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy: { ...defaultPolicy, category: { ...defaultPolicy.category, tolerance: 1.5 } }, now })).toThrow();
  });
});

describe('passesNoDemotionWindow', () => {
  it('allows promotion with no demotion on record', () => {
    expect(passesNoDemotionWindow(undefined, NOW, 14)).toBe(true);
  });
  it('blocks promotion 5 days after a demotion', () => {
    expect(passesNoDemotionWindow('2026-11-25T17:00:00.000Z', NOW, 14)).toBe(false);
  });
  it('allows promotion 20 days after a demotion', () => {
    expect(passesNoDemotionWindow('2026-11-10T17:00:00.000Z', NOW, 14)).toBe(true);
  });
  it('allows promotion exactly 14 days after a demotion', () => {
    expect(passesNoDemotionWindow('2026-11-16T17:00:00.000Z', NOW, 14)).toBe(true);
  });
  it('blocks promotion one second short of 14 days', () => {
    expect(passesNoDemotionWindow('2026-11-16T17:00:01.000Z', NOW, 14)).toBe(false);
  });
  it('rejects an invalid demotion timestamp', () => {
    expect(() => passesNoDemotionWindow('not-a-date', NOW, 14)).toThrow();
  });
});

describe('isHoldout', () => {
  it('pins known keys (TEST-5 in, TEST-1 out at rate 0.2)', () => {
    expect(isHoldout('TEST-5', 0.2)).toBe(true);
    expect(isHoldout('TEST-1', 0.2)).toBe(false);
  });
  it('is deterministic for the same key', () => {
    expect(isHoldout('TEST-1', 0.2)).toBe(isHoldout('TEST-1', 0.2));
  });
  it('respects the edge rates and the 20% distribution', () => {
    expect(isHoldout('TEST-1', 0)).toBe(false);
    expect(isHoldout('TEST-1', 1)).toBe(true);
    let count = 0;
    for (let i = 1; i <= 1000; i++) if (isHoldout(`TEST-${i}`, 0.2)) count++;
    expect(count).toBe(213); // pinned golden: 21.3% of TEST-1..1000
  });
});

describe('gate', () => {
  const PROVEN = { wilsonLow: 0.6, hitRate: 0.7, n: 20 };
  function gf(over: Partial<GateForecast>): GateForecast {
    return { forecastId: 'fc-test-1', issueKey: 'TEST-4', points: 5, confidence: 0.7, fieldEmpty: true, ...over };
  }

  it('HOLDs a SHADOW agent (LICENSE_LEVEL), whatever the forecast', () => {
    const d = gate(gf({}), lic('SHADOW'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['LICENSE_LEVEL']);
  });
  it('HOLDs an ASSISTED agent (LICENSE_LEVEL)', () => {
    const d = gate(gf({}), lic('ASSISTED'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['LICENSE_LEVEL']);
  });
  it('SHADOW_ONLYs a holdout issue (HOLDOUT)', () => {
    const d = gate(gf({ issueKey: 'TEST-5' }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('SHADOW_ONLY');
    expect(d.reasons).toEqual(['HOLDOUT']);
  });
  it('REJECTs when the estimate field is already filled', () => {
    const d = gate(gf({ fieldEmpty: false }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('REJECT');
    expect(d.reasons).toEqual(['ALREADY_ESTIMATED']);
  });
  it('HOLDs low confidence (LOW_CONFIDENCE)', () => {
    const d = gate(gf({ confidence: 0.5 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['LOW_CONFIDENCE']);
  });
  it('HOLDs an overclaim (OVERCLAIM): 0.95 claimed vs 0.60 proven', () => {
    const d = gate(gf({ confidence: 0.95 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['OVERCLAIM']);
  });
  it('ALLOWs a claim within the overclaim margin', () => {
    const d = gate(gf({ confidence: 0.7 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('ALLOW');
    expect(d.reasons).toEqual([]);
  });
  it('ALLOWs at the margin edge below (0.74 vs 0.60 = 0.14)', () => {
    const d = gate(gf({ confidence: 0.74 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('ALLOW');
  });
  it('HOLDs just above the margin (0.76 vs 0.60 = 0.16)', () => {
    const d = gate(gf({ confidence: 0.76 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['OVERCLAIM']);
  });
  it('ALLOWs confidence exactly at minConfidence (0.6)', () => {
    const d = gate(gf({ confidence: 0.6 }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('ALLOW');
  });
  it('first match wins: LICENSE_LEVEL beats HOLDOUT and ALREADY_ESTIMATED', () => {
    const d = gate(gf({ issueKey: 'TEST-5', fieldEmpty: false }), lic('SHADOW'), PROVEN);
    expect(d.decision).toBe('HOLD');
    expect(d.reasons).toEqual(['LICENSE_LEVEL']);
  });
  it('first match wins: HOLDOUT beats ALREADY_ESTIMATED', () => {
    const d = gate(gf({ issueKey: 'TEST-5', fieldEmpty: false }), lic('AUTONOMOUS'), PROVEN);
    expect(d.decision).toBe('SHADOW_ONLY');
    expect(d.reasons).toEqual(['HOLDOUT']);
  });
  it('records the decision with id, claim and proven rate', () => {
    const d = gate(gf({}), lic('AUTONOMOUS'), PROVEN);
    expect(d.id).toMatch(/^gd-[0-9a-f]{16}$/);
    expect(d.forecastId).toBe('fc-test-1');
    expect(d.claimConfidence).toBe(0.7);
    expect(d.provenHitRate).toBe(0.7);
    expect(Number.isNaN(Date.parse(d.createdAt))).toBe(false);
  });
  it('gives the same id for the same decision inputs (content-addressed)', () => {
    const a = gate(gf({}), lic('AUTONOMOUS'), PROVEN);
    const b = gate(gf({}), lic('AUTONOMOUS'), PROVEN);
    expect(a.id).toBe(b.id);
    expect(a.decision).toBe(b.decision);
    // Different proven record -> different decision record id.
    expect(gate(gf({}), lic('AUTONOMOUS'), { ...PROVEN, wilsonLow: 0.5 }).id).not.toBe(a.id);
  });
  it('rejects invalid inputs', () => {
    expect(() => gate({ ...gf({}), fieldEmpty: 'yes' }, lic('AUTONOMOUS'), PROVEN)).toThrow();
    expect(() => gate(gf({ confidence: 1.5 }), lic('AUTONOMOUS'), PROVEN)).toThrow();
    expect(() => gate(gf({}), lic('AUTONOMOUS'), {})).toThrow();
    expect(() => gate(gf({}), { ...lic('AUTONOMOUS'), level: 'GOD' } as unknown as License, PROVEN)).toThrow();
  });
});

// R-P1-1 (freeze v2): lastDemotionAt + reason stored on License, status
// computed via licenseStatus, 14-day cooldown enforced inside
// evaluateLicense. Tests T-01–T-18b, T-22, T-23 (proposal §6). T-19/T-19b/
// T-20 live in tests/license-writer.test.ts; T-21 is the full `npm run ci`
// gate itself (no test to write — the suite must stay green).

describe('R-P1-1 lastDemotionAt / reason / licenseStatus', () => {
  const T = new Date('2026-12-01T00:00:00.000Z'); // fixed demotion instant

  function runAt(current: License, resolved: ResolvedForecast[], now: Date): License {
    return evaluateLicense({ current, resolved, policy: defaultPolicy, now });
  }

  // Demotion fixture (same shape as the P1 demotion test): 10 early hits
  // @0.8, then 5 hits + 5 misses @0.9. Last 10: 5/5 @0.9 -> meanBrier
  // 0.41 >= ref10 0.25, r10 0.5 in (0.05, 0.95).
  function demotionRows(): ResolvedForecast[] {
    const rows: ResolvedForecast[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push({ ...mk(i, true, 0.8, 5), resolvedAt: '2026-11-29T10:00:00.000Z' });
    }
    for (let i = 10; i < 15; i++) rows.push(mk(i, true, 0.9, 5));
    for (let i = 15; i < 20; i++) rows.push(mk(i, false, 0.9, 5));
    return rows;
  }

  // T-10b fixture: triggers the demotion branch AND would pass
  // passesAutonomous on the full set. First 10: hits @0.95 (naive
  // misses); last 10: 6 hits / 4 misses @0.5 (r10 0.6, meanBrier10 0.25
  // >= ref10 0.24). Full set: hitRate 0.8, BSS 0.2109375, wilsonLow
  // 0.622203 vs naive 0.3 + 0.05, nLive 20 — verified by scratch run.
  function demotionAndPromotableRows(): ResolvedForecast[] {
    const rows: ResolvedForecast[] = [];
    for (let i = 0; i < 10; i++) rows.push(mk(i, true, 0.95, 1));
    for (let i = 10; i < 16; i++) rows.push(mk(i, true, 0.5, 5));
    for (let i = 16; i < 20; i++) rows.push(mk(i, false, 0.5, 5));
    return rows;
  }

  it('T-01 demotion sets lastDemotionAt to now', () => {
    const out = runAt(lic('AUTONOMOUS'), demotionRows(), T);
    expect(out.level).toBe('ASSISTED');
    expect(out.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
    expect(out.reason).toBe('DEMOTION_BRIER');
  });

  it('T-02 demotion overwrites a stale lastDemotionAt', () => {
    const current = { ...lic('AUTONOMOUS'), lastDemotionAt: '2026-01-01T00:00:00.000Z' };
    const out = runAt(current, demotionRows(), T);
    expect(out.level).toBe('ASSISTED');
    expect(out.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('T-03 demotion from ASSISTED sets lastDemotionAt', () => {
    const out = runAt(lic('ASSISTED'), demotionRows(), T);
    expect(out.level).toBe('SHADOW');
    expect(out.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('T-04 promotion preserves an existing lastDemotionAt', () => {
    const current = { ...lic('SHADOW'), lastDemotionAt: '2026-01-01T00:00:00.000Z' };
    const out = runAt(current, fixtureA(), NOW);
    expect(out.level).toBe('ASSISTED');
    expect(out.lastDemotionAt).toBe('2026-01-01T00:00:00.000Z');
    expect(out.reason).toBe('PROMOTION_ASSISTED');
  });

  it('T-05 promotion with undefined lastDemotionAt stays undefined', () => {
    const out = runAt(lic('SHADOW'), fixtureA(), NOW);
    expect(out.level).toBe('ASSISTED');
    expect(out.lastDemotionAt).toBeUndefined();
  });

  it('T-06 cooldown blocks promotion at T+13d', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-01T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-14T00:00:00.000Z'));
    expect(out.level).toBe('ASSISTED');
    expect(out.reason).toBe('COOLDOWN_14D');
    expect(out.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('T-07 cooldown boundary T+14d minus 1ms blocks', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-01T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-14T23:59:59.999Z'));
    expect(out.level).toBe('ASSISTED');
    expect(out.reason).toBe('COOLDOWN_14D');
  });

  it('T-08 cooldown boundary T+14d exactly allows', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-01T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-15T00:00:00.000Z'));
    expect(out.level).toBe('AUTONOMOUS');
    expect(out.reason).toBe('PROMOTION_AUTONOMOUS');
  });

  it('T-09 cooldown expired T+15d allows', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-01T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-16T00:00:00.000Z'));
    expect(out.level).toBe('AUTONOMOUS');
    expect(out.reason).toBe('PROMOTION_AUTONOMOUS');
  });

  it('T-10 cooldown uses the LATEST demotion only', () => {
    // 14d after the FIRST demotion (1 Dec) but 9d after the second (20 Dec).
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-20T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-29T00:00:00.000Z'));
    expect(out.level).toBe('ASSISTED');
    expect(out.reason).toBe('COOLDOWN_14D');
  });

  it('T-10b a demoting call does not also promote', () => {
    const rows = demotionAndPromotableRows();
    // Setup guard: the full set WOULD pass the AUTONOMOUS gate.
    const ev = computeEvidence(rows, defaultPolicy);
    expect(ev.nLive).toBeGreaterThanOrEqual(15);
    expect(ev.wilsonLow).toBeGreaterThanOrEqual((ev.naiveHitRate as number) + 0.05);
    expect(ev.bss as number).toBeGreaterThanOrEqual(0.05);
    // And the demotion predicate itself holds on the last 10 rows (the
    // latest resolvedAt; rows are built in ascending resolvedAt order, as
    // evaluateLicense sorts them): 6 hits / 4 misses @0.5 -> r10 0.6,
    // meanBrier10 0.25 >= ref10 0.24 (Lebrel R-P1-1 review F3).
    const last10 = rows.slice(-10);
    const r10 = last10.filter((f) => f.hit).length / last10.length;
    const meanBrier10 = last10.reduce((sum, f) => sum + f.brier, 0) / last10.length;
    expect(r10).toBeCloseTo(0.6, 10);
    expect(meanBrier10).toBeCloseTo(0.25, 10);
    expect(meanBrier10).toBeGreaterThanOrEqual(r10 * (1 - r10));
    const out = runAt(lic('AUTONOMOUS'), rows, T);
    expect(out.level).toBe('ASSISTED'); // demoted, NOT promoted
    expect(out.lastDemotionAt).toBe('2026-12-01T00:00:00.000Z');
    expect(out.reason).toBe('DEMOTION_BRIER');
  });

  it('T-11 undefined lastDemotionAt allows promotion (legacy path)', () => {
    const out = runAt(lic('ASSISTED'), fixtureB(), NOW);
    expect(out.level).toBe('AUTONOMOUS');
  });

  it('T-12 null lastDemotionAt throws', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: null } as unknown as License;
    expect(() => runAt(current, fixtureB(), NOW)).toThrow(/lastDemotionAt/);
  });

  it('T-13 invalid lastDemotionAt string throws', () => {
    for (const bad of ['not-a-date', '']) {
      const current = { ...lic('ASSISTED'), lastDemotionAt: bad };
      expect(() => runAt(current, fixtureB(), NOW)).toThrow(/lastDemotionAt/);
    }
  });

  it('T-14 future lastDemotionAt blocks promotion', () => {
    // Demotion timestamp 1d AFTER now (clock skew or bug): the arithmetic
    // yields a negative difference, < 14d, so promotion is blocked.
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-02T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-01T00:00:00.000Z'));
    expect(out.level).toBe('ASSISTED');
    expect(out.reason).toBe('COOLDOWN_14D');
  });

  it('T-15 status NOT_ENOUGH_EVIDENCE for SHADOW below minimum', () => {
    const out = run(lic('SHADOW'), fixtureA().slice(0, 5));
    expect(out.level).toBe('SHADOW');
    expect(out.n).toBe(5);
    expect(out.reason).toBe('need 15 more');
    expect(licenseStatus(out, defaultPolicy)).toBe('NOT_ENOUGH_EVIDENCE');
    expect(licenseStatus({ ...lic('SHADOW'), n: 5 }, defaultPolicy)).toBe('NOT_ENOUGH_EVIDENCE');
  });

  it('T-16 status OK when evidence sufficient (computed, never stored)', () => {
    const out = run(lic('SHADOW'), fixtureA());
    expect(out.level).toBe('ASSISTED');
    expect(licenseStatus(out, defaultPolicy)).toBe('OK');
    expect('status' in out).toBe(false); // status is computed only, never stored
  });

  it('T-17 status for ASSISTED below minimum (D-OPEN-1 (ii))', () => {
    expect(licenseStatus({ ...lic('ASSISTED'), n: 10, nLive: 10 }, defaultPolicy)).toBe(
      'NOT_ENOUGH_EVIDENCE',
    );
    expect(licenseStatus({ ...lic('ASSISTED'), n: 25, nLive: 20 }, defaultPolicy)).toBe('OK');
  });

  it('T-17 status for AUTONOMOUS below live minimum (D-OPEN-1 (ii))', () => {
    expect(licenseStatus({ ...lic('AUTONOMOUS'), n: 25, nLive: 10 }, defaultPolicy)).toBe(
      'NOT_ENOUGH_EVIDENCE',
    );
    expect(licenseStatus({ ...lic('AUTONOMOUS'), n: 25, nLive: 20 }, defaultPolicy)).toBe('OK');
    // (ii) checks nLive only for AUTONOMOUS: n = 16 with nLive = 16 is OK,
    // where option (iii) (minForAssisted on n) would report NEE.
    expect(licenseStatus({ ...lic('AUTONOMOUS'), n: 16, nLive: 16 }, defaultPolicy)).toBe('OK');
  });

  it('T-18 demotion reason is DEMOTION_BRIER', () => {
    expect(runAt(lic('AUTONOMOUS'), demotionRows(), T).reason).toBe('DEMOTION_BRIER');
  });

  it('T-18 promotion SHADOW->ASSISTED reason is PROMOTION_ASSISTED', () => {
    expect(run(lic('SHADOW'), fixtureA()).reason).toBe('PROMOTION_ASSISTED');
  });

  it('T-18 promotion ASSISTED->AUTONOMOUS reason is PROMOTION_AUTONOMOUS', () => {
    expect(run(lic('ASSISTED'), fixtureB()).reason).toBe('PROMOTION_AUTONOMOUS');
  });

  it('T-18 evidence-hold reason is NO_CHANGE', () => {
    // SHADOW, nTotal 20 but BSS < 0 (confidence 0.8): hold, not NEE.
    const a2 = fixtureA().map((f) => ({
      ...f,
      confidence: 0.8,
      brier: (0.8 - (f.hit ? 1 : 0)) ** 2,
    }));
    const out = run(lic('SHADOW'), a2);
    expect(out.level).toBe('SHADOW');
    expect(out.reason).toBe('NO_CHANGE');
  });

  it('T-18 cooldown-hold reason is COOLDOWN_14D, distinct from NO_CHANGE', () => {
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-12-01T00:00:00.000Z' };
    const out = runAt(current, fixtureB(), new Date('2026-12-14T00:00:00.000Z'));
    expect(out.level).toBe('ASSISTED');
    expect(out.reason).toBe('COOLDOWN_14D');
    expect(out.reason).not.toBe('NO_CHANGE');
  });

  it('T-18 NEE reason is the deficit (need N more)', () => {
    expect(run(lic('SHADOW'), fixtureA().slice(0, 5)).reason).toBe('need 15 more');
    expect(run(lic('SHADOW'), []).reason).toBe('need 20 more');
  });

  it('T-18b reason distinguishes branches nextLicense cannot', () => {
    // (a) SHADOW, nTotal 5 -> NEE; (b) SHADOW, nTotal 25 but failing
    // passesAssisted -> hold. Same level out, different reasons.
    const a = run(lic('SHADOW'), fixtureA().slice(0, 5));
    const bRows = [
      ...fixtureA().map((f) => ({
        ...f,
        confidence: 0.8,
        brier: (0.8 - (f.hit ? 1 : 0)) ** 2,
      })),
      ...Array.from({ length: 5 }, (_, i) => mk(100 + i, false, 0.8, 5)),
    ];
    const b = run(lic('SHADOW'), bRows);
    expect(a.level).toBe('SHADOW');
    expect(b.level).toBe('SHADOW');
    expect(b.n).toBe(25);
    expect(a.reason).toBe('need 15 more');
    expect(b.reason).toBe('NO_CHANGE');
    expect(a.reason).not.toBe(b.reason);
  });

  it('T-22 fixture A golden is unchanged by the R-P1-1 fields', () => {
    const out = run(lic('SHADOW'), fixtureA());
    expect(out.level).toBe('ASSISTED');
    expect(out.n).toBe(20);
    expect(out.nLive).toBe(20);
    expect(out.hitRate).toBeCloseTo(0.85, 10);
    expect(out.wilsonLow).toBeCloseTo(0.678762, 5);
    expect(out.brier).toBeCloseTo(0.1275, 10);
    expect(out.bss).toBeCloseTo(0, 10);
    expect(out.naiveHit).toBeCloseTo(0.55, 10);
    expect(out.lastDemotionAt).toBeUndefined();
    expect(out.reason).toBe('PROMOTION_ASSISTED');
  });

  it('T-22 fixture B golden is unchanged by the R-P1-1 fields', () => {
    const out = run(lic('ASSISTED'), fixtureB());
    expect(out.level).toBe('AUTONOMOUS');
    expect(out.n).toBe(20);
    expect(out.nLive).toBe(20);
    expect(out.hitRate).toBeCloseTo(0.9, 10);
    expect(out.wilsonLow).toBeCloseTo(0.738933, 5);
    expect(out.brier).toBeCloseTo(0.02725, 10);
    expect(out.bss).toBeCloseTo(0.697222, 5);
    expect(out.naiveHit).toBeCloseTo(0.5, 10);
    expect(out.lastDemotionAt).toBeUndefined();
    expect(out.reason).toBe('PROMOTION_AUTONOMOUS');
  });

  it('T-23 narrowPolicy rejects bad noDemotionDaysForAutonomous', () => {
    const variants: Array<[string, unknown]> = [
      ['0', 0],
      ['negative', -1],
      ['non-integer', 14.5],
      ['non-number', '14'],
    ];
    for (const [label, value] of variants) {
      const policy = {
        ...defaultPolicy,
        evidence: { ...defaultPolicy.evidence, noDemotionDaysForAutonomous: value },
      };
      expect(
        () => evaluateLicense({ current: lic('SHADOW'), resolved: [], policy, now: NOW }),
        label,
      ).toThrow(/noDemotionDaysForAutonomous/);
    }
    // Missing entirely: also throws.
    const missingEvidence = { ...defaultPolicy.evidence } as unknown as Record<string, unknown>;
    delete missingEvidence.noDemotionDaysForAutonomous;
    expect(() =>
      evaluateLicense({
        current: lic('SHADOW'),
        resolved: [],
        policy: { ...defaultPolicy, evidence: missingEvidence },
        now: NOW,
      }),
    ).toThrow(/noDemotionDaysForAutonomous/);
    // Positive control: a valid value is accepted AND used (7-day window:
    // a demotion 8 days ago no longer blocks).
    const shortWindow = {
      ...defaultPolicy,
      evidence: { ...defaultPolicy.evidence, noDemotionDaysForAutonomous: 7 },
    };
    const current = { ...lic('ASSISTED'), lastDemotionAt: '2026-11-22T00:00:00.000Z' };
    const out = evaluateLicense({
      current,
      resolved: fixtureB(),
      policy: shortWindow,
      now: new Date('2026-11-30T00:00:00.000Z'),
    });
    expect(out.level).toBe('AUTONOMOUS');
  });

  it('rejects a non-string reason on the current license (R-P1-1 narrowing)', () => {
    const bad = { ...lic('SHADOW'), reason: 42 } as unknown as License;
    expect(() => run(bad, [])).toThrow(/reason/);
  });
});
