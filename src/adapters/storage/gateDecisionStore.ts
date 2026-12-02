// Gate-decision store (P3, dashboard Approvals tab).
// The `gate-decision` entity existed in manifest.yml since P0, but
// nothing ever wrote to it or listed it: gate() (core/licensing) is
// pure and no handler persists its result yet, so the live list is
// EMPTY until a writer lands. This store provides the read side the
// dashboard needs plus a save for the future writer; it invents no
// decisions.
//
// KVS rules (same as license-event, D-P2-3 / A1): `reasons` is stored
// as a JSON string, the row key IS the decision id, optional
// attributes are omitted when undefined, never written as null.
// Listing queries one `by-decision` partition per decision value and
// merges — an entity query REQUIRES an index, and the decision value
// is the only partition shared by every decision row.
import kvs, { Sort } from '@forge/kvs';
import type { GateDecision, GateDecisionValue } from '../../core/domain/types';

export const GATE_DECISION_VALUES: GateDecisionValue[] = ['ALLOW', 'HOLD', 'SHADOW_ONLY', 'REJECT'];

interface GateDecisionKvsRow {
  forecastId: string;
  decision: string;
  reasons: string;
  claimConfidence: number;
  provenHitRate?: number;
  createdAt: string;
}

const gateDecisionEntity = () => kvs.entity<GateDecisionKvsRow>('gate-decision');

function stripUndefined<T>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function fromKvsRow(key: string, row: GateDecisionKvsRow): GateDecision {
  return {
    id: key,
    forecastId: row.forecastId,
    decision: row.decision as GateDecisionValue,
    reasons: JSON.parse(row.reasons) as string[],
    claimConfidence: row.claimConfidence,
    ...(row.provenHitRate !== undefined ? { provenHitRate: row.provenHitRate } : {}),
    createdAt: row.createdAt,
  };
}

export interface GateDecisionStore {
  save(decision: GateDecision): Promise<void>;
  getDecision(id: string): Promise<GateDecision | undefined>;
  listDecisions(limit?: number): Promise<GateDecision[]>;
  // P4b review fix (BLOCKER 2): every decision for one forecast,
  // oldest first. The sibling check in decideApproval MUST use this,
  // never the capped global list — listDecisions(100) returns the
  // newest 100 across ALL forecasts, so a forecast's verdict can fall
  // out of the window and be decided twice.
  listDecisionsByForecast(forecastId: string): Promise<GateDecision[]>;
}

export class KvsGateDecisionStore implements GateDecisionStore {
  async save(decision: GateDecision): Promise<void> {
    await gateDecisionEntity().set(
      decision.id,
      stripUndefined({
        forecastId: decision.forecastId,
        decision: decision.decision,
        reasons: JSON.stringify(decision.reasons),
        claimConfidence: decision.claimConfidence,
        provenHitRate: decision.provenHitRate,
        createdAt: decision.createdAt,
      }),
    );
  }

  async getDecision(id: string): Promise<GateDecision | undefined> {
    const row = await gateDecisionEntity().get(id);
    return row === undefined ? undefined : fromKvsRow(id, row);
  }

  async listDecisionsByForecast(forecastId: string): Promise<GateDecision[]> {
    // limit 100 is a per-forecast bound, not a window over all
    // decisions: one forecast gets at most one gate decision plus at
    // most one human verdict (further clicks return ALREADY_DECIDED
    // without saving; superseded re-proposals get new forecastIds).
    // 100 is a 30x+ margin, so no verdict can fall out of the list.
    const { results } = await gateDecisionEntity()
      .query()
      .index('by-forecast', { partition: [forecastId] })
      .sort(Sort.ASC)
      .limit(100)
      .getMany();
    return results.map((r) => fromKvsRow(r.key, r.value));
  }

  async listDecisions(limit = 100): Promise<GateDecision[]> {
    const out: GateDecision[] = [];
    for (const value of GATE_DECISION_VALUES) {
      const { results } = await gateDecisionEntity()
        .query()
        .index('by-decision', { partition: [value] })
        .sort(Sort.DESC)
        .limit(limit)
        .getMany();
      out.push(...results.map((r) => fromKvsRow(r.key, r.value)));
    }
    // Newest first across all decision values, capped at `limit`.
    out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return out.slice(0, limit);
  }
}

// In-memory GateDecisionStore for tests. Mirrors the KVS store's
// sparse-attribute behaviour (provenHitRate absent stays absent).
export class InMemoryGateDecisionStore implements GateDecisionStore {
  private decisions: GateDecision[] = [];

  async save(decision: GateDecision): Promise<void> {
    this.decisions.push({ ...decision, reasons: [...decision.reasons] });
  }

  async getDecision(id: string): Promise<GateDecision | undefined> {
    const found = this.decisions.find((d) => d.id === id);
    return found === undefined ? undefined : { ...found, reasons: [...found.reasons] };
  }

  async listDecisionsByForecast(forecastId: string): Promise<GateDecision[]> {
    return [...this.decisions]
      .filter((d) => d.forecastId === forecastId)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      .map((d) => ({ ...d, reasons: [...d.reasons] }));
  }

  async listDecisions(limit = 100): Promise<GateDecision[]> {
    return [...this.decisions]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      .slice(0, limit)
      .map((d) => ({ ...d, reasons: [...d.reasons] }));
  }
}
