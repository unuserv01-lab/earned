// EARNED — Forge function wiring (P0 skeleton).
// Handlers live in src/handlers/*; core stays pure (no @forge/* imports).
import Resolver from '@forge/resolver';
import { actionLicense, actionPropose } from './handlers/actions';
import { onIssueUpdated, sweep } from './handlers/trigger';
import { smoke } from './handlers/smoke';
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

// Manifest handler names (index.<export>) must match these exports.
export const resolver = resolverDef.getDefinitions();
export { onIssueUpdated, sweep, actionPropose, actionLicense, smoke };
