// Contract hash + lockContract — blueprint §3.3 / §7, decision D-P1-1.
// The hash must be STABLE: same definitional body -> same hash, whatever
// the lock time or the key order of the input object.
import { describe, expect, it } from 'vitest';
import { canonicalJson, contractHash, sha256Hex } from '../src/core/contract/hash';
import { lockContract } from '../src/core/contract/lock';

const CFG = {
  forecastId: 'fc_earned-estimator_TEST-1_1796051261965',
  scale: [1, 2, 3, 5, 8, 13, 21],
  tolerance: 1,
} as const;

describe('canonicalJson', () => {
  it('sorts keys recursively', () => {
    expect(canonicalJson({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
  });
  it('is order-independent for arrays of primitives', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });
  it('rejects unsupported values', () => {
    expect(() => canonicalJson(undefined)).toThrow();
    expect(() => canonicalJson(() => 1)).toThrow();
  });
});

describe('sha256Hex', () => {
  it('matches the well-known empty/abc vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('contractHash', () => {
  it('is independent of key order', () => {
    expect(contractHash({ a: 1, b: 2 })).toBe(contractHash({ b: 2, a: 1 }));
  });
});

describe('lockContract', () => {
  it('returns the frozen OutcomeContract shape with defaults applied', () => {
    const now = new Date('2026-11-30T16:00:00.000Z');
    const c = lockContract(CFG, now);
    expect(c.forecastId).toBe(CFG.forecastId);
    expect(c.categoryId).toBe('story_point_estimation');
    expect(c.scale).toEqual([1, 2, 3, 5, 8, 13, 21]);
    expect(c.tolerance).toBe(1);
    expect(c.createdAt).toBe('2026-11-30T16:00:00.000Z');
    expect(c.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('hash is STABLE across lock times (the F1 fix)', () => {
    const a = lockContract(CFG, new Date('2026-11-30T16:00:00.000Z'));
    const b = lockContract(CFG, new Date('2026-12-01T09:30:00.000Z'));
    expect(a.hash).toBe(b.hash);
    expect(a.createdAt).not.toBe(b.createdAt);
  });
  it('hash changes when the definition changes', () => {
    const now = new Date('2026-11-30T16:00:00.000Z');
    const base = lockContract(CFG, now).hash;
    expect(lockContract({ ...CFG, tolerance: 0 }, now).hash).not.toBe(base);
    expect(lockContract({ ...CFG, version: 2 }, now).hash).not.toBe(base);
    expect(lockContract({ ...CFG, scale: [1, 2, 3, 5, 8, 13] }, now).hash).not.toBe(base);
  });
  it('hash is independent of key order in cfg', () => {
    const now = new Date('2026-11-30T16:00:00.000Z');
    const a = lockContract(CFG, now).hash;
    const reordered = { tolerance: 1, scale: [1, 2, 3, 5, 8, 13, 21], forecastId: CFG.forecastId };
    expect(lockContract(reordered, now).hash).toBe(a);
  });
  it('does not alias the input scale array', () => {
    const scale = [1, 2, 3, 5, 8, 13, 21];
    const c = lockContract({ forecastId: 'fc-x', scale, tolerance: 1 }, new Date());
    scale.push(34);
    expect(c.scale).toEqual([1, 2, 3, 5, 8, 13, 21]);
  });
  it('rejects invalid configs', () => {
    const now = new Date();
    expect(() => lockContract(null, now)).toThrow(/cfg must be an object/);
    expect(() => lockContract({ scale: [1, 2], tolerance: 1 }, now)).toThrow(/forecastId/);
    expect(() => lockContract({ forecastId: 'x', scale: [], tolerance: 1 }, now)).toThrow(/scale/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 0], tolerance: 1 }, now)).toThrow(/scale/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: -1 }, now)).toThrow(/tolerance/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1.5 }, now)).toThrow(/tolerance/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, version: 0 }, now)).toThrow(/version/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, ttlDays: 0 }, now)).toThrow(/ttlDays/);
    // String fields entering the hashed body are type-checked (review
    // finding): resolution: 42 would otherwise be silently hashed.
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, resolution: 42 }, now)).toThrow(/resolution/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, finalValueSource: 42 }, now)).toThrow(/finalValueSource/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, categoryId: '' }, now)).toThrow(/categoryId/);
    expect(() => lockContract({ forecastId: 'x', scale: [1, 2], tolerance: 1, requireEmptyFieldAtLock: 'yes' }, now)).toThrow(/requireEmptyFieldAtLock/);
  });
});
