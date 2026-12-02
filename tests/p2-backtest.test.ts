// P2 Wave 3 tests (plan §2f) — T-57–T-60.
// The runner and the fixture source are pure (no @forge/* imports), so
// these tests need no KVS fake: the runner writes into a Map-backed
// `save`, the fixture is read from disk with node:fs.
//
// Goldens in T-58 were produced by running the runner over the fixture
// once (scratch run, 1 Dec 2026) and verified by hand against the kNN
// mechanics: SAMPLE-3 predicts 5 vs final 8 — a HIT by the Fibonacci
// rule (adjacent, tol 1); SAMPLE-3x is a confident miss (0.99, brier
// 0.9801); SAMPLE-3z/SAMPLE-5 sit at 0.6 confidence (TF-IDF norms rank
// short docs above longer ones on the shared "Story" term). The leak
// discrimination in T-57 was proven separately: estimating SAMPLE-6
// from its CURRENT (post-edit) fields predicts 13, from the snapshot
// it predicts 5.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadFixtureSource, parseFixtureIssues } from '../src/adapters/datasource/fixtureSource';
import { createJiraDataSource } from '../src/adapters/datasource/jiraSource';
import { cutoffForIssue, runBacktest } from '../src/core/backtest/runner';
import { snapshot } from '../src/core/backtest/snapshot';
import { computeEvidence, evaluateLicense, type ResolvedForecast } from '../src/core/licensing/evaluate';
import { defaultPolicy } from '../src/config/policy.default';
import type { ForecastRow } from '../src/adapters/storage/ledger';
import type { License } from '../src/core/domain/types';
import type { HistoricalIssue } from '../src/adapters/datasource/types';

vi.mock('../src/adapters/jira/client', () => ({
  getIssue: async (issueKey: string) => ({
    id: '10001',
    key: issueKey,
    fields: {
      summary: 'Fix login button alignment',
      description: 'alpha bravo login button',
      issuetype: { name: 'Story' },
      status: { statusCategory: { key: 'Done' } },
      created: '2026-11-01T09:00:00.000Z',
      resolutiondate: '2026-11-03T10:00:00.000Z',
      customfield_10016: 5,
    },
  }),
  getChangelog: async () => ({
    values: [
      {
        id: '1',
        created: '2026-11-01T09:05:00.000Z',
        items: [
          {
            field: 'Story Points',
            fieldId: 'customfield_10016',
            fromString: null,
            toString: '5',
          },
        ],
      },
    ],
  }),
  listFields: async () => ({ values: [] }),
  searchIssuesJql: async () => ({
    issues: [{ key: 'TEST-1', fields: { customfield_10016: 5 } }],
    total: 1,
  }),
}));

const FIXTURE_PATH = join(process.cwd(), 'fixtures/sample-project/issues.json');
const README_PATH = join(process.cwd(), 'fixtures/sample-project/README.md');

function loadFixture(): ReturnType<typeof parseFixtureIssues> {
  return parseFixtureIssues(JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as unknown);
}

async function replayFixture(): Promise<Map<string, ForecastRow>> {
  const rows = new Map<string, ForecastRow>();
  const result = await runBacktest({
    source: loadFixtureSource(readFileSync(FIXTURE_PATH, 'utf8')),
    save: async (key, row) => {
      rows.set(key, row);
    },
    agentLabel: 'earned-estimator',
  });
  expect(result).toEqual({
    replayed: 8,
    skipped: 1,
    skippedIssues: [{ key: 'SAMPLE-1', reason: 'NO_HISTORY' }],
  });
  return rows;
}

// Same mapping as resolve.ts `toResolved` (kept local: that helper is
// internal to the trigger flow).
function toResolved(row: ForecastRow): ResolvedForecast {
  const outcome = row.outcome ?? { finalPoints: row.points, hit: false, brier: 0 };
  return {
    issueKey: row.issueKey,
    points: row.points,
    confidence: row.confidence,
    finalPoints: outcome.finalPoints,
    hit: outcome.hit,
    brier: outcome.brier,
    mode: row.mode ?? 'backtest',
    visibility: row.visibility ?? 'HIDDEN',
    naivePoints: row.naivePoints,
    resolvedAt: new Date(row.resolvedAt ?? row.created).toISOString(),
    createdAt: new Date(row.created).toISOString(),
  };
}

describe('backtest leakage (T-57)', () => {
  it('T-57: a post-cutoff description edit is absent from the snapshot and the estimate', async () => {
    const issues = loadFixture();
    const s6 = issues.find((i) => i.key === 'SAMPLE-6');
    expect(s6).toBeDefined();
    const t = cutoffForIssue(s6 as NonNullable<typeof s6>);
    expect(new Date(t).toISOString()).toBe('2026-11-11T09:05:00.000Z');
    // (a) The snapshot itself reverts the edit and drops the
    // post-cutoff comment.
    const snap = snapshot(
      { ...(s6 as NonNullable<typeof s6>).issue, estimateFieldIds: ['customfield_10016'] },
      new Date(t).toISOString(),
    ) as { fields: Record<string, unknown>; comments?: Array<Record<string, unknown>> };
    expect(snap.fields.description).toBe('alpha bravo login session expires too fast');
    expect(snap.comments?.map((c) => c.body)).toEqual(['alpha bravo pre-cutoff note']);
    // (b) The runner therefore predicts 5 (a hit), not 13: estimating
    // the CURRENT (post-edit) fields predicts 13 — proven by a scratch
    // run against the same history, so this test discriminates.
    const rows = await replayFixture();
    const row6 = [...rows.values()].find((r) => r.issueKey === 'SAMPLE-6');
    expect(row6?.points).toBe(5);
    expect(row6?.outcome?.hit).toBe(true);
  });
});

describe('backtest replay goldens (T-58)', () => {
  it('T-58: replay over the labelled fixture matches the goldens, every counted row carries naivePoints, computeEvidence does not throw', async () => {
    const rows = await replayFixture();
    const expected: Record<string, { points: number; confidence: number; hit: boolean; brier: number; naive: number; final: number }> = {
      'SAMPLE-2': { points: 5, confidence: 0.99, hit: true, brier: 0.0001, naive: 5, final: 5 },
      'SAMPLE-3': { points: 5, confidence: 0.99, hit: true, brier: 0.0001, naive: 5, final: 8 },
      'SAMPLE-3x': { points: 5, confidence: 0.99, hit: false, brier: 0.9801, naive: 5, final: 13 },
      'SAMPLE-3y': { points: 8, confidence: 0.99, hit: true, brier: 0.0001, naive: 8, final: 13 },
      'SAMPLE-3z': { points: 5, confidence: 0.6, hit: false, brier: 0.36, naive: 8, final: 13 },
      'SAMPLE-4': { points: 5, confidence: 0.99, hit: true, brier: 0.0001, naive: 5, final: 3 },
      'SAMPLE-5': { points: 5, confidence: 0.6, hit: true, brier: 0.16, naive: 8, final: 5 },
      'SAMPLE-6': { points: 5, confidence: 0.8, hit: true, brier: 0.04, naive: 8, final: 5 },
    };
    expect([...rows.values()].map((r) => r.issueKey).sort()).toEqual(Object.keys(expected).sort());
    for (const row of rows.values()) {
      const gold = expected[row.issueKey];
      expect(row.mode).toBe('backtest');
      expect(row.visibility).toBe('HIDDEN');
      expect(row.status).toBe('RESOLVED');
      expect(row.points).toBe(gold.points);
      expect(row.confidence).toBeCloseTo(gold.confidence, 10);
      expect(row.outcome?.hit).toBe(gold.hit);
      expect(row.outcome?.brier).toBeCloseTo(gold.brier, 10);
      expect(row.outcome?.finalPoints).toBe(gold.final);
      expect(row.naivePoints).toBe(gold.naive);
      expect(typeof row.naivePoints).toBe('number');
    }
    // One row's timestamps pin the cutoff/resolution semantics.
    const row6 = [...rows.values()].find((r) => r.issueKey === 'SAMPLE-6');
    expect(row6?.created).toBe(Date.parse('2026-11-11T09:05:00.000Z'));
    expect(row6?.resolvedAt).toBe(Date.parse('2026-11-12T10:00:00.000Z'));
    // The evidence set built from these rows does not throw: every
    // counted row carries naivePoints (same-set baseline rule).
    const resolved = [...rows.values()].map(toResolved);
    expect(() => computeEvidence(resolved, defaultPolicy)).not.toThrow();
    expect(computeEvidence(resolved, defaultPolicy).nTotal).toBe(8);
  });
});

describe('backtest skip reasons (T-113)', () => {
  it('T-113: each skip path records its reason — NO_FINAL_VALUE, NO_HISTORY, snapshot error message', async () => {
    // Three issues, in resolved order: one with no final value, one
    // with no earlier history, one whose snapshot throws (no fields).
    // GOOD-1 is skipped for NO_HISTORY but still counts as history
    // for BAD-2 (the runner builds history from the raw issue list,
    // not from replayed rows).
    const mkIssue = (
      key: string,
      created: string,
      resolved: string,
      finalPoints: number,
      fields: Record<string, unknown> | undefined,
    ): HistoricalIssue =>
      ({
        key,
        issue: {
          key,
          fields,
          changelog: [
            {
              created: new Date(Date.parse(created) + 5 * 60_000).toISOString(),
              field: 'Story Points',
              fieldId: 'customfield_10016',
              fromString: null,
              toString: String(finalPoints),
            },
          ],
        },
        finalPoints,
        resolvedAtMs: Date.parse(resolved),
        createdMs: Date.parse(created),
        estimateFieldId: 'customfield_10016',
      }) as unknown as HistoricalIssue;
    const goodFields: Record<string, unknown> = {
      summary: 'Fix login button',
      description: 'alpha bravo login',
      issuetype: { name: 'Story' },
      status: { statusCategory: { key: 'Done' } },
      created: '2026-11-01T09:00:00.000Z',
      resolutiondate: '2026-11-01T12:00:00.000Z',
      customfield_10016: 5,
    };
    const result = await runBacktest({
      source: {
        listClosedIssues: async () => [
          mkIssue('NOFINAL', '2026-11-01T09:00:00.000Z', '2026-11-01T10:00:00.000Z', Number.NaN, goodFields),
          mkIssue('GOOD-1', '2026-11-01T09:00:00.000Z', '2026-11-01T12:00:00.000Z', 5, goodFields),
          mkIssue('BAD-2', '2026-11-02T09:00:00.000Z', '2026-11-02T12:00:00.000Z', 5, undefined),
        ],
      },
      save: async () => {},
      agentLabel: 'earned-estimator',
    });
    expect(result).toEqual({
      replayed: 0,
      skipped: 3,
      skippedIssues: [
        { key: 'NOFINAL', reason: 'NO_FINAL_VALUE' },
        { key: 'GOOD-1', reason: 'NO_HISTORY' },
        { key: 'BAD-2', reason: 'snapshot: issue.fields must be an object' },
      ],
    });
  });
});

describe('backtest licensing (T-59)', () => {
  function mkBacktestRow(i: number, hit: boolean): ResolvedForecast {
    return {
      issueKey: `TEST-${i}`,
      points: 5,
      confidence: hit ? 0.95 : 0.5,
      finalPoints: hit ? 5 : 13,
      hit,
      brier: (hit ? 0.95 - 1 : 0.5) ** 2,
      mode: 'backtest',
      visibility: 'HIDDEN',
      naivePoints: hit ? (i < 10 ? 5 : 1) : 5,
      resolvedAt: new Date(Date.parse('2026-11-30T10:00:00.000Z') + i * 60_000).toISOString(),
      createdAt: '2026-11-30T09:00:00.000Z',
    };
  }

  it('T-59: backtest rows never increment nLive — ASSISTED reachable, AUTONOMOUS not reachable from backtest alone', async () => {
    // FixtureB pattern (license-writer.test.ts), mode 'backtest':
    // 18 hits (naive 5 for i<10, naive 1 otherwise), 2 misses.
    const rows: ResolvedForecast[] = [];
    for (let i = 0; i < 20; i++) rows.push(mkBacktestRow(i, i < 18));
    const shadow: License = {
      agentId: 'earned-estimator',
      categoryId: 'story_point_estimation',
      level: 'SHADOW',
      n: 0,
      nLive: 0,
      updatedAt: '2026-11-30T00:00:00.000Z',
    };
    const promoted = evaluateLicense({
      current: shadow,
      resolved: rows,
      policy: defaultPolicy,
      now: new Date('2026-12-01T00:00:00.000Z'),
    });
    expect(promoted.level).toBe('ASSISTED');
    expect(promoted.reason).toBe('PROMOTION_ASSISTED');
    expect(promoted.n).toBe(20);
    expect(promoted.nLive).toBe(0);
    // From ASSISTED, the same backtest-only evidence can never open
    // AUTONOMOUS (minLiveForAutonomous 15, nLive 0).
    const held = evaluateLicense({
      current: promoted,
      resolved: rows,
      policy: defaultPolicy,
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(held.level).toBe('ASSISTED');
    expect(held.reason).toBe('NO_CHANGE');
    expect(held.nLive).toBe(0);
    // And the real runner rows carry the same property: nLive 0 over
    // the 8 fixture rows.
    const fixtureRows = await replayFixture();
    const ev = computeEvidence([...fixtureRows.values()].map(toResolved), defaultPolicy);
    expect(ev.nTotal).toBe(8);
    expect(ev.nLive).toBe(0);
  });
});

describe('fixture SAMPLE labelling (T-60)', () => {
  it('T-60: fixture issues are labelled SAMPLE in file + README, and the loader rejects a row missing the SAMPLE marker', () => {
    const raw = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
      marker?: unknown;
      issues?: Array<{ key?: unknown; marker?: unknown }>;
    };
    expect(raw.marker).toBe('SAMPLE');
    expect(Array.isArray(raw.issues)).toBe(true);
    expect(raw.issues as unknown[]).toHaveLength(9);
    for (const issue of raw.issues ?? []) {
      expect(issue.marker).toBe('SAMPLE');
      expect(issue.key).toMatch(/^SAMPLE-/);
    }
    const readme = readFileSync(README_PATH, 'utf8');
    expect(readme).toContain('SAMPLE');
    expect(readme).toContain('NOT real Jira data');
    // Loader rejects a row missing the marker (no silent mixing).
    const tampered = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
      issues: Array<Record<string, unknown>>;
    };
    delete tampered.issues[0].marker;
    expect(() => parseFixtureIssues(tampered)).toThrow(/missing the SAMPLE marker/);
    // Loader rejects a file missing the top-level marker.
    const noFileMarker = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Record<string, unknown>;
    delete noFileMarker.marker;
    expect(() => parseFixtureIssues(noFileMarker)).toThrow(/missing the SAMPLE marker/);
  });

  it('jiraSource maps a closed issue and flattens its changelog (unnumbered)', async () => {
    const source = createJiraDataSource({
      projectKey: 'TEST',
      issueType: 'Story',
      estimateFieldId: 'customfield_10016',
    });
    const issues = await source.listClosedIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].key).toBe('TEST-1');
    expect(issues[0].finalPoints).toBe(5);
    expect(issues[0].resolvedAtMs).toBe(Date.parse('2026-11-03T10:00:00.000Z'));
    expect(issues[0].createdMs).toBe(Date.parse('2026-11-01T09:00:00.000Z'));
    expect(issues[0].issue.changelog).toEqual([
      {
        field: 'Story Points',
        fieldId: 'customfield_10016',
        fromString: null,
        toString: '5',
        created: '2026-11-01T09:05:00.000Z',
      },
    ]);
  });
});
