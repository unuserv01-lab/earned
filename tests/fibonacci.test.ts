// Fibonacci scale helpers — blueprint §3.1. Goldens computed by hand
// (log-distance to the nearest scale step).
import { describe, expect, it } from 'vitest';
import { idx, isHit, snapToScale } from '../src/core/domain/fibonacci';

const SCALE = [1, 2, 3, 5, 8, 13, 21] as const;

describe('idx', () => {
  it('snaps to the nearest step by log-distance', () => {
    expect(idx(1, SCALE)).toBe(0);
    expect(idx(2, SCALE)).toBe(1);
    expect(idx(3, SCALE)).toBe(2);
    expect(idx(4, SCALE)).toBe(3); // ln4 closer to ln5 than ln3
    expect(idx(5, SCALE)).toBe(3);
    expect(idx(6, SCALE)).toBe(3); // ln6 closer to ln5 than ln8
    expect(idx(10, SCALE)).toBe(4); // ln10 closer to ln8 than ln13
    expect(idx(16, SCALE)).toBe(5); // ln16 closer to ln13 than ln21
    expect(idx(21, SCALE)).toBe(6);
    expect(idx(30, SCALE)).toBe(6);
  });
  it('rejects non-positive and non-finite values', () => {
    expect(() => idx(0, SCALE)).toThrow();
    expect(() => idx(-3, SCALE)).toThrow();
    expect(() => idx(Number.NaN, SCALE)).toThrow();
    expect(() => idx(5, [])).toThrow();
  });
});

describe('snapToScale', () => {
  it('returns the nearest scale value', () => {
    expect(snapToScale(4, SCALE)).toBe(5);
    expect(snapToScale(6, SCALE)).toBe(5);
    expect(snapToScale(10, SCALE)).toBe(8);
    expect(snapToScale(20, SCALE)).toBe(21);
  });
});

describe('isHit', () => {
  it('hit within one step by default', () => {
    expect(isHit(5, 8, SCALE)).toBe(true); // blueprint §3.1 example
    expect(isHit(3, 8, SCALE)).toBe(false); // blueprint §3.1 example (2 steps)
    expect(isHit(3, 5, SCALE)).toBe(true);
    expect(isHit(1, 2, SCALE)).toBe(true);
    expect(isHit(1, 3, SCALE)).toBe(false);
  });
  it('respects an explicit tolerance', () => {
    expect(isHit(5, 8, SCALE, 0)).toBe(false);
    expect(isHit(5, 5, SCALE, 0)).toBe(true);
    expect(isHit(3, 8, SCALE, 2)).toBe(true);
  });
});
