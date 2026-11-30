// Forge KVS (Custom Entity Store) ledger — @forge/kvs, verified against the
// installed package types (v1.6.5). Entities are declared in manifest.yml.
import kvs, { Sort, WhereConditions } from '@forge/kvs';

export interface ForecastRow {
  agentLabel: string;
  issueKey: string;
  points: number;
  confidence: number;
  status: string;
  created: number;
}

export interface SmokeRow {
  kind: string;
  ref: string;
  payload: string;
  created: number;
}

const forecastEntity = () => kvs.entity<ForecastRow>('forecast');
const smokeEntity = () => kvs.entity<SmokeRow>('smoke');

export async function saveForecast(key: string, row: ForecastRow): Promise<void> {
  await forecastEntity().set(key, row);
}

export async function listForecastsByAgent(
  agentLabel: string,
  limit = 100,
): Promise<ForecastRow[]> {
  const { results } = await forecastEntity()
    .query()
    .index('by-agent', { partition: [agentLabel] })
    .sort(Sort.ASC)
    .limit(limit)
    .getMany();
  return results.map((r) => r.value);
}

export async function listForecastsByIssue(
  issueKey: string,
  limit = 100,
): Promise<ForecastRow[]> {
  const { results } = await forecastEntity()
    .query()
    .index('by-issue', { partition: [issueKey] })
    .sort(Sort.ASC)
    .limit(limit)
    .getMany();
  return results.map((r) => r.value);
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
  return results.map((r) => r.value);
}
