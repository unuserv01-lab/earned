// Jira backfill source (P2, plan §2f, blueprint §4.1/§9.1): lists
// closed issues from the live site and flattens each issue's changelog
// into the per-item shape `snapshot()` expects.
//
// Manual/admin-triggered only (plan §2f step 5) — nothing here runs on
// install or from the sweep. UNVERIFIED against the live dev site
// until the §2g live run: the `/search/jql` endpoint shape and the
// changelog response shape are per the public Atlassian docs, not yet
// proven on this site. A shape mismatch throws (fail-closed), never
// yields an empty or partial history.
import { getChangelog, getIssue, searchIssuesJql } from '../jira/client';
import { buildClosedFinalsJql } from '../jira/jql';
import type { ChangelogItem } from '../../core/backtest/snapshot';
import type { DataSource, HistoricalIssue } from './types';

export interface JiraSourceOptions {
  projectKey: string;
  issueType: string;
  estimateFieldId: string;
  maxResults?: number;
}

function flattenChangelog(raw: unknown): ChangelogItem[] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('jiraSource: unexpected changelog shape');
  }
  const values = (raw as { values?: unknown }).values;
  if (!Array.isArray(values)) throw new Error('jiraSource: changelog has no values array');
  const out: ChangelogItem[] = [];
  for (const history of values) {
    if (typeof history !== 'object' || history === null) {
      throw new Error('jiraSource: unexpected changelog history shape');
    }
    const h = history as { created?: unknown; items?: unknown };
    if (typeof h.created !== 'string' || !Array.isArray(h.items)) {
      throw new Error('jiraSource: unexpected changelog history shape (created/items)');
    }
    for (const item of h.items) {
      if (typeof item !== 'object' || item === null) {
        throw new Error('jiraSource: unexpected changelog item shape');
      }
      const it = item as {
        field?: unknown;
        fieldId?: unknown;
        fromString?: unknown;
        toString?: unknown;
      };
      out.push({
        field: typeof it.field === 'string' ? it.field : undefined,
        fieldId: typeof it.fieldId === 'string' ? it.fieldId : undefined,
        fromString:
          it.fromString === null || typeof it.fromString === 'string'
            ? (it.fromString as string | null)
            : undefined,
        toString:
          it.toString === null || typeof it.toString === 'string'
            ? (it.toString as string | null)
            : undefined,
        created: h.created,
      });
    }
  }
  return out;
}

export function createJiraDataSource(opts: JiraSourceOptions): DataSource {
  const maxResults = opts.maxResults ?? 100;
  return {
    async listClosedIssues(): Promise<HistoricalIssue[]> {
      const jql = buildClosedFinalsJql(opts.projectKey, opts.issueType, Date.now());
      const res = await searchIssuesJql(jql, [opts.estimateFieldId], maxResults);
      const out: HistoricalIssue[] = [];
      for (const found of res.issues) {
        const full = await getIssue(found.key);
        const fields = full.fields;
        const finalRaw = fields[opts.estimateFieldId];
        const resolvedRaw = fields.resolutiondate;
        const createdRaw = fields.created;
        if (
          typeof finalRaw !== 'number' ||
          !Number.isFinite(finalRaw) ||
          finalRaw <= 0 ||
          typeof resolvedRaw !== 'string' ||
          Number.isNaN(Date.parse(resolvedRaw)) ||
          typeof createdRaw !== 'string' ||
          Number.isNaN(Date.parse(createdRaw))
        ) {
          console.log(`jiraSource: skipped ${found.key} (no final value / resolution date)`);
          continue;
        }
        const changelog = flattenChangelog(await getChangelog(found.key));
        out.push({
          key: found.key,
          issue: {
            key: found.key,
            fields: { ...fields },
            changelog,
            estimateFieldIds: [opts.estimateFieldId],
          },
          finalPoints: finalRaw,
          resolvedAtMs: Date.parse(resolvedRaw),
          createdMs: Date.parse(createdRaw),
          estimateFieldId: opts.estimateFieldId,
        });
      }
      out.sort((a, b) => a.resolvedAtMs - b.resolvedAtMs);
      return out;
    },
  };
}
