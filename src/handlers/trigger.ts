// Trigger + scheduled sweep handlers (blueprint §5.2, §5.5).
// P0: the issue-updated trigger records a marker in KVS (the `smoke`
// entity — KEPT after the P5 smoke-webtrigger removal; the marker is
// the trigger's own delivery record, and nothing reads it now).
// P2: after the marker, a Done-category transition resolves PENDING
// forecasts and runs licensing (resolve.ts, plan §2c); the sweep voids
// expired forecasts and retries deferred resolutions (plan §2e).
// The marker log line and the smoke-row write are preserved verbatim
// for S4. Resolution failures are logged, never thrown — the marker is
// already saved and a resolution failure must not fail event delivery.
import { getIssue, searchIssuesJql } from '../adapters/jira/client';
import { findEstimateFieldId } from '../adapters/jira/fields';
import { buildClosedFinalsJql } from '../adapters/jira/jql';
import {
  listAllForecastEntriesByAgent,
  listForecastEntriesByIssue,
  listSmokeMarkers,
  saveSmokeMarker,
  updateForecast,
} from '../adapters/storage/ledger';
import { KvsLicenseStore } from '../adapters/storage/kvsLicenseStore';
import {
  AGENT_LABEL,
  resolveDoneIssue,
  runSweep,
  type ResolutionDeps,
  type SweepDeps,
} from './resolve';

interface ChangelogItem {
  field?: string;
  fieldId?: string;
  fromString?: string | null;
  toString?: string | null;
}

interface TriggerEvent {
  issue?: { key?: string; id?: string };
  changelog?: { items?: ChangelogItem[] };
  [key: string]: unknown;
}

// Re-exported so existing callers (and T-28) keep importing the JQL
// builder from the trigger module; the implementation lives in
// src/adapters/jira/jql.ts so the backfill source can share it.
export { buildClosedFinalsJql };

// Live dependencies for the Forge runtime: real Jira reads (asApp),
// real KVS ledger rows, and the real KVS license store.
function liveDeps(now = new Date()): SweepDeps {
  return {
    jira: {
      getIssue,
      findEstimateFieldId,
      searchClosedIssueFinals: async ({ projectKey, issueType, estimateFieldId, beforeMs, maxResults }) => {
        const jql = buildClosedFinalsJql(projectKey, issueType, beforeMs);
        const res = await searchIssuesJql(jql, [estimateFieldId], maxResults);
        const finals: number[] = [];
        for (const issue of res.issues) {
          const v = issue.fields[estimateFieldId];
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) finals.push(v);
        }
        return finals;
      },
    },
    store: {
      listByIssue: listForecastEntriesByIssue,
      update: updateForecast,
      listAllByAgent: listAllForecastEntriesByAgent,
    },
    licenseStore: new KvsLicenseStore(),
    agentLabel: AGENT_LABEL,
    now,
    listMarkers: listSmokeMarkers,
  };
}

// Forge invokes trigger handlers as handler(event, context): the second
// argument is the Forge context object, never our deps. A default
// parameter (`deps = liveDeps()`) never fires because context is a
// defined object — so the live TD-3 resolution ran with deps = context,
// jira undefined, and failed with "Cannot read properties of undefined
// (reading 'getIssue')" (1 Dec). Only honour a second argument that
// actually carries a Jira client (the tests' explicit fakes); anything
// else — including a Forge context — falls back to the live deps.
export function effectiveDeps(deps?: ResolutionDeps): ResolutionDeps {
  return deps && typeof deps.jira?.getIssue === 'function' ? deps : liveDeps();
}

export async function onIssueUpdated(
  event: TriggerEvent,
  deps?: ResolutionDeps,
): Promise<void> {
  const issueKey = event?.issue?.key ?? 'unknown';
  const items = event?.changelog?.items ?? [];
  const statusItem = items.find((i) => i.field === 'status' || i.fieldId === 'status');
  const marker = {
    at: new Date().toISOString(),
    issueKey,
    itemCount: items.length,
    statusFrom: (statusItem?.fromString as string) ?? null,
    statusTo: (statusItem?.toString as string) ?? null,
    eventKeys: Object.keys(event ?? {}),
  };
  console.log(`onIssueUpdated ${issueKey}: ${JSON.stringify(marker)}`);
  await saveSmokeMarker(`trigger-${issueKey}-${Date.now()}`, {
    kind: 'trigger',
    ref: issueKey,
    payload: JSON.stringify(marker),
    created: Date.now(),
  });
  if (!statusItem) return;
  try {
    await resolveDoneIssue(issueKey, effectiveDeps(deps));
  } catch (e) {
    console.log(`onIssueUpdated ${issueKey}: resolution failed: ${(e as Error).message}`);
  }
}

export async function sweep(): Promise<void> {
  await runSweep(liveDeps());
}
