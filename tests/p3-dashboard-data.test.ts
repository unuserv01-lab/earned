// P3 dashboard data tests — T-70–T-84, T-93–T-96.
// Rule (a): every fixture is shaped like the REAL payload, not a toy
// fake. The license row in T-70 is copied from the real T-20-real live
// row; the Done payload in T-80 is shaped like the real Jira API; the
// P0 row in T-79 carries no mode/visibility, like the real P0 rows.
//
// The @forge/kvs adapters are exercised against an in-memory fake
// (copied from tests/p2-ledger.test.ts, extended with the three P3
// indexes: license/by-category, license-event/by-category,
// gate-decision/by-decision). The KVS list tests run against the REAL
// store classes (KvsLicenseStore, KvsGateDecisionStore) with a stubbed
// KVS client — a fake store would mask a wiring bug.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultPolicy } from '../src/config/policy.default';
import { SAMPLE_FIXTURE_JSON } from '../src/adapters/datasource/sampleFixtureData';
import { PROMOTION_FIXTURE_JSON } from '../src/adapters/datasource/promotionFixtureData';
import { KvsLicenseStore } from '../src/adapters/storage/kvsLicenseStore';
import {
  InMemoryGateDecisionStore,
  KvsGateDecisionStore,
  type GateDecisionStore,
} from '../src/adapters/storage/gateDecisionStore';
import {
  InMemoryLicenseStore,
  writeLicenseChange,
  type LicenseStore,
} from '../src/adapters/storage/licenseWriter';
import { type ForecastEntry, type ForecastRow } from '../src/adapters/storage/ledger';
import { AGENT_LABEL, resolveDoneIssue, toResolved } from '../src/handlers/resolve';
import { computeEvidence } from '../src/core/licensing/evaluate';
import { ece } from '../src/core/scoring/calibration';
import { wilsonLower } from '../src/core/scoring/wilson';
import {
  computeRealityCheck,
  getApprovalsData,
  getBacktestData,
  getLicensesData,
  getRealityCheckData,
  isPendingDecision,
  type DashboardDeps,
} from '../src/core/dashboard/data';
import type { GateDecision, License, LicenseEvent } from '../src/core/domain/types';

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
    license: { 'by-category': { partition: ['categoryId'], range: 'updatedAt' } },
    'license-event': {
      'by-agent': { partition: ['agentId'], range: 'createdAt' },
      'by-category': { partition: ['categoryId'], range: 'createdAt' },
    },
    'gate-decision': {
      'by-forecast': { partition: ['forecastId'], range: 'createdAt' },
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


const CATEGORY_ID = 'story_point_estimation';
const NOW = new Date('2026-12-01T15:15:29.000Z');

// The real T-20-real live row (1 Dec 22:15 WIB, TD-4 resolution):
// SHADOW, n=2, nLive=1, naiveHit=1, reason 'need 18 more', brier
// 0.0925, hitRate 1, lastDemotionAt ABSENT (never demoted). wilsonLow
// is recomputed here with the same function production uses (the
// T-20 report did not record its stored value); bss is absent because
// hitRate 1 makes BSS n/a (§3.4).
function liveT20Row(): License {
  return {
    agentId: 'earned-estimator',
    categoryId: CATEGORY_ID,
    level: 'SHADOW',
    n: 2,
    nLive: 1,
    hitRate: 1,
    wilsonLow: wilsonLower(1, 2, defaultPolicy.evidence.wilsonZ),
    brier: 0.0925,
    naiveHit: 1,
    updatedAt: '2026-12-01T15:15:29.000Z',
    reason: 'need 18 more',
  };
}

function mkEvent(over: Partial<LicenseEvent> & { id: string }): LicenseEvent {
  return {
    agentId: 'earned-estimator',
    categoryId: CATEGORY_ID,
    from: 'SHADOW',
    to: 'SHADOW',
    reason: 'need 18 more',
    evidence: { n: 2, nLive: 1 },
    createdAt: '2026-12-01T15:15:29.000Z',
    ...over,
  };
}

function mkDecision(over: Partial<GateDecision> & { id: string }): GateDecision {
  return {
    forecastId: 'fc_earned-estimator_TEST-1_1',
    decision: 'HOLD',
    reasons: ['LICENSE_LEVEL'],
    claimConfidence: 0.75,
    createdAt: '2026-12-01T15:15:29.000Z',
    ...over,
  };
}

function testDeps(over: Partial<DashboardDeps> = {}): DashboardDeps {
  return {
    licenseStore: new InMemoryLicenseStore(),
    gateStore: new InMemoryGateDecisionStore(),
    listForecastEntries: async () => [],
    sampleFixture: SAMPLE_FIXTURE_JSON,
    promotionFixture: PROMOTION_FIXTURE_JSON,
    ...over,
  };
}

beforeEach(() => {
  kvsFake.reset();
});

describe('licenses — live-shaped row via the REAL KvsLicenseStore (T-70–T-72)', () => {
  it('T-70: T-20-real row round-trips through KVS; lastDemotionAt stays ABSENT, never null', async () => {
    const store = new KvsLicenseStore();
    const row = liveT20Row();
    const event = mkEvent({ id: 'le_earned-estimator_1796082929000_a1b2c3' });
    await writeLicenseChange(store, event, row);
    const back = await store.getLicense('earned-estimator', CATEGORY_ID);
    expect(back).toEqual(row);
    expect(back).not.toHaveProperty('lastDemotionAt');
    expect(back?.lastDemotionAt).toBeUndefined();
    expect(back?.reason).toBe('need 18 more');
    expect(back?.brier).toBe(0.0925);
    expect(back?.hitRate).toBe(1);
    expect(back?.n).toBe(2);
    expect(back?.nLive).toBe(1);
    expect(back?.naiveHit).toBe(1);
    expect(typeof back?.updatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(back?.updatedAt ?? ''))).toBe(false);
    // Raw KVS row: the attribute is absent, not null (A1).
    const raw = kvsFake.raw('license', 'earned-estimator#story_point_estimation');
    expect(raw).not.toHaveProperty('lastDemotionAt');
    // And the dashboard returns it the same way.
    const data = await getLicensesData(testDeps({ licenseStore: store }));
    expect(data.licenses).toHaveLength(1);
    expect(data.licenses[0]).toEqual(row);
    expect(data.licenses[0]).not.toHaveProperty('lastDemotionAt');
  });

  it('T-71: listLicenses returns earned-estimator first, then other agents; other categories excluded', async () => {
    const store = new KvsLicenseStore();
    const other: License = {
      agentId: 'other-agent',
      categoryId: CATEGORY_ID,
      level: 'SHADOW',
      n: 0,
      nLive: 0,
      updatedAt: '2026-12-01T15:00:00.000Z',
    };
    const wrongCategory: License = {
      agentId: 'earned-estimator',
      categoryId: 'other_category',
      level: 'SHADOW',
      n: 0,
      nLive: 0,
      updatedAt: '2026-12-01T15:00:00.000Z',
    };
    // Deliberately save the other agent FIRST: the dashboard must
    // still put earned-estimator first.
    await store.saveLicense(other);
    await store.saveLicense(liveT20Row());
    await store.saveLicense(wrongCategory);
    const data = await getLicensesData(testDeps({ licenseStore: store }));
    expect(data.licenses.map((l) => l.agentId)).toEqual(['earned-estimator', 'other-agent']);
  });

  it('T-72: license events list newest first (limit 100), evidence parsed, id is the row key', async () => {
    const store = new KvsLicenseStore();
    await store.saveEvent(mkEvent({ id: 'le_earned-estimator_1_aaaaaa', createdAt: '2026-12-01T10:00:00.000Z', evidence: { n: 1, nLive: 1 } }));
    await store.saveEvent(mkEvent({ id: 'le_earned-estimator_3_cccccc', createdAt: '2026-12-01T15:15:29.000Z', evidence: { n: 2, nLive: 1 } }));
    await store.saveEvent(mkEvent({ id: 'le_earned-estimator_2_bbbbbb', createdAt: '2026-12-01T12:00:00.000Z', evidence: { n: 1, nLive: 1 } }));
    const data = await getLicensesData(testDeps({ licenseStore: store }));
    expect(data.events.map((e) => e.id)).toEqual([
      'le_earned-estimator_3_cccccc',
      'le_earned-estimator_2_bbbbbb',
      'le_earned-estimator_1_aaaaaa',
    ]);
    expect(data.events[0].evidence).toEqual({ n: 2, nLive: 1 });
    expect(data.events[0].reason).toBe('need 18 more');
    // The stored row keeps evidence as a JSON string, no `id` attribute.
    const raw = kvsFake.raw('license-event', 'le_earned-estimator_3_cccccc');
    expect(typeof raw?.evidence).toBe('string');
    expect(raw).not.toHaveProperty('id');
  });

  it('T-84: index-miss fallback — earned-estimator row found by direct key even when listLicenses is empty', async () => {
    const real = new InMemoryLicenseStore();
    await real.saveLicense(liveT20Row());
    // A store whose index query returns nothing (simulates a
    // not-yet-backfilled index after deploy).
    const indexBlind: LicenseStore = {
      saveEvent: (e) => real.saveEvent(e),
      saveLicense: (l) => real.saveLicense(l),
      getLicense: (a, c) => real.getLicense(a, c),
      listLicenses: async () => [],
      listEventsByCategory: (c, l) => real.listEventsByCategory(c, l),
      listEventsByAgent: (a, l) => real.listEventsByAgent(a, l),
    };
    const data = await getLicensesData(testDeps({ licenseStore: indexBlind }));
    expect(data.licenses).toHaveLength(1);
    expect(data.licenses[0].agentId).toBe('earned-estimator');
    expect(data.licenses[0].n).toBe(2);
  });
});

describe('index-creating fallback (T-93–T-96)', () => {
  // The EXACT live error string from the 2 Dec smoke check against
  // deployed v2.9.0 (check=dashboard-data, while the three new P3
  // indexes were still CREATING).
  const INDEX_ERROR =
    'Cannot query index [by-category] yet because it is still being created. Try again later';

  type ThrowSite = 'listLicenses' | 'listEventsByCategory' | 'listEventsByAgent';

  function throwingLicenseStore(
    real: InMemoryLicenseStore,
    throwOn: ThrowSite[],
    error: Error = new Error(INDEX_ERROR),
  ): LicenseStore {
    return {
      saveEvent: (e) => real.saveEvent(e),
      saveLicense: (l) => real.saveLicense(l),
      getLicense: (a, c) => real.getLicense(a, c),
      listLicenses: throwOn.includes('listLicenses')
        ? async () => {
            throw error;
          }
        : (c) => real.listLicenses(c),
      listEventsByCategory: throwOn.includes('listEventsByCategory')
        ? async () => {
            throw error;
          }
        : (c, l) => real.listEventsByCategory(c, l),
      listEventsByAgent: throwOn.includes('listEventsByAgent')
        ? async () => {
            throw error;
          }
        : (a, l) => real.listEventsByAgent(a, l),
    };
  }

  function throwingGateStore(
    real: InMemoryGateDecisionStore,
    throwList: boolean,
    error: Error = new Error(INDEX_ERROR),
  ): GateDecisionStore {
    return {
      save: (d) => real.save(d),
      getDecision: (id) => real.getDecision(id),
      listDecisionsByForecast: (f) => real.listDecisionsByForecast(f),
      listDecisions: throwList
        ? async () => {
            throw error;
          }
        : (l) => real.listDecisions(l),
    };
  }

  async function seededLicenseStore(): Promise<InMemoryLicenseStore> {
    const real = new InMemoryLicenseStore();
    await real.saveLicense(liveT20Row());
    await real.saveEvent(mkEvent({ id: 'le_earned-estimator_1796082929000_a1b2c3' }));
    return real;
  }

  it('T-93: listLicenses throws the live index-creating error → primary license still returned via direct key read, events present', async () => {
    const store = throwingLicenseStore(await seededLicenseStore(), ['listLicenses']);
    const data = await getLicensesData(testDeps({ licenseStore: store }));
    expect(data.licenses).toHaveLength(1);
    expect(data.licenses[0].agentId).toBe('earned-estimator');
    expect(data.licenses[0].level).toBe('SHADOW');
    expect(data.licenses[0].n).toBe(2);
    expect(data.licenses[0].nLive).toBe(1);
    expect(data.licenses[0].reason).toBe('need 18 more');
    expect(data.events).toHaveLength(1);
    expect(data.events[0].id).toBe('le_earned-estimator_1796082929000_a1b2c3');
  });

  it('T-94: listEventsByCategory throws the live index-creating error → events come from the by-agent fallback (TD-4 event present)', async () => {
    const store = throwingLicenseStore(await seededLicenseStore(), ['listEventsByCategory']);
    const data = await getLicensesData(testDeps({ licenseStore: store }));
    expect(data.licenses).toHaveLength(1);
    expect(data.licenses[0].agentId).toBe('earned-estimator');
    expect(data.events).toHaveLength(1);
    expect(data.events[0].id).toBe('le_earned-estimator_1796082929000_a1b2c3');
    expect(data.events[0].reason).toBe('need 18 more');
  });

  it('T-95: listDecisions throws the live index-creating error → decisions [], no throw; events fall back too', async () => {
    const gate = throwingGateStore(new InMemoryGateDecisionStore(), true);
    // The events index is CREATING as well: the Approvals tab must
    // still show the TD-4 event via the by-agent fallback.
    const license = throwingLicenseStore(await seededLicenseStore(), ['listEventsByCategory']);
    const data = await getApprovalsData(testDeps({ gateStore: gate, licenseStore: license }));
    expect(data.decisions).toEqual([]);
    expect(data.events).toHaveLength(1);
    expect(data.events[0].id).toBe('le_earned-estimator_1796082929000_a1b2c3');
  });

  it('T-96: a NON-index error still throws — the fallback must not mask real failures', async () => {
    const boom = new Error('boom');
    // Licenses list fails genuinely.
    await expect(
      getLicensesData(
        testDeps({
          licenseStore: throwingLicenseStore(await seededLicenseStore(), ['listLicenses'], boom),
        }),
      ),
    ).rejects.toThrow('boom');
    // Events list fails genuinely (licenses list itself is fine).
    await expect(
      getLicensesData(
        testDeps({
          licenseStore: throwingLicenseStore(
            await seededLicenseStore(),
            ['listEventsByCategory'],
            boom,
          ),
        }),
      ),
    ).rejects.toThrow('boom');
    // Decisions list fails genuinely.
    await expect(
      getApprovalsData(
        testDeps({ gateStore: throwingGateStore(new InMemoryGateDecisionStore(), true, boom) }),
      ),
    ).rejects.toThrow('boom');
  });
});

describe('approvals — gate decisions via the REAL KvsGateDecisionStore (T-73)', () => {
  it('T-73: decisions merge across values newest-first; HOLD/SHADOW_ONLY pending, ALLOW/REJECT decided', async () => {
    const gateStore = new KvsGateDecisionStore();
    await gateStore.save(mkDecision({ id: 'gd-aaa', decision: 'HOLD', createdAt: '2026-12-01T10:00:00.000Z' }));
    await gateStore.save(mkDecision({ id: 'gd-bbb', decision: 'ALLOW', forecastId: 'fc_earned-estimator_TEST-2_2', reasons: [], createdAt: '2026-12-01T12:00:00.000Z' }));
    await gateStore.save(mkDecision({ id: 'gd-ccc', decision: 'SHADOW_ONLY', forecastId: 'fc_earned-estimator_TEST-3_3', reasons: ['HOLDOUT'], createdAt: '2026-12-01T14:00:00.000Z' }));
    await gateStore.save(mkDecision({ id: 'gd-ddd', decision: 'REJECT', forecastId: 'fc_earned-estimator_TEST-4_4', reasons: ['ALREADY_ESTIMATED'], createdAt: '2026-12-01T09:00:00.000Z' }));
    const licenseStore = new KvsLicenseStore();
    await licenseStore.saveEvent(mkEvent({ id: 'le_earned-estimator_1_aaaaaa' }));
    const data = await getApprovalsData(testDeps({ gateStore, licenseStore }));
    expect(data.decisions.map((d) => d.id)).toEqual(['gd-ccc', 'gd-bbb', 'gd-aaa', 'gd-ddd']);
    expect(data.decisions.map((d) => isPendingDecision(d))).toEqual([true, false, true, false]);
    expect(data.decisions[0].reasons).toEqual(['HOLDOUT']);
    expect(data.events).toHaveLength(1);
    expect(data.events[0].reason).toBe('need 18 more');
    // reasons round-trip as a JSON string in KVS.
    const raw = kvsFake.raw('gate-decision', 'gd-ccc');
    expect(typeof raw?.reasons).toBe('string');
    expect(JSON.parse(raw?.reasons as string)).toEqual(['HOLDOUT']);
  });
});

describe('backtest — SAMPLE fixture (T-74–T-76)', () => {
  it('T-74: getBacktest returns source SAMPLE with nTotal (not nLive)', async () => {
    const data = await getBacktestData(testDeps());
    expect(data.source).toBe('SAMPLE');
    expect(data.result.nTotal).toBe(8);
    expect(data.result).not.toHaveProperty('nLive');
    expect(data.result.replayed).toBe(8);
    expect(data.result.skipped).toBe(1);
  });

  it('T-75: SAMPLE metrics are all present and finite (no NaN/null rates)', async () => {
    const data = await getBacktestData(testDeps());
    const r = data.result;
    // Hand values from the T-58 goldens: 6 hits of 8; naive hits 7 of 8.
    expect(r.hitRate).toBeCloseTo(0.75, 10);
    expect(r.naiveHitRate).toBeCloseTo(0.875, 10);
    // Mean brier over the 8 goldens: (4×0.0001 + 0.9801 + 0.36 + 0.16 + 0.04) / 8 = 1.5405/8.
    expect(r.brier).toBeCloseTo(0.1925625, 10);
    expect(r.wilsonLow).toBeCloseTo(wilsonLower(0.75, 8, defaultPolicy.evidence.wilsonZ), 10);
    expect(r.bss).toBeCloseTo(1 - 0.1925625 / (0.75 * 0.25), 10);
    // ECE is computed directly (not through computeEvidence's n>=30
    // gate, which would null it for the 8-row fixture).
    const goldens: Array<{ confidence: number; hit: boolean }> = [
      { confidence: 0.99, hit: true },
      { confidence: 0.99, hit: true },
      { confidence: 0.99, hit: false },
      { confidence: 0.99, hit: true },
      { confidence: 0.6, hit: false },
      { confidence: 0.99, hit: true },
      { confidence: 0.6, hit: true },
      { confidence: 0.8, hit: true },
    ];
    expect(r.ece).toBeCloseTo(ece(goldens) as number, 10);
    for (const v of [r.hitRate, r.naiveHitRate, r.brier, r.wilsonLow, r.bss, r.ece]) {
      expect(typeof v).toBe('number');
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('T-76: the runtime fixture copy is deep-equal to fixtures/sample-project/issues.json', () => {
    const onDisk = JSON.parse(
      readFileSync(join(process.cwd(), 'fixtures/sample-project/issues.json'), 'utf8'),
    ) as unknown;
    expect(SAMPLE_FIXTURE_JSON).toEqual(onDisk);
  });

  it('T-111: per-ticket rows are the replay’s own rows — 8 tickets, T-58 golden values, replay (resolved) order', async () => {
    const data = await getBacktestData(testDeps());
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
    expect(data.tickets).toHaveLength(8);
    // Replay (resolved) order — NOT key order: SAMPLE-4 resolved
    // 2026-11-08T10:00, SAMPLE-3z 2026-11-08T12:00.
    expect(data.tickets.map((t) => t.issueKey)).toEqual([
      'SAMPLE-2',
      'SAMPLE-3',
      'SAMPLE-3x',
      'SAMPLE-3y',
      'SAMPLE-4',
      'SAMPLE-3z',
      'SAMPLE-5',
      'SAMPLE-6',
    ]);
    for (const t of data.tickets) {
      const gold = expected[t.issueKey];
      expect(t.points).toBe(gold.points);
      expect(t.confidence).toBeCloseTo(gold.confidence, 10);
      expect(t.finalPoints).toBe(gold.final);
      expect(t.hit).toBe(gold.hit);
      expect(t.brier).toBeCloseTo(gold.brier, 10);
      expect(t.naivePoints).toBe(gold.naive);
    }
    // The table and the aggregates agree: 6 hits of 8.
    expect(data.tickets.filter((t) => t.hit).length).toBe(6);
    expect(data.result.hitRate).toBeCloseTo(0.75, 10);
  });

  it('T-112: skipped issues carry key + reason — SAMPLE-1 has no earlier history', async () => {
    const data = await getBacktestData(testDeps());
    expect(data.skippedIssues).toEqual([{ key: 'SAMPLE-1', reason: 'NO_HISTORY' }]);
    expect(data.result.skipped).toBe(1);
  });

  it('T-114: skippedIssues length always equals the skipped count', async () => {
    const data = await getBacktestData(testDeps());
    expect(data.skippedIssues.length).toBe(data.result.skipped);
    expect(data.tickets.length).toBe(data.result.replayed);
    expect(data.tickets.length + data.skippedIssues.length).toBe(9);
  });
});

describe('backtest — promotion demo fixture (T-127–T-130)', () => {
  // The fixture: 25 SAMPLE tickets in three interleaved regimes
  // (finals 3 / 8 / 21). The naive median sits between regimes and
  // misses both extremes; the kNN estimator finds same-text
  // neighbours. Values below are the REAL replay output (scratch
  // run 2 Dec 2026, /tmp/run-promotion.mts), not hand-written.
  it('T-127: promotion demo replays 24 of 25 SAMPLE tickets, first skipped NO_HISTORY', async () => {
    const data = await getBacktestData(testDeps());
    const p = data.promotion;
    expect(p.result.nTotal).toBe(24);
    expect(p.result.replayed).toBe(24);
    expect(p.result.skipped).toBe(1);
    expect(p.skippedIssues).toEqual([{ key: 'SAMPLE-P-A1', reason: 'NO_HISTORY' }]);
    expect(p.tickets).toHaveLength(24);
    expect(p.tickets.length + p.skippedIssues.length).toBe(25);
    // Replay (resolved) order — round-robin A/C/E, not key order.
    expect(p.tickets.map((t) => t.issueKey).slice(0, 6)).toEqual([
      'SAMPLE-P-C2',
      'SAMPLE-P-E3',
      'SAMPLE-P-A4',
      'SAMPLE-P-C5',
      'SAMPLE-P-E6',
      'SAMPLE-P-A7',
    ]);
    for (const t of p.tickets) {
      expect(t.issueKey.startsWith('SAMPLE-P-')).toBe(true);
    }
  });

  it('T-128: evaluateLicense genuinely promotes SHADOW → ASSISTED on the SAMPLE rows', async () => {
    const data = await getBacktestData(testDeps());
    const p = data.promotion;
    // Gate numbers (real replay output): 17 hits of 24; naive 7 of 24.
    expect(p.result.hitRate).toBeCloseTo(17 / 24, 10);
    expect(p.result.naiveHitRate).toBeCloseTo(7 / 24, 10);
    expect(p.result.brier).toBeCloseTo(0.14561296296296308, 10);
    expect(p.result.wilsonLow).toBeCloseTo(wilsonLower(17 / 24, 24, defaultPolicy.evidence.wilsonZ), 10);
    expect(p.result.bss).toBeCloseTo(1 - 0.14561296296296308 / ((17 / 24) * (7 / 24)), 10);
    // All three ASSISTED gate checks pass — with margin, not by a hair:
    // n 24 ≥ 20; Wilson low 0.542 vs naive 0.292; BSS 0.295 ≥ 0.
    expect(p.gates).toHaveLength(3);
    for (const g of p.gates) expect(g.pass).toBe(true);
    expect(p.gates[0].value).toBe('24');
    expect(p.gates[1].value).toBe('0.542 vs 0.292');
    expect(p.gates[2].value).toBe('0.295');
    // The verdict itself comes from evaluateLicense, not the test.
    expect(p.license.level).toBe('ASSISTED');
    expect(p.license.reason).toBe('PROMOTION_ASSISTED');
    expect(p.license.n).toBe(24);
    expect(p.license.nLive).toBe(0);
    expect(p.license.agentId).toBe('earned-estimator');
    expect(p.license.categoryId).toBe('story_point_estimation');
  });

  it('T-129: the runtime promotion fixture copy is deep-equal to fixtures/sample-project/promotion.json', () => {
    const onDisk = JSON.parse(
      readFileSync(join(process.cwd(), 'fixtures/sample-project/promotion.json'), 'utf8'),
    ) as unknown;
    expect(PROMOTION_FIXTURE_JSON).toEqual(onDisk);
  });

  it('T-130: promotion per-ticket rows are the replay’s own rows — golden values, replay order', async () => {
    const data = await getBacktestData(testDeps());
    const expected: Record<string, { points: number; confidence: number; hit: boolean; brier: number; naive: number; final: number }> = {
      'SAMPLE-P-C2': { points: 3, confidence: 0.99, hit: false, brier: 0.9801, naive: 3, final: 8 },
      'SAMPLE-P-E3': { points: 5, confidence: 0.99, hit: false, brier: 0.9801, naive: 5, final: 21 },
      'SAMPLE-P-A10': { points: 3, confidence: 0.6, hit: true, brier: 0.16, naive: 8, final: 3 },
      'SAMPLE-P-E12': { points: 21, confidence: 0.6, hit: true, brier: 0.16, naive: 8, final: 21 },
    };
    for (const t of data.promotion.tickets) {
      const gold = expected[t.issueKey];
      if (!gold) continue;
      expect(t.points).toBe(gold.points);
      expect(t.confidence).toBeCloseTo(gold.confidence, 10);
      expect(t.finalPoints).toBe(gold.final);
      expect(t.hit).toBe(gold.hit);
      expect(t.brier).toBeCloseTo(gold.brier, 10);
      expect(t.naivePoints).toBe(gold.naive);
    }
    // The table and the aggregates agree: 17 hits of 24, and the
    // early misses are all in the first 9 tickets — the estimator
    // locks on after that (last 15 tickets all hit).
    expect(data.promotion.tickets.filter((t) => t.hit).length).toBe(17);
    expect(data.promotion.result.hitRate).toBeCloseTo(17 / 24, 10);
    expect(data.promotion.tickets.slice(9).every((t) => t.hit)).toBe(true);
  });
});

describe('reality check (T-77–T-78)', () => {
  function resolvedEntry(
    issueKey: string,
    points: number,
    finalPoints: number,
    over: Partial<ForecastRow> = {},
  ): ForecastEntry {
    return {
      key: `fc_${issueKey}`,
      row: {
        agentLabel: AGENT_LABEL,
        issueKey,
        points,
        confidence: 0.8,
        status: 'RESOLVED',
        mode: 'live',
        visibility: 'HIDDEN',
        created: Date.parse('2026-12-01T10:00:00.000Z'),
        resolvedAt: Date.parse('2026-12-01T11:00:00.000Z'),
        outcome: { finalPoints, hit: points === finalPoints, brier: 0.04 },
        naivePoints: 5,
        ...over,
      },
    };
  }

  it('T-77: zero resolved forecasts → spearman null, n=0', () => {
    const data = computeRealityCheck([]);
    expect(data).toEqual({
      enabled: true,
      spearman: null,
      n: 0,
      note: 'No resolved live forecasts yet, so the correlation cannot be computed.',
    });
  });

  it('T-78: small known set matches a hand-computed spearman (0.8); perfect ranks give 1', () => {
    // xs ranks [1,2,3,4]; ys [3,2,5,13] ranks [2,1,3,4]:
    // Pearson of ranks = 4/5 = 0.8 (hand-computed).
    const entries = [
      resolvedEntry('T-1', 2, 3),
      resolvedEntry('T-2', 3, 2),
      resolvedEntry('T-3', 5, 5),
      resolvedEntry('T-4', 8, 13),
    ];
    const data = computeRealityCheck(entries);
    expect(data.n).toBe(4);
    expect(data.spearman).toBeCloseTo(0.8, 10);
    expect(data.enabled).toBe(true);
    expect(data.note).toContain('4 resolved live forecasts');
    const perfect = computeRealityCheck([
      resolvedEntry('T-1', 2, 2),
      resolvedEntry('T-2', 3, 5),
      resolvedEntry('T-3', 5, 8),
      resolvedEntry('T-4', 8, 13),
    ]);
    expect(perfect.spearman).toBeCloseTo(1, 10);
  });

  it('T-78b: backtest rows, VISIBLE rows, mode-less P0 rows and PENDING rows do not count', () => {
    const entries = [
      resolvedEntry('T-1', 2, 3),
      resolvedEntry('T-2', 3, 2),
      resolvedEntry('T-3', 5, 5, { mode: 'backtest' }),
      resolvedEntry('T-4', 8, 13, { visibility: 'VISIBLE' }),
      resolvedEntry('T-5', 5, 5, { mode: undefined, visibility: undefined }),
      resolvedEntry('T-6', 5, 5, { status: 'PENDING', outcome: undefined }),
    ];
    const data = computeRealityCheck(entries);
    expect(data.n).toBe(2);
    expect(data.spearman).not.toBeNull();
  });

  it('T-77b: one resolved forecast → spearman null, n=1', () => {
    const data = computeRealityCheck([resolvedEntry('T-1', 2, 3)]);
    expect(data.spearman).toBeNull();
    expect(data.n).toBe(1);
  });
});

describe('resolution — P0-shaped rows and the S4 Done-key regression (T-79–T-80)', () => {
  // Compact fakes for resolveDoneIssue (adapted from
  // tests/p2-trigger.test.ts): an in-memory forecast store plus a
  // Jira read shaped like the real API.
  function makeStore() {
    const rows = new Map<string, ForecastRow>();
    return {
      rows,
      seed(key: string, row: ForecastRow): void {
        rows.set(key, { ...row });
      },
      async listByIssue(issueKey: string) {
        return [...rows.entries()]
          .filter(([, r]) => r.issueKey === issueKey)
          .map(([key, row]) => ({ key, row: { ...row } }));
      },
      async update(key: string, patch: Partial<ForecastRow>): Promise<void> {
        const old = rows.get(key);
        if (old === undefined) throw new Error(`fake store: no row ${key}`);
        const next = { ...old };
        for (const [k, v] of Object.entries(patch)) {
          if (v !== undefined) (next as Record<string, unknown>)[k] = v;
        }
        rows.set(key, next);
      },
      async listAllByAgent(agentLabel: string) {
        return [...rows.entries()]
          .filter(([, r]) => r.agentLabel === agentLabel)
          .map(([key, row]) => ({ key, row: { ...row } }));
      },
    };
  }

  type FakeStore = ReturnType<typeof makeStore>;

  // Live-shaped Jira issue: statusCategory KEY is lowercase 'done'
  // (the API's key, not the display name 'Done').
  function mkLiveIssue(issueKey: string, statusCategoryKey: string, estimateValue?: number) {
    const fields: Record<string, unknown> = {
      status: { name: 'Done', statusCategory: { key: statusCategoryKey, name: 'Done' } },
      project: { key: 'TEST' },
      issuetype: { name: 'Story' },
    };
    if (estimateValue !== undefined) fields.customfield_10016 = estimateValue;
    return { key: issueKey, fields };
  }

  function makeDeps(store: FakeStore, issue: { key: string; fields: Record<string, unknown> }) {
    const licenseStore = new InMemoryLicenseStore();
    return {
      jira: {
        getIssue: async () => issue,
        findEstimateFieldId: async (fields: Record<string, unknown>) => ({
          id: 'customfield_10016',
          name: 'Story Points',
          value: fields.customfield_10016,
        }),
        searchClosedIssueFinals: async () => [5, 5, 8, 3, 5],
      },
      store,
      licenseStore,
      agentLabel: AGENT_LABEL,
      now: NOW,
      _licenseStore: licenseStore,
    };
  }

  it('T-79: a P0-shaped forecast row (NO mode/visibility) resolves AND counts, never NaN', async () => {
    const store = makeStore();
    // Exactly as the P0 actionPropose wrote it: no mode, no visibility.
    store.seed('fc_p0_TD-2', {
      agentLabel: AGENT_LABEL,
      issueKey: 'TD-2',
      points: 5,
      confidence: 0.85,
      status: 'PENDING',
      created: Date.parse('2026-12-01T09:00:00.000Z'),
    });
    const deps = makeDeps(store, mkLiveIssue('TD-2', 'done', 5));
    const outcome = await resolveDoneIssue('TD-2', deps);
    expect(outcome.resolved).toBe(1);
    expect(outcome.voided).toBe(0);
    expect(outcome.deferred).toBe(0);
    const row = store.rows.get('fc_p0_TD-2') as ForecastRow;
    expect(row.status).toBe('RESOLVED');
    expect(row.outcome?.finalPoints).toBe(5);
    expect(row.outcome?.hit).toBe(true);
    // The evidence set built from this row counts it (visibility
    // defaults to HIDDEN) with a finite naive rate — the S4 bug #3
    // failure was nTotal 0 + naiveHitRate NaN + a rejected License
    // write. Here the License row IS written with n=1.
    const resolved = [...store.rows.values()]
      .filter((r) => r.status === 'RESOLVED')
      .map(toResolved);
    const ev = computeEvidence(resolved, defaultPolicy);
    expect(ev.nTotal).toBe(1);
    expect(Number.isFinite(ev.naiveHitRate)).toBe(true);
    const license = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(license?.n).toBe(1);
    expect(license?.naiveHit).toBe(1);
    expect(Number.isFinite(license?.naiveHit)).toBe(true);
  });

  it('T-80 (S4 bug #2 regression): live-shaped key \'done\' resolves; a non-Done key does not', async () => {
    // The bug: the code compared the category KEY against the display
    // name 'Done', which can never match the live key 'done' — TD-2's
    // Done transition resolved nothing, silently. This test feeds the
    // REAL API shape (key 'done'); code that compares against 'Done'
    // fails it. (The key and the display name are different strings.)
    const liveKey: string = 'done';
    expect(liveKey === 'Done').toBe(false);
    const store = makeStore();
    store.seed('fc_live_TD-4', {
      agentLabel: AGENT_LABEL,
      issueKey: 'TD-4',
      points: 3,
      confidence: 0.65,
      status: 'PENDING',
      mode: 'live',
      visibility: 'HIDDEN',
      created: Date.parse('2026-12-01T09:00:00.000Z'),
    });
    const done = await resolveDoneIssue('TD-4', makeDeps(store, mkLiveIssue('TD-4', 'done', 3)));
    expect(done.resolved).toBe(1);
    // Control: the same row on a non-Done issue resolves nothing.
    const store2 = makeStore();
    store2.seed('fc_live_TD-5', {
      agentLabel: AGENT_LABEL,
      issueKey: 'TD-5',
      points: 3,
      confidence: 0.65,
      status: 'PENDING',
      mode: 'live',
      visibility: 'HIDDEN',
      created: Date.parse('2026-12-01T09:00:00.000Z'),
    });
    const notDone = await resolveDoneIssue(
      'TD-5',
      makeDeps(store2, mkLiveIssue('TD-5', 'new', 3)),
    );
    expect(notDone.resolved).toBe(0);
    expect(notDone.voided).toBe(0);
    expect(store2.rows.get('fc_live_TD-5')?.status).toBe('PENDING');
  });
});

describe('resolver shapes — exact contracts (T-81)', () => {
  it('T-81: each data function returns the exact contract (field names, types)', async () => {
    const licenseStore = new InMemoryLicenseStore();
    await licenseStore.saveLicense(liveT20Row());
    await licenseStore.saveEvent(mkEvent({ id: 'le_earned-estimator_1_aaaaaa' }));
    const gateStore = new InMemoryGateDecisionStore();
    await gateStore.save(mkDecision({ id: 'gd-aaa', decision: 'HOLD' }));
    const deps = testDeps({ licenseStore, gateStore });

    const licenses = await getLicensesData(deps);
    expect(Object.keys(licenses).sort()).toEqual(['events', 'licenses']);
    expect(Array.isArray(licenses.licenses)).toBe(true);
    expect(Array.isArray(licenses.events)).toBe(true);
    expect(typeof licenses.licenses[0].updatedAt).toBe('string');
    expect(typeof licenses.licenses[0].reason).toBe('string');

    const backtest = await getBacktestData(deps);
    // UPDATED 2 Dec 2026 (stage 1): BacktestData carries the
    // promotion demo alongside the 8-row fixture — same shape, a
    // separate SAMPLE fixture, computed never stored.
    expect(Object.keys(backtest).sort()).toEqual([
      'promotion',
      'result',
      'skippedIssues',
      'source',
      'tickets',
    ]);
    expect(backtest.source).toBe('SAMPLE');
    expect(Object.keys(backtest.promotion).sort()).toEqual([
      'gates',
      'license',
      'result',
      'skippedIssues',
      'tickets',
    ]);
    expect(Object.keys(backtest.promotion.result).sort()).toEqual([
      'brier',
      'bss',
      'ece',
      'hitRate',
      'nTotal',
      'naiveHitRate',
      'replayed',
      'skipped',
      'wilsonLow',
    ]);
    expect(backtest.promotion.license.level).toBe('ASSISTED');
    expect(backtest.promotion.license.reason).toBe('PROMOTION_ASSISTED');
    expect(Object.keys(backtest.result).sort()).toEqual([
      'brier',
      'bss',
      'ece',
      'hitRate',
      'nTotal',
      'naiveHitRate',
      'replayed',
      'skipped',
      'wilsonLow',
    ]);
    // P4c: per-ticket rows carry the replay's own values (T-111 pins
    // them); the skipped list carries key + reason (T-112).
    expect(backtest.tickets.length).toBe(8);
    expect(Object.keys(backtest.tickets[0]).sort()).toEqual([
      'brier',
      'confidence',
      'finalPoints',
      'hit',
      'issueKey',
      'naivePoints',
      'points',
    ]);
    expect(backtest.skippedIssues).toEqual([{ key: 'SAMPLE-1', reason: 'NO_HISTORY' }]);

    const approvals = await getApprovalsData(deps);
    expect(Object.keys(approvals).sort()).toEqual(['decisions', 'events']);
    expect(approvals.decisions[0].decision).toBe('HOLD');
    expect(isPendingDecision(approvals.decisions[0])).toBe(true);

    const reality = await getRealityCheckData(deps);
    expect(Object.keys(reality).sort()).toEqual(['enabled', 'n', 'note', 'spearman']);
    expect(reality).toEqual({
      enabled: true,
      spearman: null,
      n: 0,
      note: 'No resolved live forecasts yet, so the correlation cannot be computed.',
    });
  });
});

