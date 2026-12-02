// P2 Wave 2 tests (plan §2c, §2d, §2e) — T-40–T-56.
// The @forge/kvs adapter is exercised against an in-memory fake
// DUPLICATED from tests/p2-ledger.test.ts (vi.mock factories cannot
// reliably import the fake across files, so each file carries its own
// copy). Resolution logic (src/handlers/resolve.ts) is tested through
// injected fakes — no real @forge/api or @forge/kvs is needed — while
// the trigger handler and actionLicense/actionPropose run against the
// real ledger/license-store code on the fake KVS.
//
// T-49 seeds the license-writer.test.ts fixtureB pattern (18 hits / 2
// misses, conf 0.95/0.5), NOT fixtureA: fixtureA + one ordinary hit
// fails BSS by -0.0004 (mean brier 0.1225 vs ref 0.122449), so a
// fixtureA-seeded T-49 could never promote. fixtureB + one 0.85 hit
// promotes cleanly (BSS 0.686, Wilson 0.75 vs naive 0.52).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_LABEL, resolveDoneIssue, runSweep, toResolved, type ResolutionDeps, type SweepDeps } from '../src/handlers/resolve';
import { buildClosedFinalsJql, effectiveDeps, onIssueUpdated } from '../src/handlers/trigger';
import { actionLicense, actionPropose } from '../src/handlers/actions';
import { computeEvidence, type ResolvedForecast } from '../src/core/licensing/evaluate';
import { defaultPolicy } from '../src/config/policy.default';
import { saveForecast, listSmokeMarkers, type ForecastRow } from '../src/adapters/storage/ledger';
import { KvsLicenseStore } from '../src/adapters/storage/kvsLicenseStore';
import { InMemoryLicenseStore } from '../src/adapters/storage/licenseWriter';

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

// The Jira client is @forge/api-backed; these tests stub the ticket read:
// the ticket exists and has no estimate field yet.
vi.mock('../src/adapters/jira/client', () => ({
  getIssue: async (issueKey: string) => ({ id: '10001', key: issueKey, fields: {} }),
  listFields: async () => ({ values: [] }),
  searchIssuesJql: async () => ({ issues: [], total: 0 }),
}));

const NOW = new Date('2026-12-01T00:00:00.000Z');
const NOW_MS = NOW.getTime(); // 1796083200000
const CATEGORY_ID = 'story_point_estimation';
const DAY_MS = 24 * 60 * 60 * 1000;

function mkRow(over: Partial<ForecastRow> & { issueKey: string }): ForecastRow {
  return {
    agentLabel: AGENT_LABEL,
    points: 5,
    confidence: 0.85,
    status: 'PENDING',
    mode: 'live',
    visibility: 'HIDDEN',
    created: NOW_MS - 1000,
    rationale: 'test rationale',
    ...over,
  };
}

// In-memory forecast store behind resolve.ts's ForecastStore interface.
function makeStore() {
  const rows = new Map<string, ForecastRow>();
  return {
    rows,
    seed(key: string, row: ForecastRow): void {
      rows.set(key, { ...row });
    },
    get(key: string): ForecastRow | undefined {
      const r = rows.get(key);
      return r === undefined ? undefined : { ...r };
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

function mkIssue(
  issueKey: string,
  statusCategory: string,
  estimateValue?: number,
  opts: { estimateFieldConfigured?: boolean } = {},
) {
  const fields: Record<string, unknown> = {
    status: { statusCategory: { key: statusCategory } },
    project: { key: 'TEST' },
    issuetype: { name: 'Story' },
  };
  if (estimateValue !== undefined) fields.customfield_10016 = estimateValue;
  // Fake-only marker: the estimate field is not configured in this
  // project at all (findEstimateFieldId must return null, not an
  // empty value) — mirrors the fields.ts contract change.
  if (opts.estimateFieldConfigured === false) fields.__noEstimateField = true;
  return { key: issueKey, fields };
}

function makeDeps(store: FakeStore, overrides: Partial<{
  issues: Map<string, { key: string; fields: Record<string, unknown> }>;
  finals: number[];
  searchCalls: { n: number };
}> = {}): ResolutionDeps & SweepDeps & {
  _setFinals(next: number[]): void;
  _licenseStore: InMemoryLicenseStore;
} {
  const issues = overrides.issues ?? new Map();
  const searchCalls = overrides.searchCalls ?? { n: 0 };
  let finals = overrides.finals ?? [5, 5, 8, 3, 5];
  const licenseStore = new InMemoryLicenseStore();
  return {
    jira: {
      getIssue: async (issueKey: string) => {
        const issue = issues.get(issueKey);
        if (issue === undefined) throw new Error(`fake jira: no issue ${issueKey}`);
        return issue;
      },
      findEstimateFieldId: async (fields: Record<string, unknown>) => {
        // Mirrors the fields.ts contract: null ONLY when the field is
        // not configured; configured-but-empty returns value undefined.
        if (fields.__noEstimateField === true) return null;
        return { id: 'customfield_10016', name: 'Story Points', value: fields.customfield_10016 };
      },
      searchClosedIssueFinals: async () => {
        searchCalls.n++;
        return [...finals];
      },
    },
    store,
    licenseStore,
    agentLabel: AGENT_LABEL,
    now: NOW,
    listMarkers: async (kind: string, limit: number) => listSmokeMarkers(kind, limit),
    _setFinals(next: number[]): void {
      finals = next;
    },
    _licenseStore: licenseStore,
  } as ResolutionDeps & SweepDeps & {
    _setFinals(next: number[]): void;
    _licenseStore: InMemoryLicenseStore;
  };
}

beforeEach(() => {
  kvsFake.reset();
  vi.restoreAllMocks();
});

describe('trigger: onIssueUpdated marker + resolution (T-40, T-41)', () => {
  it('T-40: non-Done status change writes the marker only — PENDING untouched, no license event', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-1' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-1', mkIssue('TEST-1', 'In Progress', 5)]]),
    });
    await onIssueUpdated(
      {
        issue: { key: 'TEST-1' },
        changelog: {
          items: [{ field: 'status', fieldId: 'status', fromString: 'To Do', toString: 'In Progress' }],
        },
      },
      deps,
    );
    expect(kvsFake.keys('smoke')).toHaveLength(1);
    expect(kvsFake.keys('smoke')[0]).toMatch(/^trigger-TEST-1-\d+$/);
    expect(store.get('fc_1')?.status).toBe('PENDING');
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });

  it('T-41: Done transition with no PENDING forecasts writes the marker only', async () => {
    const store = makeStore();
    const deps = makeDeps(store, {
      issues: new Map([['TEST-2', mkIssue('TEST-2', 'Done', 5)]]),
    });
    await onIssueUpdated(
      {
        issue: { key: 'TEST-2' },
        changelog: {
          items: [{ field: 'status', fieldId: 'status', fromString: 'In Progress', toString: 'Done' }],
        },
      },
      deps,
    );
    expect(kvsFake.keys('smoke')).toHaveLength(1);
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });
});

describe('Lebrel trigger-flow review regressions (T-28, T-29, T-39)', () => {
  it('T-28: buildClosedFinalsJql quotes the project key and escapes quotes in the issue type', () => {
    const jql = buildClosedFinalsJql('TEST', 'Bug "Fix"', Date.parse('2026-12-01T10:00:30.000Z'));
    expect(jql).toBe(
      'project = "TEST" AND issuetype = "Bug \\"Fix\\"" AND statusCategory = Done ' +
        'AND resolved <= "2026-12-01 10:00" ORDER BY resolved DESC',
    );
  });

  it('T-29: estimate field NOT CONFIGURED defers PENDING (NO_ESTIMATE_FIELD) — never voids', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-70' }));
    const deps = makeDeps(store, {
      issues: new Map([
        ['TEST-70', mkIssue('TEST-70', 'Done', undefined, { estimateFieldConfigured: false })],
      ]),
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const out = await resolveDoneIssue('TEST-70', deps);
    expect(out).toEqual({ resolved: 0, voided: 0, deferred: 1 });
    expect(store.get('fc_1')?.status).toBe('PENDING');
    expect(logSpy.mock.calls.some((c) => String(c[0]).includes('NO_ESTIMATE_FIELD'))).toBe(true);
    expect(await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID)).toBeUndefined();
    logSpy.mockRestore();
  });

  it('T-39: a RESOLVED row with no mode counts toward n but NEVER toward nLive', async () => {
    const store = makeStore();
    const resolved = (over: Partial<ForecastRow> & { issueKey: string }): ForecastRow =>
      mkRow({
        status: 'RESOLVED',
        outcome: { finalPoints: 5, hit: true, brier: 0.0225 },
        naivePoints: 5,
        resolvedAt: NOW_MS - 2000,
        ...over,
      });
    store.seed('fc_live', resolved({ issueKey: 'TEST-71a' }));
    // Mode unknown: must count toward nTotal (like backtest) but not nLive.
    store.seed('fc_nomode', resolved({ issueKey: 'TEST-71b', mode: undefined }));
    store.seed('fc_1', mkRow({ issueKey: 'TEST-71c' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-71c', mkIssue('TEST-71c', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-71c', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseReason).toBe('need 17 more');
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.n).toBe(3);
    expect(lic?.nLive).toBe(2);
  });
});

describe('resolveDoneIssue (T-42–T-49)', () => {
  it('T-42: Done with no final value voids PENDING as NO_FINAL_VALUE — no evaluateLicense, no license row', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-3' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-3', mkIssue('TEST-3', 'Done')]]), // no estimate field
    });
    const out = await resolveDoneIssue('TEST-3', deps);
    expect(out).toEqual({ resolved: 0, voided: 1, deferred: 0 });
    expect(store.get('fc_1')?.status).toBe('VOID');
    expect(store.get('fc_1')?.voidReason).toBe('NO_FINAL_VALUE');
    expect(await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID)).toBeUndefined();
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });

  it('T-43: Done HIDDEN agent 5 final 8 tol 1 is a hit (Fibonacci-adjacent) with naivePoints 5', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-4', points: 5, confidence: 0.85 }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-4', mkIssue('TEST-4', 'Done', 8)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-4', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBe('SHADOW');
    expect(out.licenseReason).toBe('need 19 more');
    const row = store.get('fc_1');
    expect(row?.status).toBe('RESOLVED');
    expect(row?.outcome?.finalPoints).toBe(8);
    expect(row?.outcome?.hit).toBe(true);
    expect(row?.outcome?.brier).toBeCloseTo(0.0225, 10);
    expect(row?.naivePoints).toBe(5);
    expect(row?.resolvedAt).toBe(NOW_MS);
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.level).toBe('SHADOW');
    expect(lic?.n).toBe(1);
    expect(lic?.nLive).toBe(1);
    const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
    expect(events).toHaveLength(1);
    expect(events[0].from).toBe('SHADOW');
    expect(events[0].to).toBe('SHADOW');
  });

  it('T-44: VISIBLE forecast records the outcome but gets no naive baseline and is excluded from licensing', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-5', visibility: 'VISIBLE' }));
    const searchCalls = { n: 0 };
    const deps = makeDeps(store, {
      issues: new Map([['TEST-5', mkIssue('TEST-5', 'Done', 8)]]),
      finals: [5, 5, 8, 3, 5],
      searchCalls,
    });
    const out = await resolveDoneIssue('TEST-5', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBeUndefined();
    const row = store.get('fc_1');
    expect(row?.status).toBe('RESOLVED');
    expect(row?.outcome?.hit).toBe(true);
    expect(row?.naivePoints).toBeUndefined();
    expect(searchCalls.n).toBe(0);
    expect(await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID)).toBeUndefined();
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });

  it('T-45: 0 closed issues before cutoff defers PENDING with NO_BASELINE — no throw, no license row', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-6' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-6', mkIssue('TEST-6', 'Done', 5)]]),
      finals: [],
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const out = await resolveDoneIssue('TEST-6', deps);
    expect(out).toEqual({ resolved: 0, voided: 0, deferred: 1 });
    expect(store.get('fc_1')?.status).toBe('PENDING');
    expect(logSpy.mock.calls.some((c) => String(c[0]).includes('NO_BASELINE'))).toBe(true);
    expect(await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID)).toBeUndefined();
    logSpy.mockRestore();
  });

  it('T-46: a second Done after reopen does not re-score — no second event', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-7' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-7', mkIssue('TEST-7', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const first = await resolveDoneIssue('TEST-7', deps);
    expect(first.resolved).toBe(1);
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(1);
    const second = await resolveDoneIssue('TEST-7', deps);
    expect(second).toEqual({ resolved: 0, voided: 0, deferred: 0 });
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(1);
  });

  it('T-47: triple-firing resolveDoneIssue resolves exactly once — one event', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-8' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-8', mkIssue('TEST-8', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    await resolveDoneIssue('TEST-8', deps);
    await resolveDoneIssue('TEST-8', deps);
    await resolveDoneIssue('TEST-8', deps);
    expect(store.get('fc_1')?.status).toBe('RESOLVED');
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(1);
  });

  it('T-48: a seeded RESOLVED row without naivePoints fails licensing closed — new row still RESOLVED, no License row', async () => {
    const store = makeStore();
    // Seeded RESOLVED HIDDEN row WITHOUT naivePoints (legacy/broken row).
    store.seed(
      'fc_seed',
      mkRow({
        issueKey: 'TEST-9a',
        status: 'RESOLVED',
        outcome: { finalPoints: 5, hit: true, brier: 0.0225 },
        resolvedAt: NOW_MS - 2000,
      }),
    );
    store.seed('fc_1', mkRow({ issueKey: 'TEST-9b' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-9b', mkIssue('TEST-9b', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-9b', deps);
    expect(out.resolved).toBe(1);
    expect(out.error).toMatch(/naivePoints/);
    expect(store.get('fc_1')?.status).toBe('RESOLVED');
    expect(await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID)).toBeUndefined();
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });

  it('T-49: full loop — 20 seeded resolved rows + one live Done promotes SHADOW -> ASSISTED with persisted event + license', async () => {
    const store = makeStore();
    const base = Date.parse('2026-11-30T10:00:00.000Z');
    const createdBase = Date.parse('2026-11-30T09:00:00.000Z');
    // fixtureB pattern (license-writer.test.ts): 18 hits conf 0.95
    // (naive 5 for i<10, naive 1 otherwise), 2 misses conf 0.5 naive 5.
    for (let i = 0; i < 20; i++) {
      const hit = i < 18;
      store.seed(
        `seed-${i}`,
        mkRow({
          issueKey: `TEST-10${i}`,
          points: 5,
          confidence: hit ? 0.95 : 0.5,
          status: 'RESOLVED',
          outcome: {
            finalPoints: hit ? 5 : 13,
            hit,
            brier: (hit ? 0.95 - 1 : 0.5) ** 2,
          },
          naivePoints: hit ? (i < 10 ? 5 : 1) : 5,
          created: createdBase,
          resolvedAt: base + i * 60_000,
        }),
      );
    }
    store.seed('fc_live', mkRow({ issueKey: 'TEST-200', points: 5, confidence: 0.85 }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-200', mkIssue('TEST-200', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-200', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBe('ASSISTED');
    expect(out.licenseReason).toBe('PROMOTION_ASSISTED');
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.level).toBe('ASSISTED');
    expect(lic?.n).toBe(21);
    expect(lic?.nLive).toBe(21);
    const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
    expect(events).toHaveLength(1);
    expect(events[0].from).toBe('SHADOW');
    expect(events[0].to).toBe('ASSISTED');
    expect(events[0].reason).toBe('PROMOTION_ASSISTED');
  });
});

describe('resolveDoneIssue 14-day re-promotion block (T-117–T-118)', () => {
  // fixtureB pattern, copied from T-49: 18 hits conf 0.95 (naive 5 for
  // i<10, naive 1 otherwise), 2 misses conf 0.5 naive 5.
  function seedFixtureB(store: FakeStore): void {
    const base = Date.parse('2026-11-30T10:00:00.000Z');
    const createdBase = Date.parse('2026-11-30T09:00:00.000Z');
    for (let i = 0; i < 20; i++) {
      const hit = i < 18;
      store.seed(
        `seed-${i}`,
        mkRow({
          issueKey: `TEST-10${i}`,
          points: 5,
          confidence: hit ? 0.95 : 0.5,
          status: 'RESOLVED',
          outcome: {
            finalPoints: hit ? 5 : 13,
            hit,
            brier: (hit ? 0.95 - 1 : 0.5) ** 2,
          },
          naivePoints: hit ? (i < 10 ? 5 : 1) : 5,
          created: createdBase,
          resolvedAt: base + i * 60_000,
        }),
      );
    }
  }

  async function seedDemotedLicense(
    deps: ReturnType<typeof makeDeps>,
    lastDemotionAt: string,
  ): Promise<void> {
    await deps._licenseStore.saveLicense({
      agentId: AGENT_LABEL,
      categoryId: CATEGORY_ID,
      level: 'ASSISTED',
      n: 20,
      nLive: 20,
      hitRate: 0.9,
      wilsonLow: 0.738933,
      brier: 0.02725,
      bss: 0.697222,
      naiveHit: 0.5,
      lastDemotionAt,
      reason: 'DEMOTION_BRIER',
      updatedAt: lastDemotionAt,
    });
  }

  // Setup guard (T-10b style): the 21-row evidence set genuinely
  // passes AUTONOMOUS, so the only thing standing between ASSISTED and
  // AUTONOMOUS is the cooldown. Fails loudly here if a future fixture
  // edit changes which branch the test exercises.
  async function assertWouldPromote(store: FakeStore, liveKey: string): Promise<void> {
    // Only the 20 seeded RESOLVED rows count here — the live PENDING
    // row has no naivePoints yet, so it is added by hand below (the
    // values the resolution is about to produce) instead of through
    // toResolved.
    const seeded = (await store.listAllByAgent(AGENT_LABEL))
      .filter((e) => e.row.status === 'RESOLVED')
      .map((e) => toResolved(e.row));
    const live: ResolvedForecast = {
      issueKey: liveKey,
      points: 5,
      confidence: 0.85,
      finalPoints: 5,
      hit: true,
      brier: 0.0225,
      mode: 'live',
      visibility: 'HIDDEN',
      naivePoints: 5,
      resolvedAt: NOW.toISOString(),
      createdAt: new Date(NOW_MS - 1000).toISOString(),
    };
    const ev = computeEvidence([...seeded, live], defaultPolicy);
    expect(ev.nLive).toBe(21);
    expect(ev.wilsonLow).toBeGreaterThanOrEqual((ev.naiveHitRate ?? 0) + 0.05);
    expect(ev.bss ?? 0).toBeGreaterThanOrEqual(0.05);
  }

  it('T-117: demotion 13 days ago -> stays ASSISTED, reason COOLDOWN_14D, row + event persisted, lastDemotionAt unchanged', async () => {
    const store = makeStore();
    seedFixtureB(store);
    store.seed('fc_live', mkRow({ issueKey: 'TEST-201', points: 5, confidence: 0.85 }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-201', mkIssue('TEST-201', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    await seedDemotedLicense(deps, '2026-11-18T00:00:00.000Z'); // NOW - 13d
    await assertWouldPromote(store, 'TEST-201');
    const out = await resolveDoneIssue('TEST-201', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBe('ASSISTED');
    expect(out.licenseReason).toBe('COOLDOWN_14D');
    expect(out.error).toBeUndefined();
    // The resolution itself succeeded — only the promotion was blocked.
    expect(store.get('fc_live')?.status).toBe('RESOLVED');
    expect(store.get('fc_live')?.naivePoints).toBe(5);
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.level).toBe('ASSISTED');
    expect(lic?.reason).toBe('COOLDOWN_14D');
    expect(lic?.lastDemotionAt).toBe('2026-11-18T00:00:00.000Z');
    expect(lic?.n).toBe(21);
    expect(lic?.nLive).toBe(21);
    expect(lic?.updatedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(lic?.hitRate).toBeCloseTo(0.904762, 5);
    expect(lic?.wilsonLow).toBeCloseTo(0.749744, 5);
    expect(lic?.bss).toBeCloseTo(0.686382, 5);
    expect(lic?.naiveHit).toBeCloseTo(0.52381, 5);
    const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
    expect(events).toHaveLength(1);
    expect(events[0].from).toBe('ASSISTED');
    expect(events[0].to).toBe('ASSISTED');
    expect(events[0].reason).toBe('COOLDOWN_14D');
  });

  it('T-118: demotion exactly 14 days ago -> promotes to AUTONOMOUS, lastDemotionAt preserved', async () => {
    const store = makeStore();
    seedFixtureB(store);
    store.seed('fc_live', mkRow({ issueKey: 'TEST-202', points: 5, confidence: 0.85 }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-202', mkIssue('TEST-202', 'Done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    await seedDemotedLicense(deps, '2026-11-17T00:00:00.000Z'); // NOW - 14d
    await assertWouldPromote(store, 'TEST-202');
    const out = await resolveDoneIssue('TEST-202', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBe('AUTONOMOUS');
    expect(out.licenseReason).toBe('PROMOTION_AUTONOMOUS');
    expect(out.error).toBeUndefined();
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.level).toBe('AUTONOMOUS');
    expect(lic?.reason).toBe('PROMOTION_AUTONOMOUS');
    expect(lic?.lastDemotionAt).toBe('2026-11-17T00:00:00.000Z');
    expect(lic?.n).toBe(21);
    expect(lic?.nLive).toBe(21);
    expect(lic?.hitRate).toBeCloseTo(0.904762, 5);
    expect(lic?.wilsonLow).toBeCloseTo(0.749744, 5);
    expect(lic?.bss).toBeCloseTo(0.686382, 5);
    expect(lic?.naiveHit).toBeCloseTo(0.52381, 5);
    const events = deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID);
    expect(events).toHaveLength(1);
    expect(events[0].from).toBe('ASSISTED');
    expect(events[0].to).toBe('AUTONOMOUS');
    expect(events[0].reason).toBe('PROMOTION_AUTONOMOUS');
  });
});

describe('actionLicense / actionPropose evidence (T-50–T-53)', () => {
  it('T-50: no License row -> SHADOW, n 0', async () => {
    const res = await actionLicense({});
    expect(res.licenseLevel).toBe('SHADOW');
    expect(res.n).toBe(0);
    expect(String(res.message)).toContain('0 scored forecasts');
  });

  it('T-51: seeded ASSISTED license is returned verbatim, message carries the stored updatedAt', async () => {
    const kvsStore = new KvsLicenseStore();
    await kvsStore.saveLicense({
      agentId: AGENT_LABEL,
      categoryId: CATEGORY_ID,
      level: 'ASSISTED',
      n: 20,
      nLive: 20,
      hitRate: 0.85,
      wilsonLow: 0.7,
      naiveHit: 0.55,
      bss: 0.1,
      updatedAt: '2026-11-30T12:00:00.000Z',
      reason: 'PROMOTION_ASSISTED',
    });
    const res = await actionLicense({});
    expect(res.licenseLevel).toBe('ASSISTED');
    expect(res.n).toBe(20);
    expect(res.status).toBe('OK');
    expect(res.updatedAt).toBe('2026-11-30T12:00:00.000Z');
    expect(String(res.message)).toContain('2026-11-30T12:00:00.000Z');
  });

  it('T-52: 5 PENDING + 0 RESOLVED -> n 0 (PENDING rows never count)', async () => {
    for (let i = 0; i < 5; i++) {
      await saveForecast(
        `fc_${AGENT_LABEL}_TEST-52${i}_${NOW_MS - i * 1000}`,
        mkRow({ issueKey: `TEST-52${i}`, created: NOW_MS - i * 1000 }),
      );
    }
    const res = await actionLicense({});
    expect(res.licenseLevel).toBe('SHADOW');
    expect(res.n).toBe(0);
  });

  it('T-53: actionPropose after a stored ASSISTED license (n 20) reports the real count: 20/20', async () => {
    const kvsStore = new KvsLicenseStore();
    await kvsStore.saveLicense({
      agentId: AGENT_LABEL,
      categoryId: CATEGORY_ID,
      level: 'ASSISTED',
      n: 20,
      nLive: 20,
      updatedAt: '2026-11-30T12:00:00.000Z',
      reason: 'PROMOTION_ASSISTED',
    });
    const res = await actionPropose({
      issueKey: 'TEST-53',
      storyPoints: 5,
      confidence: 0.85,
      rationale: 'test rationale for T-53',
    });
    expect(res.licenseLevel).toBe('ASSISTED');
    expect(String(res.message)).toContain('20/20');
  });
});

describe('sweep (T-54–T-56)', () => {
  it('T-54: PENDING 91d old is voided TTL_EXPIRED; 89d untouched; voided=1 retried=0', async () => {
    const store = makeStore();
    store.seed('fc_old', mkRow({ issueKey: 'TEST-60', created: NOW_MS - 91 * DAY_MS }));
    store.seed('fc_young', mkRow({ issueKey: 'TEST-61', created: NOW_MS - 89 * DAY_MS }));
    const deps = makeDeps(store, { issues: new Map() });
    const out = await runSweep(deps);
    expect(out).toEqual({ voided: 1, retried: 0, resolved: 0 });
    expect(store.get('fc_old')?.status).toBe('VOID');
    expect(store.get('fc_old')?.voidReason).toBe('TTL_EXPIRED');
    expect(store.get('fc_young')?.status).toBe('PENDING');
  });

  it('T-55: a NO_BASELINE-deferred PENDING resolves on the sweep once history exists', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-62' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-62', mkIssue('TEST-62', 'Done', 5)]]),
      finals: [],
    });
    const first = await runSweep(deps);
    expect(first).toEqual({ voided: 0, retried: 1, resolved: 0 });
    expect(store.get('fc_1')?.status).toBe('PENDING');
    deps._setFinals([5, 5, 8, 3, 5]);
    const second = await runSweep(deps);
    expect(second).toEqual({ voided: 0, retried: 1, resolved: 1 });
    expect(store.get('fc_1')?.status).toBe('RESOLVED');
  });

  it('T-56: sweep log line keeps the S4 prefix with counts appended', async () => {
    const store = makeStore();
    const deps = makeDeps(store, { issues: new Map() });
    for (const key of ['TEST-63a', 'TEST-63b', 'TEST-63c']) {
      await onIssueUpdated({ issue: { key }, changelog: { items: [] } }, deps);
    }
    expect(kvsFake.keys('smoke')).toHaveLength(3);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await runSweep(deps);
    const line = logSpy.mock.calls.map((c) => String(c[0])).find((s) => s.startsWith('sweep tick:'));
    expect(line).toBeDefined();
    expect(line as string).toMatch(/^sweep tick: 3 recent trigger markers in KVS/);
    logSpy.mockRestore();
  });
});

describe('live trigger wiring regression (T-61–T-63): Forge passes (event, context)', () => {
  // 1 Dec live bug: Forge invokes trigger handlers as handler(event,
  // context), so onIssueUpdated's `deps = liveDeps()` default never
  // fired — deps was the Forge context, jira undefined, and the TD-3
  // resolution failed with "Cannot read properties of undefined
  // (reading 'getIssue')" (no License row written, T-20-real blocked).
  // Tests always passed explicit fakes, so the default path was never
  // exercised. The guard is effectiveDeps(); T-63 reproduces the live
  // call shape (context as second argument) against the mocked live
  // client and asserts the read is attempted, not TypeError'd.
  const FAKE_FORGE_CONTEXT = {
    installContext: 'ari:cloud:ecosystem::app/7483259f-da0c-424c-a346-e02e2595d902',
    accountId: '712020:00000000-0000-0000-0000-000000000000',
  } as unknown as ResolutionDeps;

  it('T-61: effectiveDeps honours explicitly passed deps carrying a Jira client', () => {
    const store = makeStore();
    const deps = makeDeps(store, { issues: new Map() });
    expect(effectiveDeps(deps)).toBe(deps);
  });

  it('T-62: effectiveDeps falls back to live deps for undefined / {} / a Forge-context-shaped object', () => {
    const bad: Array<ResolutionDeps | undefined> = [
      undefined,
      {} as ResolutionDeps,
      FAKE_FORGE_CONTEXT,
      { jira: undefined } as unknown as ResolutionDeps,
    ];
    for (const candidate of bad) {
      const out = effectiveDeps(candidate);
      expect(typeof out.jira.getIssue).toBe('function');
      expect(typeof out.jira.findEstimateFieldId).toBe('function');
      expect(typeof out.jira.searchClosedIssueFinals).toBe('function');
      expect(typeof out.store.listByIssue).toBe('function');
      expect(out.licenseStore).toBeDefined();
      expect(out.agentLabel).toBe(AGENT_LABEL);
    }
  });

  it('T-63: onIssueUpdated with a Forge-context second arg uses the live client (no getIssue TypeError)', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-90' }));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await onIssueUpdated(
      {
        issue: { key: 'TEST-90' },
        changelog: {
          items: [{ field: 'status', fieldId: 'status', fromString: 'To Do', toString: 'Done' }],
        },
      },
      FAKE_FORGE_CONTEXT,
    );
    const lines = logSpy.mock.calls.map((c) => String(c[0]));
    logSpy.mockRestore();
    // Marker still written, and the resolution attempted a real (mocked)
    // Jira read instead of throwing "reading 'getIssue'".
    expect(kvsFake.keys('smoke')).toHaveLength(1);
    expect(lines.some((l) => l.includes("reading 'getIssue'"))).toBe(false);
    // The mocked live issue has empty fields (no Done category), so the
    // resolution correctly returns early and the forecast stays PENDING.
    expect(store.get('fc_1')?.status).toBe('PENDING');
  });
});

describe('Done-category key regression (T-64–T-65): Jira returns lowercase keys', () => {
  // Live bug #2 (1 Dec): resolve.ts compared the statusCategory KEY to
  // 'Done' (the display NAME). The Jira API returns keys lowercase
  // ('done' / 'indeterminate' / 'new' — proven by the live
  // `transitions` smoke output for TD-2), so the check could never
  // match and TD-2's Done transition resolved nothing, silently. Test
  // fakes passed the display name as the key, masking it.
  it('T-64: statusCategory key "done" (lowercase, as the live API returns) resolves the forecast', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-91' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-91', mkIssue('TEST-91', 'done', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-91', deps);
    expect(out.resolved).toBe(1);
    expect(store.get('fc_1')?.status).toBe('RESOLVED');
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(1);
  });

  it('T-65: statusCategory key "indeterminate" (real key for In Progress) does not resolve', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-92' }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-92', mkIssue('TEST-92', 'indeterminate', 5)]]),
      finals: [5, 5, 8, 3, 5],
    });
    const out = await resolveDoneIssue('TEST-92', deps);
    expect(out).toEqual({ resolved: 0, voided: 0, deferred: 0 });
    expect(store.get('fc_1')?.status).toBe('PENDING');
    expect(deps._licenseStore.listEvents(AGENT_LABEL, CATEGORY_ID)).toHaveLength(0);
  });
});

describe('P0-row evidence regression (T-66–T-68): missing mode/visibility + empty evidence set', () => {
  // Live bug #3 (1 Dec): TD-2's forecast row was written by the P0
  // actionPropose, which stamped neither mode nor visibility (only from
  // P2 Wave 1). The resolve loop defaulted the missing visibility to
  // 'HIDDEN' and resolved the row — but toResolved defaulted it to
  // 'VISIBLE', excluding it from evidence. nTotal hit 0, naiveHitRate
  // came out 0/0 = NaN (the one unguarded rate in computeEvidence),
  // NaN survived `?? undefined`, serialised to null in Forge KVS, and
  // the License write was rejected ("Value for attribute naiveHit
  // cannot be null"). No License row was stored.
  it('T-66: computeEvidence on an empty counted set yields null rates, never NaN', () => {
    const empty = computeEvidence([], defaultPolicy);
    expect(empty.nTotal).toBe(0);
    expect(empty.naiveHitRate).toBeNull();
    expect(Number.isNaN(empty.naiveHitRate as unknown as number)).toBe(false);
    expect(empty.hitRate).toBeNull();
    expect(empty.brier).toBeNull();
    expect(empty.bss).toBeNull();
    expect(empty.ece).toBeNull();
    const visibleOnly: ResolvedForecast[] = [{
      issueKey: 'TEST-93',
      points: 5,
      confidence: 0.85,
      finalPoints: 5,
      hit: true,
      brier: 0.0225,
      mode: 'live',
      visibility: 'VISIBLE',
      naivePoints: 5,
      resolvedAt: NOW.toISOString(),
      createdAt: NOW.toISOString(),
    }];
    const vis = computeEvidence(visibleOnly, defaultPolicy);
    expect(vis.nTotal).toBe(0);
    expect(vis.naiveHitRate).toBeNull();
    expect(Number.isNaN(vis.naiveHitRate as unknown as number)).toBe(false);
  });

  it('T-67: a P0-shaped row (no mode/visibility) resolves AND counts as hidden live evidence', async () => {
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-94', mode: undefined, visibility: undefined }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-94', mkIssue('TEST-94', 'done', 5)]]),
      finals: [5],
    });
    const out = await resolveDoneIssue('TEST-94', deps);
    expect(out.resolved).toBe(1);
    expect(out.licenseLevel).toBe('SHADOW');
    expect(out.licenseReason).toBe('need 19 more');
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.n).toBe(1);
    // Mode defaults to backtest, so the P0 row counts toward n but
    // never toward nLive (conservative).
    expect(lic?.nLive).toBe(0);
    expect(Number.isFinite(lic?.naiveHit)).toBe(true);
    expect(lic?.naiveHit).toBe(1);
    expect(lic?.hitRate).toBe(1);
    expect(lic?.lastDemotionAt).toBeUndefined();
  });

  it('T-68: a P0-shaped row whose naive baseline misses carries a real naiveHit of 0, not NaN/absent', async () => {
    // isHit compares Fibonacci-scale INDEX distance (tolerance 1 step):
    // naive 1 vs final 5 is 3 steps apart (a miss), while naive 3 vs
    // final 5 would be adjacent (a hit) — so the baseline must be [1].
    const store = makeStore();
    store.seed('fc_1', mkRow({ issueKey: 'TEST-95', mode: undefined, visibility: undefined }));
    const deps = makeDeps(store, {
      issues: new Map([['TEST-95', mkIssue('TEST-95', 'done', 5)]]),
      finals: [1],
    });
    const out = await resolveDoneIssue('TEST-95', deps);
    expect(out.resolved).toBe(1);
    const lic = await deps._licenseStore.getLicense(AGENT_LABEL, CATEGORY_ID);
    expect(lic?.n).toBe(1);
    expect(lic?.hitRate).toBe(1);
    expect(lic?.naiveHit).toBe(0);
    expect(Number.isFinite(lic?.naiveHit)).toBe(true);
  });
});
