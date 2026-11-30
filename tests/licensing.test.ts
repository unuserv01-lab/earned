// Licensing engine — blueprint §3.4–§3.6, §7. Goldens are hand-verified
// (see the scratch computation in the build log: wilsonLow(0.85,20) =
// 0.678762, wilsonLow(0.9,20) = 0.738933, BSS values recomputed by hand).
import { describe, expect, it } from 'vitest';
import {
  computeEvidence,
  evaluateLicense,
  gate,
  isHoldout,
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
