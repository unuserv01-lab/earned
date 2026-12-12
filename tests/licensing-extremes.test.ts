import { describe, expect, it } from 'vitest';
import { evaluateLicense } from '../src/core/licensing/evaluate';
import type { License, Level } from '../src/core/domain/types';

const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
const rows = (n: number, hit: (i: number) => boolean) =>
  Array.from({ length: n }, (_, i) => ({
    issueKey: `T-${i}`, points: 3, confidence: 0.85, finalPoints: hit(i) ? 3 : 21, hit: hit(i),
    brier: (0.85 - (hit(i) ? 1 : 0)) ** 2, mode: 'live', visibility: 'HIDDEN', naivePoints: 13,
    resolvedAt: at(i), createdAt: at(i),
  }));
const run = (level: Level, resolved: unknown[]) =>
  evaluateLicense({
    current: { agentId: 'a', categoryId: 'c', level, n: 0, nLive: 0, updatedAt: at(0) } as License,
    resolved, policy: undefined, now: new Date(Date.UTC(2026, 1, 1)),
  });

describe('licensing at extreme hit rates', () => {
  it('promotes a perfect record', () => {
    expect(run('SHADOW', rows(30, () => true)).level).toBe('ASSISTED');
  });
  it('demotes when every forecast in the window misses', () => {
    expect(run('AUTONOMOUS', rows(30, (i) => i < 20)).level).toBe('ASSISTED');
  });
  it('never promotes a record that always misses', () => {
    expect(run('SHADOW', rows(30, () => false)).level).toBe('SHADOW');
  });
});
