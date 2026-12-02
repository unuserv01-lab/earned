// P4b tests — approve-to-write handler decideApproval (T-104–T-109).
// The handler takes injected deps (InMemoryGateDecisionStore, a fake
// forecast store, a fake Jira client), so no @forge mocks are needed
// for the handler paths. The one KVS-backed check (T-109, the KVS
// getDecision) uses a minimal @forge/kvs stub — only entity get/set,
// because no query runs against the KVS store in this file.
import { describe, expect, it, vi } from 'vitest';
import { decideApproval, type ApprovalDeps } from '../src/handlers/approvals';
import {
  InMemoryGateDecisionStore,
  KvsGateDecisionStore,
  type GateDecisionStore,
} from '../src/adapters/storage/gateDecisionStore';
import type { GateDecision } from '../src/core/domain/types';
import type { ForecastRow } from '../src/adapters/storage/ledger';

vi.mock('@forge/kvs', () => {
  const rows = new Map<string, Record<string, unknown>>();
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  // Minimal query builder: only the by-forecast index is exercised
  // in this file (listDecisionsByForecast).
  class FakeQueryBuilder {
    private indexName = '';
    private partition: unknown[] = [];
    private sortDir: 'ASC' | 'DESC' = 'ASC';
    private limitN = 100;
    index(name: string, opts?: { partition?: unknown[] }): this {
      this.indexName = name;
      this.partition = opts?.partition ?? [];
      return this;
    }
    sort(dir: 'ASC' | 'DESC'): this {
      this.sortDir = dir;
      return this;
    }
    limit(n: number): this {
      this.limitN = n;
      return this;
    }
    async getMany(): Promise<{
      results: { key: string; value: Record<string, unknown> }[];
      nextCursor?: string;
    }> {
      let entries = [...rows.entries()].map(([key, value]) => ({ key, value: clone(value) }));
      if (this.indexName === 'by-forecast') {
        entries = entries.filter(({ value }) => value.forecastId === this.partition[0]);
        entries.sort((a, b) => {
          const av = a.value.createdAt as string;
          const bv = b.value.createdAt as string;
          const cmp = av < bv ? -1 : av > bv ? 1 : 0;
          return this.sortDir === 'ASC' ? cmp : -cmp;
        });
      }
      return { results: entries.slice(0, this.limitN) };
    }
  }
  return {
    default: {
      entity: () => ({
        async get(key: string): Promise<Record<string, unknown> | undefined> {
          const r = rows.get(key);
          return r === undefined ? undefined : clone(r);
        },
        async set(key: string, value: Record<string, unknown>): Promise<void> {
          rows.set(key, clone(value));
        },
        query: () => new FakeQueryBuilder(),
      }),
    },
    Sort: { ASC: 'ASC', DESC: 'DESC' },
  };
});

const FORECAST_ID = 'fc_earned-estimator_TEST-201_1796083200000';

function mkDecision(over: Partial<GateDecision> & { id: string }): GateDecision {
  return {
    forecastId: FORECAST_ID,
    decision: 'HOLD',
    reasons: ['LICENSE_LEVEL'],
    claimConfidence: 0.85,
    provenHitRate: 0.5,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

function mkForecast(over: Partial<ForecastRow> = {}): ForecastRow {
  return {
    agentLabel: 'earned-estimator',
    issueKey: 'TEST-201',
    points: 5,
    confidence: 0.85,
    status: 'PENDING',
    mode: 'live',
    visibility: 'HIDDEN',
    created: 1796083200000,
    rationale: 'test',
    ...over,
  };
}

function makeJira() {
  const fieldsByIssue = new Map<string, Record<string, unknown>>();
  const writes: Array<{ issueKey: string; fieldId: string; value: unknown }> = [];
  const reads: string[] = [];
  let failWrites = false;
  let storeAsString = false;
  return {
    fieldsByIssue,
    writes,
    reads,
    setFailWrites(v: boolean): void {
      failWrites = v;
    },
    // Jira may return a numeric custom field as a string ("5") —
    // the confirm must still recognise the write (T-122).
    setStoreAsString(v: boolean): void {
      storeAsString = v;
    },
    async getIssue(issueKey: string) {
      reads.push(issueKey);
      return { id: '10001', key: issueKey, fields: { ...(fieldsByIssue.get(issueKey) ?? {}) } };
    },
    async findEstimateFieldId(fields: Record<string, unknown>) {
      if (fields.__noEstimateField === true) return null;
      return { id: 'customfield_10016', name: 'Story Points', value: fields.customfield_10016 };
    },
    async setIssueField(issueKey: string, fieldId: string, value: unknown): Promise<void> {
      if (failWrites) throw new Error('simulated Jira write failure');
      writes.push({ issueKey, fieldId, value });
      const fields = fieldsByIssue.get(issueKey) ?? {};
      fields[fieldId] = storeAsString ? String(value) : value;
      fieldsByIssue.set(issueKey, fields);
    },
  };
}

type JiraFake = ReturnType<typeof makeJira>;

function makeDeps(): {
  deps: ApprovalDeps;
  gateStore: InMemoryGateDecisionStore;
  jira: JiraFake;
  forecasts: Map<string, ForecastRow>;
} {
  const gateStore = new InMemoryGateDecisionStore();
  const jira = makeJira();
  const forecasts = new Map<string, ForecastRow>();
  const deps: ApprovalDeps = {
    gateStore,
    getForecast: async (key: string) => {
      const r = forecasts.get(key);
      return r === undefined ? undefined : { ...r };
    },
    updateForecast: async (key: string, patch: Partial<ForecastRow>) => {
      const old = forecasts.get(key);
      if (old === undefined) throw new Error(`fake forecast store: no row ${key}`);
      forecasts.set(key, { ...old, ...patch });
    },
    jira,
    now: new Date('2026-12-01T00:00:00.000Z'),
  };
  return { deps, gateStore, jira, forecasts };
}

describe('P4b — approve-to-write (T-104–T-109)', () => {
  it('T-104: approve happy path — writes the estimate, forecast VISIBLE, new ALLOW record appended, original HOLD intact', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('APPROVED');
    expect(res.issueKey).toBe('TEST-201');
    expect(res.points).toBe(5);
    expect(jira.writes).toEqual([{ issueKey: 'TEST-201', fieldId: 'customfield_10016', value: 5 }]);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('VISIBLE');
    expect(forecasts.get(FORECAST_ID)?.status).toBe('PENDING');
    // The original HOLD is untouched; the ALLOW is a second record.
    const original = await gateStore.getDecision('gd-hold-1');
    expect(original?.decision).toBe('HOLD');
    expect(original?.reasons).toEqual(['LICENSE_LEVEL']);
    const all = await gateStore.listDecisions();
    expect(all).toHaveLength(2);
    const record = all.find((d) => d.decision === 'ALLOW');
    expect(record).toBeDefined();
    expect(record?.id).toMatch(/^gd-/);
    expect(record?.id).not.toBe('gd-hold-1');
    expect(record?.forecastId).toBe(FORECAST_ID);
    expect(record?.reasons).toEqual(['LICENSE_LEVEL', 'HUMAN_APPROVAL']);
    expect(record?.provenHitRate).toBe(0.5);
    expect(record?.createdAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('T-105: reject — no Jira calls at all, no write, forecast stays HIDDEN, REJECT record appended', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    const res = await decideApproval('gd-hold-1', false, deps);
    expect(res.status).toBe('REJECTED');
    expect(jira.reads).toHaveLength(0);
    expect(jira.writes).toHaveLength(0);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('HIDDEN');
    const all = await gateStore.listDecisions();
    expect(all).toHaveLength(2);
    const record = all.find((d) => d.decision === 'REJECT');
    expect(record?.reasons).toEqual(['LICENSE_LEVEL', 'HUMAN_REJECTION']);
  });

  it('T-106: approve twice — second approve is ALREADY_DECIDED, no second write; deciding the ALLOW record itself is also ALREADY_DECIDED', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    const first = await decideApproval('gd-hold-1', true, deps);
    expect(first.status).toBe('APPROVED');
    expect(jira.writes).toHaveLength(1);
    const second = await decideApproval('gd-hold-1', true, deps);
    expect(second.status).toBe('ALREADY_DECIDED');
    expect(second.reasons).toEqual(['ALREADY_DECIDED']);
    expect(jira.writes).toHaveLength(1);
    const third = await decideApproval(String(first.decisionId), true, deps);
    expect(third.status).toBe('ALREADY_DECIDED');
    expect(jira.writes).toHaveLength(1);
    expect((await gateStore.listDecisions()).length).toBe(2);
  });

  it('T-107: unknown decision id -> DECISION_NOT_FOUND, nothing written, nothing recorded', async () => {
    const { deps, gateStore, jira } = makeDeps();
    const res = await decideApproval('gd-missing', true, deps);
    expect(res.status).toBe('DECISION_NOT_FOUND');
    expect(res.reasons).toEqual(['DECISION_NOT_FOUND']);
    expect(jira.writes).toHaveLength(0);
    expect(await gateStore.listDecisions()).toHaveLength(0);
  });

  it('T-108: approve when the field is already filled -> WRITE_FAILED ALREADY_ESTIMATED, no write, no record appended', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    jira.fieldsByIssue.set('TEST-201', { customfield_10016: 8 });
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('WRITE_FAILED');
    expect(res.reasons).toEqual(['ALREADY_ESTIMATED']);
    expect(jira.writes).toHaveLength(0);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('HIDDEN');
    expect(await gateStore.listDecisions()).toHaveLength(1);
  });

  it('T-109: getDecision round-trip on both stores — saved decision returns verbatim, unknown id returns undefined', async () => {
    const mem = new InMemoryGateDecisionStore();
    await mem.save(mkDecision({ id: 'gd-mem-1' }));
    const fromMem = await mem.getDecision('gd-mem-1');
    expect(fromMem?.decision).toBe('HOLD');
    expect(fromMem?.reasons).toEqual(['LICENSE_LEVEL']);
    expect(await mem.getDecision('gd-missing')).toBeUndefined();
    const kvs = new KvsGateDecisionStore();
    await kvs.save(mkDecision({ id: 'gd-kvs-1' }));
    const fromKvs = await kvs.getDecision('gd-kvs-1');
    expect(fromKvs?.decision).toBe('HOLD');
    expect(fromKvs?.forecastId).toBe(FORECAST_ID);
    expect(fromKvs?.reasons).toEqual(['LICENSE_LEVEL']);
    expect(fromKvs?.provenHitRate).toBe(0.5);
    expect(await kvs.getDecision('gd-missing')).toBeUndefined();
    // P4b review fix (BLOCKER 2): per-forecast listing returns only
    // that forecast's decisions.
    await kvs.save(mkDecision({ id: 'gd-kvs-2', forecastId: 'fc_other_1' }));
    const byForecast = await kvs.listDecisionsByForecast(FORECAST_ID);
    expect(byForecast.map((d) => d.id)).toEqual(['gd-kvs-1']);
    expect(await kvs.listDecisionsByForecast('fc_other_1')).toHaveLength(1);
  });

  it('T-119: sibling check survives 100+ newer decisions — a buried REJECT still decides (BLOCKER 2 regression)', async () => {
    const { deps, gateStore, jira } = makeDeps();
    // The target's HOLD + REJECT are the OLDEST decisions; 101 filler
    // decisions for other forecasts are newer. The old capped
    // listDecisions(100) sibling check would miss the REJECT entirely.
    await gateStore.save(mkDecision({ id: 'gd-hold-1', createdAt: '2026-12-01T00:00:00.000Z' }));
    await gateStore.save(
      mkDecision({ id: 'gd-reject-1', decision: 'REJECT', reasons: ['LICENSE_LEVEL', 'HUMAN_REJECTION'], createdAt: '2026-12-01T00:01:00.000Z' }),
    );
    for (let i = 0; i < 101; i++) {
      await gateStore.save(
        mkDecision({
          id: `gd-filler-${i}`,
          forecastId: `fc_filler_${i}`,
          createdAt: new Date(Date.parse('2026-12-01T02:00:00.000Z') + i * 60_000).toISOString(),
        }),
      );
    }
    expect((await gateStore.listDecisions()).length).toBe(100);
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('ALREADY_DECIDED');
    expect(jira.writes).toHaveLength(0);
  });

  it('T-120: approve whose ALLOW record save fails -> ERROR, estimate written, forecast stays HIDDEN; retry approves via the already-written recovery', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    const throwing: GateDecisionStore = {
      save: async (d) => {
        if (d.decision === 'ALLOW') throw new Error('simulated KVS save failure');
        await gateStore.save(d);
      },
      getDecision: (id) => gateStore.getDecision(id),
      listDecisions: (l) => gateStore.listDecisions(l),
      listDecisionsByForecast: (f) => gateStore.listDecisionsByForecast(f),
    };
    const first = await decideApproval('gd-hold-1', true, { ...deps, gateStore: throwing });
    expect(first.status).toBe('ERROR');
    expect(first.reasons).toEqual(['APPROVAL_NOT_RECORDED']);
    expect(jira.writes).toHaveLength(1);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('HIDDEN');
    expect(await gateStore.listDecisions()).toHaveLength(1);
    // Retry with the working store: the field already holds our
    // points, so the approval is recognised as already written.
    const second = await decideApproval('gd-hold-1', true, deps);
    expect(second.status).toBe('APPROVED');
    expect(jira.writes).toHaveLength(1);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('VISIBLE');
    expect((await gateStore.listDecisions()).length).toBe(2);
  });

  it('T-121: approve when the field already holds exactly the forecast points -> APPROVED without a second write', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    jira.fieldsByIssue.set('TEST-201', { customfield_10016: 5 });
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('APPROVED');
    expect(jira.writes).toHaveLength(0);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('VISIBLE');
    const all = await gateStore.listDecisions();
    expect(all).toHaveLength(2);
    expect(all.find((d) => d.decision === 'ALLOW')?.reasons).toEqual(['LICENSE_LEVEL', 'HUMAN_APPROVAL']);
  });

  it('T-122: Jira returning the written value as a string still confirms (Number coercion, MAJOR 4)', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    jira.setStoreAsString(true);
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('APPROVED');
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('VISIBLE');
  });

  it('T-123: pre-filled numeric string "5" counts as already written (strict numeric read, re-review)', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    jira.fieldsByIssue.set('TEST-201', { customfield_10016: '5' });
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('APPROVED');
    expect(jira.writes).toHaveLength(0);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('VISIBLE');
  });

  it('T-124: pre-filled empty string does NOT count as our points — WRITE_FAILED ALREADY_ESTIMATED (re-review)', async () => {
    const { deps, gateStore, jira, forecasts } = makeDeps();
    await gateStore.save(mkDecision({ id: 'gd-hold-1' }));
    forecasts.set(FORECAST_ID, mkForecast());
    jira.fieldsByIssue.set('TEST-201', { customfield_10016: '' });
    const res = await decideApproval('gd-hold-1', true, deps);
    expect(res.status).toBe('WRITE_FAILED');
    expect(res.reasons).toEqual(['ALREADY_ESTIMATED']);
    expect(jira.writes).toHaveLength(0);
    expect(forecasts.get(FORECAST_ID)?.visibility).toBe('HIDDEN');
    expect((await gateStore.listDecisions()).length).toBe(1);
  });
});
