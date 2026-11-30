// ECE + Spearman — blueprint §3.4 / §3.7. Values computed by hand.
import { describe, expect, it } from 'vitest';
import { ece } from '../src/core/scoring/calibration';
import { spearman } from '../src/core/scoring/spearman';

describe('ece', () => {
  it('returns null for an empty set', () => {
    expect(ece([])).toBeNull();
  });
  it('is 0 for perfect calibration', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ confidence: 0.8, hit: i < 8 }));
    expect(ece(items)).toBeCloseTo(0, 10);
  });
  it('measures miscalibration in one bin', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ confidence: 0.8, hit: i < 5 }));
    expect(ece(items)).toBeCloseTo(0.3, 10); // |0.5 - 0.8|
  });
  it('weights bins by size', () => {
    const items = [
      ...Array.from({ length: 5 }, () => ({ confidence: 0.9, hit: true })),
      ...Array.from({ length: 5 }, () => ({ confidence: 0.6, hit: false })),
    ];
    // bin 0.9: |1 - 0.9| * 0.5 = 0.05; bin 0.6: |0 - 0.6| * 0.5 = 0.30
    expect(ece(items)).toBeCloseTo(0.35, 10);
  });
  it('puts confidence 1.0 in the last bin', () => {
    expect(ece([{ confidence: 1, hit: true }])).toBeCloseTo(0, 10);
  });
  it('rejects confidence outside [0, 1]', () => {
    expect(() => ece([{ confidence: 1.2, hit: true }])).toThrow();
    expect(() => ece([{ confidence: -0.1, hit: true }])).toThrow();
  });
});

describe('spearman', () => {
  it('is 1 for perfectly increasing ranks', () => {
    expect(spearman([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 10);
  });
  it('is -1 for perfectly decreasing ranks', () => {
    expect(spearman([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1, 10);
  });
  it('golden: [1,2,3] vs [1,3,2] is 0.5 (hand-verified)', () => {
    expect(spearman([1, 2, 3], [1, 3, 2])).toBeCloseTo(0.5, 10);
  });
  it('averages tied ranks', () => {
    // ranks x = [1.5, 1.5, 3]; Pearson = 1.5 / sqrt(3) ≈ 0.8660254
    expect(spearman([1, 1, 2], [1, 2, 3])).toBeCloseTo(0.8660254, 6);
  });
  it('returns null for constant input or n < 2', () => {
    expect(spearman([5, 5, 5], [1, 2, 3])).toBeNull();
    expect(spearman([1, 2, 3], [7, 7, 7])).toBeNull();
    expect(spearman([1], [1])).toBeNull();
  });
  it('rejects mismatched lengths', () => {
    expect(() => spearman([1, 2], [1])).toThrow();
  });
});
