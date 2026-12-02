// Two-step license writer (R-P1-1, brief §2 conditions 5–7).
// Pure TypeScript, no @forge/* imports: the real Forge KVS implementation
// is P2 work and implements the LicenseStore seam defined here.
//
// Ordering rule (proposal §2.2): the LicenseEvent row is written FIRST,
// then the License row. If the License write fails, the stored License
// still shows the OLD level and OLD reason — self-consistent, no level
// from the failed evaluation — while the latest event transiently carries
// the NEW reason (test T-19b). The next successful transaction restores
// the invariant (test T-19).
import type { License, LicenseEvent } from '../../core/domain/types';

// Storage seam for license writes. P2 provides the Forge KVS
// implementation; tests use InMemoryLicenseStore below.
export interface LicenseStore {
  saveEvent(event: LicenseEvent): Promise<void>;
  saveLicense(license: License): Promise<void>;
  getLicense(agentId: string, categoryId: string): Promise<License | undefined>;
  // P3 (dashboard): list every License row for a category (one per
  // agent) and the license-event rows for a category, newest first.
  listLicenses(categoryId: string): Promise<License[]>;
  listEventsByCategory(categoryId: string, limit?: number): Promise<LicenseEvent[]>;
  // P3 (dashboard fallback): events for one agent only, via the
  // `license-event/by-agent` index. Used when `by-category` is still
  // CREATING — the by-agent index has been ACTIVE since P2.
  listEventsByAgent(agentId: string, limit?: number): Promise<LicenseEvent[]>;
}

export interface WriteLicenseChangeOptions {
  /**
   * Fault-injection seam (tests only): called after the event row is
   * saved and before the License row is written. If it throws, the
   * License write is skipped — simulating the T-19b failure window
   * ("event written, License write fails") against the REAL writer,
   * not a mock that can drift.
   */
  failAfterEvent?: () => void | Promise<void>;
}

export async function writeLicenseChange(
  store: LicenseStore,
  event: LicenseEvent,
  license: License,
  opts: WriteLicenseChangeOptions = {},
): Promise<void> {
  await store.saveEvent(event);
  if (opts.failAfterEvent) await opts.failAfterEvent();
  await store.saveLicense(license);
}

export function licenseKey(agentId: string, categoryId: string): string {
  return `${agentId}#${categoryId}`;
}

// Drop `undefined`-valued attributes on save (a shallow copy): the stored
// row carries only present values, never a `null` placeholder.
function stripUndefined(row: License): License {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) out[k] = v;
  }
  return out as unknown as License;
}

// In-memory LicenseStore for tests. It mirrors the sparse-attribute
// behaviour the real KVS writer must have (proposal A1): a License with
// `lastDemotionAt: undefined` round-trips as "attribute absent, not null"
// (test T-20).
//
// NOTE: T-20 passes against this store in CI. The run against real Forge
// KVS is a P2 gate — A1 is UNVERIFIED against real KVS until then, and
// the writer must not land in production before that run is green
// (brief §2 condition 7).
export class InMemoryLicenseStore implements LicenseStore {
  private licenses = new Map<string, License>();
  private events: LicenseEvent[] = [];

  async saveEvent(event: LicenseEvent): Promise<void> {
    // Copy `evidence` too: a shallow spread would share the caller's
    // object by reference, letting a later mutation corrupt stored
    // history (Lebrel R-P1-1 review F4). `evidence` is flat
    // (Record<string, number>), so one level suffices.
    this.events.push({ ...event, evidence: { ...event.evidence } });
  }

  async saveLicense(license: License): Promise<void> {
    this.licenses.set(licenseKey(license.agentId, license.categoryId), stripUndefined(license));
  }

  async getLicense(agentId: string, categoryId: string): Promise<License | undefined> {
    const row = this.licenses.get(licenseKey(agentId, categoryId));
    return row === undefined ? undefined : { ...row };
  }

  // P3: every License row for the category, in no particular order
  // (the dashboard sorts earned-estimator first).
  async listLicenses(categoryId: string): Promise<License[]> {
    return [...this.licenses.values()]
      .filter((l) => l.categoryId === categoryId)
      .map((l) => ({ ...l }));
  }

  // P3: events for the category, newest first, capped at `limit`.
  // (Named listEventsByCategory: the older test helper listEvents
  // takes (agentId, categoryId) and stays untouched.)
  async listEventsByCategory(categoryId: string, limit = 100): Promise<LicenseEvent[]> {
    return this.events
      .filter((e) => e.categoryId === categoryId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      .slice(0, limit)
      .map((e) => ({ ...e, evidence: { ...e.evidence } }));
  }

  // P3: events for one agent only, newest first, capped at `limit`.
  // (The KVS implementation reads the `by-agent` index.)
  async listEventsByAgent(agentId: string, limit = 100): Promise<LicenseEvent[]> {
    return this.events
      .filter((e) => e.agentId === agentId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      .slice(0, limit)
      .map((e) => ({ ...e, evidence: { ...e.evidence } }));
  }

  // Test helper: the latest stored event for (agentId, categoryId), if any.
  getLatestEvent(agentId: string, categoryId: string): LicenseEvent | undefined {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i] as LicenseEvent;
      if (e.agentId === agentId && e.categoryId === categoryId) {
        return { ...e, evidence: { ...e.evidence } }; // copy evidence (F4)
      }
    }
    return undefined;
  }

  // Test helper: all stored events for (agentId, categoryId), oldest first.
  listEvents(agentId: string, categoryId: string): LicenseEvent[] {
    return this.events
      .filter((e) => e.agentId === agentId && e.categoryId === categoryId)
      .map((e) => ({ ...e, evidence: { ...e.evidence } }));
  }
}
