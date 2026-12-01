// Forge KVS (Custom Entity Store) ledger — @forge/kvs, verified against the
// installed package types (v1.6.5). Entities are declared in manifest.yml.
//
// P2 (plan §2b): ForecastRow carries the full domain fields; keys are
// unified on underscores (D-P2-2); optional attributes are omitted when
// undefined, never written as null (D-P2-3, A1); evidence reads page
// through the KVS cursor until exhausted (D-P2-4).
//
// KVS entity attributes are scalar only (D-P2-7): ForecastRow.outcome
// (nested {finalPoints, hit, brier}) is stored as a JSON string in the
// `outcome` attribute; this module converts on save/read. Same rule as
// LicenseEvent.evidence (plan §2b).
import kvs, { Sort, WhereConditions } from '@forge/kvs';

export interface ForecastRow {
  agentLabel: string;
  issueKey: string;
  points: number;
  confidence: number;
  status: string;
  created: number;
  rationale?: string;
  contractHash?: string;
  visibility?: 'HIDDEN' | 'VISIBLE';
  mode?: 'live' | 'backtest' | 'shadow';
  resolvedAt?: number;
  outcome?: { finalPoints: number; hit: boolean; brier: number };
  naivePoints?: number;
  voidReason?: string;
}

export interface ForecastEntry {
  key: string;
  row: ForecastRow;
}

export interface SmokeRow {
  kind: string;
  ref: string;
  payload: string;
  created: number;
}

// Full locked contract body, persisted in the `contract` entity keyed by
// its hash (plan §2a/§2b) so an audit can reconstruct what was locked.
// The frozen OutcomeContract type stores the hash, not the body.
export interface ContractBody {
  categoryId: string;
  version: number;
  scale: number[];
  tolerance: number;
  resolution: string;
  finalValueSource: string;
  ttlDays: number;
  requireEmptyFieldAtLock: boolean;
  lockedAt: string;
}

// KVS row shapes (scalar attributes only). `outcome` / `scale` are JSON
// strings on the wire; the conversion lives in toKvsRow/fromKvsRow and
// toContractKvsRow/fromContractKvsRow below.
interface ForecastKvsRow extends Omit<ForecastRow, 'outcome'> {
  outcome?: string;
}

interface ContractKvsRow extends Omit<ContractBody, 'scale'> {
  scale: string;
}

const forecastEntity = () => kvs.entity<ForecastKvsRow>('forecast');
const smokeEntity = () => kvs.entity<SmokeRow>('smoke');
const contractEntity = () => kvs.entity<ContractKvsRow>('contract');

function stripUndefined<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function toKvsRow(row: ForecastRow): ForecastKvsRow {
  const { outcome, ...rest } = row;
  return stripUndefined({
    ...rest,
    outcome: outcome === undefined ? undefined : JSON.stringify(outcome),
  });
}

function fromKvsRow(kvsRow: ForecastKvsRow): ForecastRow {
  const { outcome, ...rest } = kvsRow;
  if (outcome === undefined) return { ...rest };
  return {
    ...rest,
    outcome: JSON.parse(outcome) as ForecastRow['outcome'],
  };
}

function toContractKvsRow(body: ContractBody): ContractKvsRow {
  return stripUndefined({ ...body, scale: JSON.stringify(body.scale) });
}

function fromContractKvsRow(kvsRow: ContractKvsRow): ContractBody {
  return { ...kvsRow, scale: JSON.parse(kvsRow.scale) as number[] };
}

export async function saveForecast(key: string, row: ForecastRow): Promise<void> {
  await forecastEntity().set(key, toKvsRow(row));
}

export async function getForecast(key: string): Promise<ForecastRow | undefined> {
  const kvsRow = await forecastEntity().get(key);
  return kvsRow === undefined ? undefined : fromKvsRow(kvsRow);
}

// Merge `patch` over the stored row (undefined patch values leave the
// stored value untouched — they never delete an attribute).
export async function updateForecast(key: string, patch: Partial<ForecastRow>): Promise<void> {
  const existing = await getForecast(key);
  if (existing === undefined) throw new Error(`updateForecast: no forecast row at key ${key}`);
  await saveForecast(key, { ...existing, ...stripUndefined(patch) });
}

export async function listForecastsByAgent(
  agentLabel: string,
  limit = 100,
): Promise<ForecastRow[]> {
  const entries = await listForecastEntriesByAgent(agentLabel, limit);
  return entries.map((e) => e.row);
}

export async function listForecastsByIssue(
  issueKey: string,
  limit = 100,
): Promise<ForecastRow[]> {
  const entries = await listForecastEntriesByIssue(issueKey, limit);
  return entries.map((e) => e.row);
}

export async function listForecastEntriesByAgent(
  agentLabel: string,
  limit = 100,
): Promise<ForecastEntry[]> {
  const { results } = await forecastEntity()
    .query()
    .index('by-agent', { partition: [agentLabel] })
    .sort(Sort.ASC)
    .limit(limit)
    .getMany();
  return results.map((r) => ({ key: r.key, row: fromKvsRow(r.value) }));
}

export async function listForecastEntriesByIssue(
  issueKey: string,
  limit = 100,
): Promise<ForecastEntry[]> {
  const { results } = await forecastEntity()
    .query()
    .index('by-issue', { partition: [issueKey] })
    .sort(Sort.ASC)
    .limit(limit)
    .getMany();
  return results.map((r) => ({ key: r.key, row: fromKvsRow(r.value) }));
}

// Paged evidence read (D-P2-4): iterate the KVS cursor until exhausted,
// so an evidence set larger than the 100-row page is never silently
// truncated (a truncation would corrupt Wilson/Brier denominators).
export async function listAllForecastEntriesByAgent(agentLabel: string): Promise<ForecastEntry[]> {
  const out: ForecastEntry[] = [];
  let cursor: string | undefined;
  do {
    const page = forecastEntity().query().index('by-agent', { partition: [agentLabel] }).sort(Sort.ASC).limit(100);
    const { results, nextCursor } = await (cursor === undefined
      ? page.getMany()
      : page.cursor(cursor).getMany());
    out.push(...results.map((r) => ({ key: r.key, row: fromKvsRow(r.value) })));
    cursor = nextCursor;
  } while (cursor !== undefined);
  return out;
}

export async function listAllForecastsByAgent(agentLabel: string): Promise<ForecastRow[]> {
  const entries = await listAllForecastEntriesByAgent(agentLabel);
  return entries.map((e) => e.row);
}

export async function saveContract(hash: string, body: ContractBody): Promise<void> {
  await contractEntity().set(hash, toContractKvsRow(body));
}

export async function getContract(hash: string): Promise<ContractBody | undefined> {
  const kvsRow = await contractEntity().get(hash);
  return kvsRow === undefined ? undefined : fromContractKvsRow(kvsRow);
}

export async function saveSmokeMarker(key: string, row: SmokeRow): Promise<void> {
  await smokeEntity().set(key, row);
}

export async function listSmokeMarkers(kind: string, limit = 100): Promise<SmokeRow[]> {
  const { results } = await smokeEntity()
    .query()
    .index('by-kind', { partition: [kind] })
    .sort(Sort.DESC)
    .limit(limit)
    .getMany();
  return results.map((r) => r.value);
}

export async function queryForecastsCreatedAfter(
  agentLabel: string,
  createdAfter: number,
  limit = 100,
): Promise<ForecastRow[]> {
  const { results } = await forecastEntity()
    .query()
    .index('by-agent', { partition: [agentLabel] })
    .where(WhereConditions.greaterThan(createdAfter))
    .sort(Sort.ASC)
    .limit(limit)
    .getMany();
  return results.map((r) => fromKvsRow(r.value));
}
