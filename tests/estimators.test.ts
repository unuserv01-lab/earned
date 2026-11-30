// Naive-median + kNN estimators — blueprint §3.5 / §8.2.
import { describe, expect, it } from 'vitest';
import { median, naivePredict } from '../src/core/estimators/naiveMedian';
import { createKnnEstimator, type KnnHistoryItem } from '../src/core/estimators/knn';

const SCALE = [1, 2, 3, 5, 8, 13, 21] as const;

describe('median', () => {
  it('returns the middle value for odd counts', () => {
    expect(median([1, 2, 3])).toBe(2);
    expect(median([5])).toBe(5);
  });
  it('averages the two middle values for even counts', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
  it('returns null for an empty set', () => {
    expect(median([])).toBeNull();
  });
});

describe('naivePredict', () => {
  it('predicts the snapped median of history', () => {
    expect(naivePredict([1, 2, 3, 5, 8], SCALE)).toBe(3);
    expect(naivePredict([1, 1, 2], SCALE)).toBe(1);
    expect(naivePredict([8, 13, 21], SCALE)).toBe(13);
    expect(naivePredict([2, 3], SCALE)).toBe(3); // median 2.5 snaps to 3
  });
  it('throws on empty history', () => {
    expect(() => naivePredict([], SCALE)).toThrow();
  });
});

const HISTORY: KnnHistoryItem[] = [
  { key: 'L1', text: 'login page crashes on submit button', finalPoints: 3 },
  { key: 'L2', text: 'login form error password reset fails', finalPoints: 3 },
  { key: 'L3', text: 'login session expires immediately', finalPoints: 3 },
  { key: 'D1', text: 'database migration runs slow locks tables', finalPoints: 8 },
  { key: 'D2', text: 'database index missing slow query timeout', finalPoints: 8 },
  { key: 'B1', text: 'button color wrong on settings page', finalPoints: 1 },
  { key: 'B2', text: 'change header text colour homepage', finalPoints: 1 },
];

describe('createKnnEstimator', () => {
  it('predicts from the nearest neighbours (login query, k=5)', async () => {
    const knn = createKnnEstimator(HISTORY);
    const out = await knn.estimate({ fields: { summary: 'login page submit error' } });
    // Neighbours: L1, L2, L3 (3s) + B1, B2 (1s, sim 0, key order) -> median 3.
    // Within ±1 step of 3: the three 3s only -> confidence 3/5 = 0.6.
    expect(out.points).toBe(3);
    expect(out.confidence).toBeCloseTo(0.6, 10);
  });
  it('predicts from the nearest neighbours (database query, k=2)', async () => {
    const knn = createKnnEstimator(HISTORY, { k: 2 });
    const out = await knn.estimate({ fields: { summary: 'database migration slow' } });
    expect(out.points).toBe(8);
    expect(out.confidence).toBe(0.99); // unanimous neighbours, clamped from 1.0
  });
  it('ranks neighbours by TF-IDF cosine (k=3 mixes login + button issues)', async () => {
    const knn = createKnnEstimator(HISTORY, { k: 3 });
    const out = await knn.estimate({ fields: { summary: 'login page submit error' } });
    // Top 3 are L1, L2 (3s) and B1 (1): 'page' is rarer than 'login', so
    // B1's single shared term outranks L3's single shared 'login'.
    // Median of [3, 3, 1] is 3; within ±1 step: the two 3s only -> 2/3.
    expect(out.points).toBe(3);
    expect(out.confidence).toBeCloseTo(2 / 3, 10);
  });
  it('accepts a plain string snapshot', async () => {
    const knn = createKnnEstimator(HISTORY, { k: 2 });
    const out = await knn.estimate('database migration slow');
    expect(out.points).toBe(8);
  });
  it('is deterministic for the same query', async () => {
    const knn = createKnnEstimator(HISTORY);
    const a = await knn.estimate({ fields: { summary: 'login page submit error' } });
    const b = await knn.estimate({ fields: { summary: 'login page submit error' } });
    expect(a).toEqual(b);
  });
  it('falls back to the global median at floor confidence when nothing matches', async () => {
    const knn = createKnnEstimator(HISTORY);
    // No shared terms with any history item: neighbours would be arbitrary
    // (key order) and their confidence spurious. Global median of
    // [1,1,3,3,3,8,8] is 3; confidence is the honest floor 0.01.
    const out = await knn.estimate({ fields: { summary: 'quantum entanglement photon' } });
    expect(out.points).toBe(3);
    expect(out.confidence).toBe(0.01);
  });
  it('rejects empty history, bad k and textless snapshots', async () => {
    expect(() => createKnnEstimator([])).toThrow();
    expect(() => createKnnEstimator(HISTORY, { k: 0 })).toThrow();
    const knn = createKnnEstimator(HISTORY);
    await expect(knn.estimate({ fields: {} })).rejects.toThrow(/no text/);
    await expect(knn.estimate(42)).rejects.toThrow();
  });
});
