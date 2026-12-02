// Forge KVS implementation of the LicenseStore seam (P2, plan §3.1).
// Uses the `license` + `license-event` entities from manifest.yml, the
// `agentId#categoryId` key (shared with licenseWriter.ts), and the same
// stripUndefined sparse-attribute rule (D-P2-3 / A1).
//
// KVS entity attributes are scalar only: LicenseEvent.evidence is stored
// as a JSON string, and the event `id` is NOT stored as an attribute —
// the row key IS the event id (`le_<agentId>_<epoch-ms>_<short-random>`).
// Must NOT import anything from src/core (adapters wrap Forge; core
// stays pure — blueprint §4.1).
import kvs, { Sort } from '@forge/kvs';
import type { License, LicenseEvent } from '../../core/domain/types';
import { licenseKey, type LicenseStore } from './licenseWriter';

interface LicenseEventKvsRow {
  agentId: string;
  categoryId: string;
  from: string;
  to: string;
  reason: string;
  evidence: string;
  createdAt: string;
}

// P3: a listed event row carries its id (the row key) plus the parsed
// evidence; the stored row has neither (key IS the id, evidence is a
// JSON string).
function fromKvsEventRow(key: string, row: LicenseEventKvsRow): LicenseEvent {
  return {
    id: key,
    agentId: row.agentId,
    categoryId: row.categoryId,
    from: row.from as LicenseEvent['from'],
    to: row.to as LicenseEvent['to'],
    reason: row.reason,
    evidence: JSON.parse(row.evidence) as Record<string, number>,
    createdAt: row.createdAt,
  };
}

const licenseEntity = () => kvs.entity<License>('license');
const licenseEventEntity = () => kvs.entity<LicenseEventKvsRow>('license-event');

function stripUndefined<T>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export class KvsLicenseStore implements LicenseStore {
  async saveEvent(event: LicenseEvent): Promise<void> {
    // The row key IS the event id (`le_<agentId>_<epoch-ms>_<random>`);
    // a missing id falls back to a generated key in the same format.
    const key =
      event.id !== undefined && event.id !== ''
        ? event.id
        : `le_${event.agentId}_${Date.parse(event.createdAt) || Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await licenseEventEntity().set(
      key,
      stripUndefined({
        agentId: event.agentId,
        categoryId: event.categoryId,
        from: event.from,
        to: event.to,
        reason: event.reason,
        evidence: JSON.stringify(event.evidence),
        createdAt: event.createdAt,
      }),
    );
  }

  async saveLicense(license: License): Promise<void> {
    await licenseEntity().set(licenseKey(license.agentId, license.categoryId), stripUndefined(license));
  }

  async getLicense(agentId: string, categoryId: string): Promise<License | undefined> {
    const row = await licenseEntity().get(licenseKey(agentId, categoryId));
    return row === undefined ? undefined : { ...row };
  }

  // P3: every License row for the category, via the `by-category`
  // index (manifest). The index sorts by updatedAt ASC; the dashboard
  // re-sorts earned-estimator first.
  async listLicenses(categoryId: string): Promise<License[]> {
    const { results } = await licenseEntity()
      .query()
      .index('by-category', { partition: [categoryId] })
      .sort(Sort.ASC)
      .limit(100)
      .getMany();
    return results.map((r) => ({ ...r.value }));
  }

  // P3: license-event rows for the category, newest first (the
  // `by-category` index sorts by createdAt; evidence is parsed back
  // from its stored JSON string, the id is the row key).
  async listEventsByCategory(categoryId: string, limit = 100): Promise<LicenseEvent[]> {
    const { results } = await licenseEventEntity()
      .query()
      .index('by-category', { partition: [categoryId] })
      .sort(Sort.DESC)
      .limit(limit)
      .getMany();
    return results.map((r) => fromKvsEventRow(r.key, r.value));
  }

  // P3: the same events for one agent only (the `by-agent` index).
  // Kept for callers that only care about one agent's history.
  async listEventsByAgent(agentId: string, limit = 100): Promise<LicenseEvent[]> {
    const { results } = await licenseEventEntity()
      .query()
      .index('by-agent', { partition: [agentId] })
      .sort(Sort.DESC)
      .limit(limit)
      .getMany();
    return results.map((r) => fromKvsEventRow(r.key, r.value));
  }
}
