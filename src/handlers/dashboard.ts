// Live dashboard deps (P3): the Forge-runtime wiring for the four
// dashboard data functions. Shared by the resolvers in src/index.ts.
// (The removed `check=dashboard-data` smoke check used to read
// through these same queries — that is why they live here, not in
// the handler.)
import { listAllForecastEntriesByAgent } from '../adapters/storage/ledger';
import { KvsGateDecisionStore } from '../adapters/storage/gateDecisionStore';
import { KvsLicenseStore } from '../adapters/storage/kvsLicenseStore';
import { SAMPLE_FIXTURE_JSON } from '../adapters/datasource/sampleFixtureData';
import { PROMOTION_FIXTURE_JSON } from '../adapters/datasource/promotionFixtureData';
import { DASHBOARD_AGENT_LABEL, type DashboardDeps } from '../core/dashboard/data';

export function liveDashboardDeps(): DashboardDeps {
  return {
    licenseStore: new KvsLicenseStore(),
    gateStore: new KvsGateDecisionStore(),
    listForecastEntries: () => listAllForecastEntriesByAgent(DASHBOARD_AGENT_LABEL),
    sampleFixture: SAMPLE_FIXTURE_JSON,
    promotionFixture: PROMOTION_FIXTURE_JSON,
  };
}
