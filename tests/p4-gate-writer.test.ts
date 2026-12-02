// P4a tests — gate-decision writer in actionPropose (T-97–T-103).
// The @forge/kvs adapter is exercised against an in-memory fake,
// DUPLICATED from tests/p2-ledger.test.ts (vi.mock factories cannot
// share) — same surface, same deep-copy-on-set semantics.
// The Jira client is stateful here (unlike the P2 files): the fake
// records setIssueField calls and mutates the issue's fields, so the
// write-confirm re-read sees the written value; it can also fail
// writes on demand and simulate a human filling the field between
// propose time and write time.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actionPropose } from '../src/handlers/actions';
import { getForecast } from '../src/adapters/storage/ledger';
import { KvsLicenseStore } from '../src/adapters/storage/kvsLicenseStore';
import { KvsGateDecisionStore } from '../src/adapters/storage/gateDecisionStore';
import type { License } from '../src/core/domain/types';

const kvsFake = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const stores = new Map<string, Map<string, Row>>();
  const storeFor = (entity: string): Map<string, Row> => {
    let s = stores.get(entity);
    if (!s) {
      s = new Map();
      stores.set(entity, s);
    }
    return s;
  };
  const indexes: Record<string, Record<string, { partition: string[]; range: string }>> = {
    forecast: {
      'by-agent': { partition: ['agentLabel'], range: 'created' },
      'by-issue': { partition: ['issueKey'], range: 'created' },
    },
    smoke: { 'by-kind': { partition: ['kind'], range: 'created' } },
    'license-event': { 'by-agent': { partition: ['agentId'], range: 'createdAt' } },
    'gate-decision': {
      'by-forecast': { partition: ['forecastId'], range: 'createdAt' },
      // KvsGateDecisionStore.listDecisions queries 'by-decision' once
      // per decision value; without this index def the fake returns
      // every row for every value (4x duplicates).
      'by-decision': { partition: ['decision'], range: 'createdAt' },
    },
  };
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  class FakeQueryBuilder {
    private entityName: string;
    private indexName = '';
    private partition: unknown[] = [];
    private whereClause: { condition: string; values: unknown[] } | null = null;
    private sortDir: 'ASC' | 'DESC' = 'ASC';
    private limitN = 100;
    private cursorStr: string | undefined;
    constructor(entityName: string) {
      this.entityName = entityName;
    }
    index(name: string, opts?: { partition?: unknown[] }): this {
      this.indexName = name;
      this.partition = opts?.partition ?? [];
      return this;
    }
    where(condition: { condition: string; values: unknown[] }): this {
      this.whereClause = condition;
      return this;
    }
    sort(dir: 'ASC' | 'DESC'): this {
      this.sortDir = dir;
      return this;
    }
    cursor(c: string): this {
      this.cursorStr = c;
      return this;
    }
    limit(n: number): this {
      this.limitN = n;
      return this;
    }
    async getOne(): Promise<{ key: string; value: Row } | undefined> {
      const { results } = await this.getMany();
      return results[0];
    }
    async getMany(): Promise<{ results: { key: string; value: Row }[]; nextCursor?: string }> {
      const def = indexes[this.entityName]?.[this.indexName];
      let entries = [...storeFor(this.entityName).entries()].map(([key, value]) => ({
        key,
        value: clone(value),
      }));
      if (def !== undefined) {
        entries = entries.filter(({ value }) =>
          def.partition.every((f, i) => value[f] === this.partition[i]),
        );
        const range = def.range;
        if (this.whereClause?.condition === 'GREATER_THAN') {
          const v = this.whereClause.values[0] as number;
          entries = entries.filter(({ value }) => (value[range] as number) > v);
        }
        entries.sort((a, b) => {
          const av = a.value[range] as number | string;
          const bv = b.value[range] as number | string;
          const cmp = av < bv ? -1 : av > bv ? 1 : 0;
          return this.sortDir === 'ASC' ? cmp : -cmp;
        });
      }
      const offset = this.cursorStr === undefined ? 0 : parseInt(this.cursorStr, 10);
      const page = entries.slice(offset, offset + this.limitN);
      const nextOffset = offset + this.limitN;
      return {
        results: page,
        nextCursor: nextOffset < entries.length ? String(nextOffset) : undefined,
      };
    }
  }

  class FakeEntity {
    private name: string;
    constructor(name: string) {
      this.name = name;
    }
    async get(key: string): Promise<Row | undefined> {
      const row = storeFor(this.name).get(key);
      return row === undefined ? undefined : clone(row);
    }
    async set(key: string, value: Row): Promise<void> {
      storeFor(this.name).set(key, clone(value));
    }
    async delete(key: string): Promise<void> {
      storeFor(this.name).delete(key);
    }
    query(): FakeQueryBuilder {
      return new FakeQueryBuilder(this.name);
    }
  }

  const clause =
    (condition: string) =>
    (value: unknown): { condition: string; values: unknown[] } => ({ condition, values: [value] });
  const between = (
    a: unknown,
    b: unknown,
  ): { condition: string; values: unknown[] } => ({ condition: 'BETWEEN', values: [a, b] });
  return {
    reset(): void {
      stores.clear();
    },
    keys(entityName: string): string[] {
      return [...storeFor(entityName).keys()];
    },
    raw(entityName: string, key: string): Row | undefined {
      const row = storeFor(entityName).get(key);
      return row === undefined ? undefined : clone(row);
    },
    module: {
      default: { entity: (name: string) => new FakeEntity(name) },
      Sort: { ASC: 'ASC', DESC: 'DESC' },
      WhereConditions: {
        beginsWith: clause('BEGINS_WITH'),
        between,
        equalTo: clause('EQUAL_TO'),
        greaterThan: clause('GREATER_THAN'),
        greaterThanEqualTo: clause('GREATER_THAN_EQUAL_TO'),
        lessThan: clause('LESS_THAN'),
        lessThanEqualTo: clause('LESS_THAN_EQUAL_TO'),
      },
      FilterConditions: {
        beginsWith: clause('BEGINS_WITH'),
        between,
        contains: clause('CONTAINS'),
        notContains: clause('NOT_CONTAINS'),
        equalTo: clause('EQUAL_TO'),
        notEqualTo: clause('NOT_EQUAL_TO'),
        exists: () => ({ condition: 'EXISTS', values: [true] }),
        notExists: () => ({ condition: 'NOT_EXISTS', values: [true] }),
        greaterThan: clause('GREATER_THAN'),
        greaterThanEqualTo: clause('GREATER_THAN_EQUAL_TO'),
        lessThan: clause('LESS_THAN'),
        lessThanEqualTo: clause('LESS_THAN_EQUAL_TO'),
      },
    },
  };
});

vi.mock('@forge/kvs', () => kvsFake.module);

// Stateful Jira client fake: getIssue reads a mutable per-issue fields
// map, setIssueField records the call and mutates that map (so the
// write-confirm re-read sees the written value). `fillOnReread` makes
// the field appear filled from the second read of that issue — a human
// writing between propose time and write time. `failWrites` makes
// setIssueField throw.
const jiraFake = vi.hoisted(() => {
  const FIELD_ID = 'customfield_10016';
  const fieldsByIssue = new Map<string, Record<string, unknown>>();
  const writes: Array<{ issueKey: string; fieldId: string; value: unknown }> = [];
  const readCounts = new Map<string, number>();
  const fillOnReread = new Set<string>();
  let failWrites = false;
  return {
    FIELD_ID,
    writes,
    fillOnReread,
    setFailWrites(v: boolean): void {
      failWrites = v;
    },
    reset(): void {
      fieldsByIssue.clear();
      writes.length = 0;
      readCounts.clear();
      fillOnReread.clear();
      failWrites = false;
    },
    async getIssue(issueKey: string) {
      const n = (readCounts.get(issueKey) ?? 0) + 1;
      readCounts.set(issueKey, n);
      const fields = { ...(fieldsByIssue.get(issueKey) ?? {}) };
      if (fillOnReread.has(issueKey) && n >= 2 && fields[FIELD_ID] === undefined) {
        fields[FIELD_ID] = 8;
      }
      return { id: '10001', key: issueKey, fields };
    },
    async listFields(): Promise<{ values: Array<{ id: string; name: string }> }> {
      return { values: [{ id: FIELD_ID, name: 'Story Points' }] };
    },
    async setIssueField(issueKey: string, fieldId: string, value: unknown): Promise<void> {
      if (failWrites) throw new Error('simulated Jira write failure');
      writes.push({ issueKey, fieldId, value });
      const fields = fieldsByIssue.get(issueKey) ?? {};
      fields[fieldId] = value;
      fieldsByIssue.set(issueKey, fields);
    },
  };
});

vi.mock('../src/adapters/jira/client', () => ({
  getIssue: jiraFake.getIssue,
  listFields: jiraFake.listFields,
  setIssueField: jiraFake.setIssueField,
}));

const CATEGORY_ID = 'story_point_estimation';
const AGENT = 'earned-estimator';

beforeEach(() => {
  kvsFake.reset();
  jiraFake.reset();
});

async function seedLicense(over: Partial<License> & { level: License['level'] }): Promise<void> {
  await new KvsLicenseStore().saveLicense({
    agentId: AGENT,
    categoryId: CATEGORY_ID,
    n: 0,
    nLive: 0,
    updatedAt: '2026-12-01T00:00:00.000Z',
    reason: 'PROMOTION_ASSISTED',
    ...over,
  });
}

describe('P4a — gate-decision writer (T-97–T-103)', () => {
  it('T-97: SHADOW (no license row) -> RECORDED_SHADOW, HOLD decision saved, no write, forecast HIDDEN', async () => {
    const res = await actionPropose({
      issueKey: 'TEST-99',
      storyPoints: 5,
      confidence: 0.8,
      rationale: 't97',
    });
    expect(res.status).toBe('RECORDED_SHADOW');
    expect(res.licenseLevel).toBe('SHADOW');
    expect(res.reasons).toEqual(['LICENSE_LEVEL']);
    expect(String(res.message)).toContain('Evidence: 0/20.');
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.decision).toBe('HOLD');
    expect(decisions[0]?.reasons).toEqual(['LICENSE_LEVEL']);
    expect(decisions[0]?.forecastId).toBe(res.forecastId);
    expect(decisions[0]?.provenHitRate).toBeUndefined();
    expect(jiraFake.writes).toHaveLength(0);
    const row = await getForecast(String(res.forecastId));
    expect(row?.visibility).toBe('HIDDEN');
    expect(row?.status).toBe('PENDING');
  });

  it('T-98: seeded ASSISTED -> HELD_FOR_APPROVAL, HOLD saved, no write, message keeps 20/20', async () => {
    await seedLicense({ level: 'ASSISTED', n: 20, nLive: 20, hitRate: 0.85, wilsonLow: 0.7 });
    const res = await actionPropose({
      issueKey: 'TEST-99',
      storyPoints: 5,
      confidence: 0.85,
      rationale: 't98',
    });
    expect(res.status).toBe('HELD_FOR_APPROVAL');
    expect(res.licenseLevel).toBe('ASSISTED');
    expect(res.reasons).toEqual(['LICENSE_LEVEL']);
    expect(String(res.message)).toContain('20/20');
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.decision).toBe('HOLD');
    expect(jiraFake.writes).toHaveLength(0);
    const row = await getForecast(String(res.forecastId));
    expect(row?.visibility).toBe('HIDDEN');
  });

  it('T-99: seeded AUTONOMOUS + non-holdout key -> WRITTEN_AUTONOMOUS, ALLOW saved with proven from the row, forecast VISIBLE', async () => {
    await seedLicense({
      level: 'AUTONOMOUS',
      n: 25,
      nLive: 25,
      hitRate: 0.9,
      wilsonLow: 0.7,
      naiveHit: 0.5,
      bss: 0.1,
      reason: 'PROMOTION_AUTONOMOUS',
    });
    const res = await actionPropose({
      issueKey: 'TEST-99',
      storyPoints: 5,
      confidence: 0.8,
      rationale: 't99',
    });
    expect(res.status).toBe('WRITTEN_AUTONOMOUS');
    expect(res.licenseLevel).toBe('AUTONOMOUS');
    expect(res.reasons).toEqual([]);
    expect(jiraFake.writes).toEqual([{ issueKey: 'TEST-99', fieldId: 'customfield_10016', value: 5 }]);
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.decision).toBe('ALLOW');
    expect(decisions[0]?.reasons).toEqual([]);
    expect(decisions[0]?.provenHitRate).toBe(0.9);
    const row = await getForecast(String(res.forecastId));
    expect(row?.visibility).toBe('VISIBLE');
    expect(row?.status).toBe('PENDING');
  });

  it('T-100: AUTONOMOUS + Jira write throws -> WRITE_FAILED, forecast HIDDEN, ALLOW still saved', async () => {
    await seedLicense({
      level: 'AUTONOMOUS',
      n: 25,
      nLive: 25,
      hitRate: 0.9,
      wilsonLow: 0.7,
      reason: 'PROMOTION_AUTONOMOUS',
    });
    jiraFake.setFailWrites(true);
    const res = await actionPropose({
      issueKey: 'TEST-100',
      storyPoints: 5,
      confidence: 0.8,
      rationale: 't100',
    });
    expect(res.status).toBe('WRITE_FAILED');
    expect(res.reasons).toEqual(['WRITE_FAILED']);
    expect(jiraFake.writes).toHaveLength(0);
    const row = await getForecast(String(res.forecastId));
    expect(row?.visibility).toBe('HIDDEN');
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.decision).toBe('ALLOW');
  });

  it('T-101: AUTONOMOUS + field filled between propose and write -> WRITE_FAILED ALREADY_ESTIMATED, setIssueField never called', async () => {
    await seedLicense({
      level: 'AUTONOMOUS',
      n: 25,
      nLive: 25,
      hitRate: 0.9,
      wilsonLow: 0.7,
      reason: 'PROMOTION_AUTONOMOUS',
    });
    jiraFake.fillOnReread.add('TEST-101');
    const res = await actionPropose({
      issueKey: 'TEST-101',
      storyPoints: 5,
      confidence: 0.8,
      rationale: 't101',
    });
    expect(res.status).toBe('WRITE_FAILED');
    expect(res.reasons).toEqual(['ALREADY_ESTIMATED']);
    expect(jiraFake.writes).toHaveLength(0);
    const row = await getForecast(String(res.forecastId));
    expect(row?.visibility).toBe('HIDDEN');
  });

  it('T-102: superseded repeat -> RECORDED_UNSCORED and NO gate decision saved', async () => {
    const first = await actionPropose({
      issueKey: 'TEST-99',
      storyPoints: 5,
      confidence: 0.8,
      rationale: 't102a',
    });
    expect(first.status).toBe('RECORDED_SHADOW');
    const second = await actionPropose({
      issueKey: 'TEST-99',
      storyPoints: 8,
      confidence: 0.7,
      rationale: 't102b',
    });
    expect(second.status).toBe('RECORDED_UNSCORED');
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.forecastId).toBe(first.forecastId);
  });

  it('T-103: corrupt stored license (level BOGUS) -> gate throws, fail-closed: RECORDED_SHADOW, no decision, no write', async () => {
    await new KvsLicenseStore().saveLicense({
      agentId: AGENT,
      categoryId: CATEGORY_ID,
      level: 'BOGUS',
      n: 25,
      nLive: 25,
      updatedAt: '2026-12-01T00:00:00.000Z',
      reason: 'PROMOTION_AUTONOMOUS',
    } as unknown as License);
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.join(' '));
    });
    try {
      const res = await actionPropose({
        issueKey: 'TEST-99',
        storyPoints: 5,
        confidence: 0.8,
        rationale: 't103',
      });
      expect(res.status).toBe('RECORDED_SHADOW');
      expect(res.reasons).toEqual(['LICENSE_LEVEL']);
    } finally {
      spy.mockRestore();
    }
    expect(logs.some((l) => l.includes('gate evaluation failed'))).toBe(true);
    const decisions = await new KvsGateDecisionStore().listDecisions();
    expect(decisions).toHaveLength(0);
    expect(jiraFake.writes).toHaveLength(0);
  });
});
