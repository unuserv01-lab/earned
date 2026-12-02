// EARNED — Forge function wiring (P0 skeleton).
// Handlers live in src/handlers/*; core stays pure (no @forge/* imports).
import Resolver from '@forge/resolver';
import { actionLicense, actionPropose } from './handlers/actions';
import { decideApproval, liveApprovalDeps } from './handlers/approvals';
import { onIssueUpdated, sweep } from './handlers/trigger';
import { liveDashboardDeps } from './handlers/dashboard';
import {
  getApprovalsData,
  getBacktestData,
  getLicensesData,
  getRealityCheckData,
} from './core/dashboard/data';
import { getIssue } from './adapters/jira/client';
import { listForecastsByAgent } from './adapters/storage/ledger';

const resolverDef = new Resolver();

resolverDef.define('getStatus', async () => {
  const forecasts = await listForecastsByAgent('earned-estimator', 100);
  return {
    app: 'earned',
    version: '0.1.0-p0',
    forecasts: forecasts.length,
  };
});

resolverDef.define('getIssue', async (req: { payload?: { issueKey?: string } }) => {
  const issueKey = req.payload?.issueKey;
  if (!issueKey) throw new Error('issueKey required');
  const issue = await getIssue(issueKey);
  const fields = issue.fields as Record<string, unknown>;
  return {
    key: issue.key,
    summary: fields.summary,
    status: (fields.status as { name?: string })?.name,
  };
});

// P3 dashboard resolvers. Pure data functions behind them live in
// src/core/dashboard/data.ts. P5: the `check=dashboard-data` smoke
// check that used to return these same payloads was removed with the
// smoke webtrigger; the data layer was verified live through it in P3
// (2 Dec ~00:40) and P4 (2 Dec ~02:15) before removal. The rendered
// UI is still UNVERIFIED-live.
resolverDef.define('getLicenses', async () => getLicensesData(liveDashboardDeps()));

resolverDef.define('getBacktest', async () => getBacktestData(liveDashboardDeps()));

resolverDef.define('getApprovals', async () => getApprovalsData(liveDashboardDeps()));

resolverDef.define('getRealityCheck', async () => getRealityCheckData(liveDashboardDeps()));

// P4b: approve/reject one pending gate decision (ASSISTED path,
// blueprint §5.4). The handler appends a human verdict record and,
// on approve, writes the estimate to the ticket.
resolverDef.define(
  'decideApproval',
  async (req: { payload?: { decisionId?: string; approve?: boolean } }) => {
    const decisionId = req.payload?.decisionId;
    const approve = req.payload?.approve;
    if (!decisionId || typeof approve !== 'boolean') {
      throw new Error('decisionId and approve are required');
    }
    return decideApproval(decisionId, approve, liveApprovalDeps());
  },
);

// Manifest handler names (index.<export>) must match these exports.
export const resolver = resolverDef.getDefinitions();
export { onIssueUpdated, sweep, actionPropose, actionLicense };
