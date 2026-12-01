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
import kvs from '@forge/kvs';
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
}
