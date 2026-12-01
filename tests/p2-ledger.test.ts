// P2 Wave 1 tests (plan §2a, §2b, §3.1) — T-30–T-38.
// The @forge/kvs adapter is exercised against an in-memory fake (below)
// that implements the same surface the ledger uses: entity get/set,
// indexed query with partition + range sort, where, limit, and the
// cursor pagination from the installed @forge/kvs v1.6.5 types
// (ListResult.nextCursor + builder .cursor()). The fake stores a deep
// copy on set/get, mirroring real KVS serialisation.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lockContract } from '../src/core/contract/lock';
import { actionPropose } from '../src/handlers/actions';
import {
  getContract,
  getForecast,
  listAllForecastsByAgent,
  listForecastsByAgent,
  listForecastsByIssue,
  saveForecast,
  type ForecastRow,
} from '../src/adapters/storage/ledger';
import { KvsLicenseStore } from '../src/adapters/storage/kvsLicenseStore';
import { writeLicenseChange } from '../src/adapters/storage/licenseWriter';
import type { License, LicenseEvent } from '../src/core/domain/types';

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
    'gate-decision': { 'by-forecast': { partition: ['forecastId'], range: 'createdAt' } },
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

// The Jira client is @forge/api-backed; Wave 1 tests stub the ticket read:
// the ticket exists and has no estimate field yet.
vi.mock('../src/adapters/jira/client', () => ({
  getIssue: async (issueKey: string) => ({ id: '10001', key: issueKey, fields: {} }),
  listFields: async () => ({ values: [] }),
}));

const SCALE = [1, 2, 3, 5, 8, 13, 21];

beforeEach(() => {
  kvsFake.reset();
});

describe('P2 Wave 1 — canonical contract (T-30–T-33, T-36)', () => {
  it('T-30 lockContract twice, same config, different now → identical hash, different createdAt', () => {
    const cfg = {
      forecastId: 'fc_a',
      categoryId: 'story_point_estimation',
      version: 1,
      scale: SCALE,
      tolerance: 1,
    };
    const a = lockContract(cfg, new Date('2026-12-01T00:00:00.000Z'));
    const b = lockContract(cfg, new Date('2026-12-02T00:00:00.000Z'));
    expect(a.hash).toBe(b.hash);
    expect(a.createdAt).not.toBe(b.createdAt);
  });

  it('T-31 lockContract with a changed tolerance → different hash', () => {
    const base = {
      forecastId: 'fc_a',
      categoryId: 'story_point_estimation',
      version: 1,
      scale: SCALE,
      tolerance: 1,
    };
    const a = lockContract(base, new Date('2026-12-01T00:00:00.000Z'));
    const b = lockContract({ ...base, tolerance: 2 }, new Date('2026-12-01T00:00:00.000Z'));
    expect(a.hash).not.toBe(b.hash);
  });

  it('T-32 actionPropose stores the canonical contract hash and keeps the S1 log line', async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.join(' '));
    });
    try {
      const res = await actionPropose({
        issueKey: 'TEST-1',
        storyPoints: 5,
        confidence: 0.8,
        rationale: 'test rationale',
      });
      expect(res.status).toBe('RECORDED_SHADOW');
      expect(typeof res.forecastId).toBe('string');
      const rows = await listForecastsByIssue('TEST-1');
      expect(rows).toHaveLength(1);
      const row = rows[0];
      // The hash is time-independent, so recomputing with any `now` must match.
      const expected = lockContract(
        {
          forecastId: res.forecastId as string,
          categoryId: 'story_point_estimation',
          version: 1,
          scale: SCALE,
          tolerance: 1,
        },
        new Date(),
      );
      expect(row.contractHash).toBe(expected.hash);
      expect(row.mode).toBe('live');
      expect(row.visibility).toBe('HIDDEN');
      expect(row.rationale).toBe('test rationale');
      const line = logs.find((l) => l.startsWith('actionPropose recorded'));
      expect(line).toMatch(
        /actionPropose recorded fc_earned-estimator_TEST-1_\d+ points=5 confidence=0\.8 contract=[0-9a-f]{12} rationale=test rationale/,
      );
      const stored = await getContract(expected.hash);
      expect(stored?.categoryId).toBe('story_point_estimation');
      expect(stored?.scale).toEqual(SCALE);
      expect(stored?.tolerance).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('T-33 repeat forecast on the same ticket is RECORDED_UNSCORED / SUPERSEDED (D5 rule)', async () => {
    let now = 1_700_000_000_000;
    const spyNow = vi.spyOn(Date, 'now').mockImplementation(() => now++);
    try {
      const first = await actionPropose({ issueKey: 'TEST-2', storyPoints: 5, confidence: 0.8 });
      expect(first.status).toBe('RECORDED_SHADOW');
      const second = await actionPropose({ issueKey: 'TEST-2', storyPoints: 8, confidence: 0.7 });
      expect(second.status).toBe('RECORDED_UNSCORED');
      expect(second.reasons).toEqual(['SUPERSEDED']);
      const rows = await listForecastsByIssue('TEST-2');
      expect(rows.map((r) => r.status).sort()).toEqual(['PENDING', 'SUPERSEDED']);
    } finally {
      spyNow.mockRestore();
    }
  });

  it('T-36 first and repeat (SUPERSEDED) forecast keys both match fc_<label>_<issue>_<epoch>', async () => {
    let now = 1_700_000_000_000;
    const spyNow = vi.spyOn(Date, 'now').mockImplementation(() => now++);
    try {
      await actionPropose({ issueKey: 'TEST-5', storyPoints: 5, confidence: 0.8 });
      await actionPropose({ issueKey: 'TEST-5', storyPoints: 8, confidence: 0.7 });
      const keys = kvsFake.keys('forecast');
      expect(keys).toHaveLength(2);
      for (const k of keys) expect(k).toMatch(/^fc_earned-estimator_TEST-5_\d+$/);
    } finally {
      spyNow.mockRestore();
    }
  });
});

describe('P2 Wave 1 — ledger rows and paging (T-34, T-35, T-37)', () => {
  it('T-34 full ForecastRow round-trips byte-equal (outcome stored as a JSON string)', async () => {
    const full: ForecastRow = {
      agentLabel: 'earned-estimator',
      issueKey: 'TEST-3',
      points: 5,
      confidence: 0.8,
      status: 'RESOLVED',
      created: 1_700_000_000_000,
      rationale: 'r',
      contractHash: 'abc123',
      visibility: 'HIDDEN',
      mode: 'live',
      resolvedAt: 1_700_000_001_000,
      outcome: { finalPoints: 5, hit: true, brier: 0.04 },
      naivePoints: 5,
    };
    await saveForecast('fc_test_3', full);
    expect(await getForecast('fc_test_3')).toEqual(full);
    const raw = kvsFake.raw('forecast', 'fc_test_3');
    expect(typeof raw?.outcome).toBe('string');
    expect(JSON.parse(raw?.outcome as string)).toEqual({ finalPoints: 5, hit: true, brier: 0.04 });
  });

  it('T-35 minimal row round-trips with optionals absent, not null (A1)', async () => {
    const minimal: ForecastRow = {
      agentLabel: 'earned-estimator',
      issueKey: 'TEST-4',
      points: 3,
      confidence: 0.6,
      status: 'PENDING',
      created: 1_700_000_000_000,
    };
    await saveForecast('fc_test_4', minimal);
    const back = await getForecast('fc_test_4');
    expect(back).toEqual(minimal);
    for (const k of [
      'rationale',
      'contractHash',
      'visibility',
      'mode',
      'resolvedAt',
      'outcome',
      'naivePoints',
      'voidReason',
    ]) {
      expect(back as unknown as Record<string, unknown>).not.toHaveProperty(k);
    }
    const raw = kvsFake.raw('forecast', 'fc_test_4');
    expect(raw).not.toHaveProperty('naivePoints');
    expect(raw).not.toHaveProperty('outcome');
  });

  it('T-37 paged listing returns >100 rows without truncation (D-P2-4)', async () => {
    for (let i = 0; i < 120; i++) {
      await saveForecast(`fc_seed_${i}`, {
        agentLabel: 'earned-estimator',
        issueKey: `TEST-${i}`,
        points: 5,
        confidence: 0.8,
        status: 'RESOLVED',
        created: 1_700_000_000_000 + i,
      });
    }
    const all = await listAllForecastsByAgent('earned-estimator');
    expect(all).toHaveLength(120);
    expect(all[0].issueKey).toBe('TEST-0');
    expect(all[119].issueKey).toBe('TEST-119');
    // The single-page call still caps at its limit.
    expect((await listForecastsByAgent('earned-estimator', 100)).length).toBe(100);
  });
});

describe('P2 Wave 1 — KVS license store (T-38)', () => {
  it('T-38 KvsLicenseStore round-trips License + LicenseEvent (lastDemotionAt absent stays absent)', async () => {
    const store = new KvsLicenseStore();
    const lic: License = {
      agentId: 'earned-estimator',
      categoryId: 'story_point_estimation',
      level: 'ASSISTED',
      n: 20,
      nLive: 15,
      hitRate: 0.85,
      wilsonLow: 0.7,
      brier: 0.1,
      bss: 0.2,
      naiveHit: 0.6,
      updatedAt: '2026-12-01T00:00:00.000Z',
      reason: 'PROMOTION_ASSISTED',
    };
    const event: LicenseEvent = {
      id: 'le_earned-estimator_1796083200000_abc123',
      agentId: 'earned-estimator',
      categoryId: 'story_point_estimation',
      from: 'SHADOW',
      to: 'ASSISTED',
      reason: 'PROMOTION_ASSISTED',
      evidence: { n: 20, nLive: 15 },
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    await writeLicenseChange(store, event, lic);
    const back = await store.getLicense('earned-estimator', 'story_point_estimation');
    expect(back).toEqual(lic);
    expect(back).not.toHaveProperty('lastDemotionAt');
    // The stored event row keeps evidence as a JSON string and carries
    // no `id` attribute (the row key IS the event id).
    const eventKeys = kvsFake.keys('license-event');
    expect(eventKeys).toHaveLength(1);
    expect(eventKeys[0]).toBe('le_earned-estimator_1796083200000_abc123');
    const rawEvent = kvsFake.raw('license-event', eventKeys[0]);
    expect(typeof rawEvent?.evidence).toBe('string');
    expect(JSON.parse(rawEvent?.evidence as string)).toEqual({ n: 20, nLive: 15 });
    expect(rawEvent).not.toHaveProperty('id');
    // A demoted license keeps lastDemotionAt through the same store.
    const demoted: License = {
      ...lic,
      level: 'SHADOW',
      lastDemotionAt: '2026-12-01T00:00:00.000Z',
      reason: 'DEMOTION_BRIER',
    };
    await store.saveLicense(demoted);
    expect(
      (await store.getLicense('earned-estimator', 'story_point_estimation'))?.lastDemotionAt,
    ).toBe('2026-12-01T00:00:00.000Z');
  });
});
