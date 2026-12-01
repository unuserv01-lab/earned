// Fixture backfill source (P2, plan §2f step 4, blueprint §13).
// Loads the bundled SAMPLE issues from `fixtures/sample-project/`.
// The fixture file is HAND-WRITTEN synthetic data (not Lebrel, not
// real Jira data): every issue carries the `SAMPLE` marker, and the
// loader REJECTS any issue missing it (T-60) — a fixture row must
// never be mistaken for, or mixed with, a live row. Any P3 display of
// fixture rows carries a SAMPLE banner.
//
// The loader takes parsed JSON (or raw text) instead of reading the
// file itself: Forge has no `fs`, so the caller (a test, or a future
// admin trigger that bundles the JSON) supplies the content.
import type { DataSource, HistoricalIssue } from './types';

export const SAMPLE_MARKER = 'SAMPLE';

interface FixtureIssueJson {
  key?: unknown;
  marker?: unknown;
  fields?: unknown;
  changelog?: unknown;
  comments?: unknown;
  attachments?: unknown;
  issuelinks?: unknown;
}

export function parseFixtureIssues(json: unknown): HistoricalIssue[] {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error('fixtureSource: fixture must be an object');
  }
  const root = json as { marker?: unknown; estimateFieldId?: unknown; issues?: unknown };
  if (root.marker !== SAMPLE_MARKER) {
    throw new Error('fixtureSource: fixture file is missing the SAMPLE marker');
  }
  if (typeof root.estimateFieldId !== 'string' || root.estimateFieldId.length === 0) {
    throw new Error('fixtureSource: fixture is missing estimateFieldId');
  }
  if (!Array.isArray(root.issues)) {
    throw new Error('fixtureSource: fixture has no issues array');
  }
  const estimateFieldId = root.estimateFieldId;
  const out: HistoricalIssue[] = [];
  for (const raw of root.issues as FixtureIssueJson[]) {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error('fixtureSource: fixture issue must be an object');
    }
    // T-60: a fixture row without the SAMPLE marker is rejected, not
    // silently loaded — fixture rows must never mix with live rows.
    if (raw.marker !== SAMPLE_MARKER) {
      throw new Error(
        `fixtureSource: fixture issue ${typeof raw.key === 'string' ? raw.key : '(no key)'} is missing the SAMPLE marker`,
      );
    }
    if (typeof raw.key !== 'string' || raw.key.length === 0) {
      throw new Error('fixtureSource: fixture issue is missing key');
    }
    if (typeof raw.fields !== 'object' || raw.fields === null || Array.isArray(raw.fields)) {
      throw new Error(`fixtureSource: fixture issue ${raw.key} is missing fields`);
    }
    const fields = raw.fields as Record<string, unknown>;
    const finalRaw = fields[estimateFieldId];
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
      throw new Error(`fixtureSource: fixture issue ${raw.key} has no final value / resolution date`);
    }
    const changelog = Array.isArray(raw.changelog) ? (raw.changelog as HistoricalIssue['issue']['changelog']) : undefined;
    out.push({
      key: raw.key,
      issue: {
        key: raw.key,
        fields: { ...fields },
        changelog,
        comments: Array.isArray(raw.comments)
          ? (raw.comments as Array<Record<string, unknown>>)
          : undefined,
        attachments: Array.isArray(raw.attachments)
          ? (raw.attachments as Array<Record<string, unknown>>)
          : undefined,
        issuelinks: Array.isArray(raw.issuelinks)
          ? (raw.issuelinks as Array<Record<string, unknown>>)
          : undefined,
        estimateFieldIds: [estimateFieldId],
      },
      finalPoints: finalRaw,
      resolvedAtMs: Date.parse(resolvedRaw),
      createdMs: Date.parse(createdRaw),
      estimateFieldId,
    });
  }
  out.sort((a, b) => a.resolvedAtMs - b.resolvedAtMs);
  return out;
}

export function createFixtureDataSource(issues: HistoricalIssue[]): DataSource {
  const sorted = [...issues].sort((a, b) => a.resolvedAtMs - b.resolvedAtMs);
  return {
    async listClosedIssues(): Promise<HistoricalIssue[]> {
      return [...sorted];
    },
  };
}

export function loadFixtureSource(jsonText: string): DataSource {
  return createFixtureDataSource(parseFixtureIssues(JSON.parse(jsonText) as unknown));
}
