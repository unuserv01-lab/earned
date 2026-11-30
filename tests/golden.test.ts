// Golden tests — blueprint §14. Values computed by hand, verified with node.
import { describe, expect, it } from 'vitest';
import { brier, bss } from '../src/core/scoring/brier';
import { wilsonLower } from '../src/core/scoring/wilson';

describe('brier', () => {
  it('golden values', () => {
    expect(brier(0.8, 1)).toBeCloseTo(0.04, 10);
    expect(brier(0.55, 1)).toBeCloseTo(0.2025, 10);
    expect(brier(0.7, 1)).toBeCloseTo(0.09, 10);
    expect(brier(0.65, 1)).toBeCloseTo(0.1225, 10);
  });
  it('miss scores high', () => {
    expect(brier(0.9, 0)).toBeCloseTo(0.81, 10);
  });
  it('bss vs constant reference', () => {
    expect(bss(0.04, 0.25)).toBeCloseTo(0.84, 10);
    expect(bss(0.25, 0.25)).toBeCloseTo(0, 10);
  });
});

describe('wilsonLower', () => {
  it('golden value (hand-verified with node)', () => {
    expect(wilsonLower(0.7, 20, 1.64)).toBeCloseTo(0.516745, 5);
  });
  it('no evidence returns 0', () => {
    expect(wilsonLower(0.7, 0)).toBe(0);
  });
  it('is below the observed rate', () => {
    expect(wilsonLower(0.8, 50)).toBeLessThan(0.8);
  });
  it('rejects invalid inputs (review finding: no silent garbage bounds)', () => {
    expect(() => wilsonLower(1.5, 20)).toThrow(/phat/);
    expect(() => wilsonLower(-0.1, 20)).toThrow(/phat/);
    expect(() => wilsonLower(0.7, 20, 0)).toThrow(/z/);
    expect(() => wilsonLower(0.7, 20, -1.64)).toThrow(/z/);
    expect(() => wilsonLower(0.7, Number.NaN)).toThrow(/n/);
  });
});
