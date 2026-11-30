// Snapshot replay — blueprint §5.3. Frozen signature (freeze doc §2.5):
// snapshot(issue, t): unknown. Replays the changelog backwards from the
// current state to the cutoff t, never leaking data newer than t.
// Input shape (decision D-P1-6): SnapshotIssue {key, fields, changelog?,
// comments?, attachments?, issuelinks?, estimateFieldIds?}.
// Rules: clone the issue; replay changelog newest-first, reverting fields
// changed after t to fromString (delete when fromString is null/undefined);
// drop status / resolution / resolutiondate and estimate fields (name
// pattern + estimateFieldIds); filter comments/attachments/links to
// created <= t; drop the changelog itself from the output (it contains
// post-t values); neutralise fields.updated when it is after t; throw when
// the issue was created after t or t is not a date.
export interface ChangelogItem {
  field?: string;
  fieldId?: string;
  fromString?: string | null;
  toString?: string | null;
  created: string;
}

export interface SnapshotIssue {
  key: string;
  fields: Record<string, unknown>;
  changelog?: ChangelogItem[];
  comments?: Array<Record<string, unknown>>;
  attachments?: Array<Record<string, unknown>>;
  issuelinks?: Array<Record<string, unknown>>;
  estimateFieldIds?: string[];
  [key: string]: unknown;
}

// Conservative by design: any field whose NAME contains "estimate" is
// dropped, even if it is not a story-point field — including
// `timeestimate`/`timeoriginalestimate` (worklog hours, not story points),
// because the estimator must not see effort data either. The pattern is a
// substring match, so `estimateFieldIds` is NOT redundant: it covers
// customfield IDs (e.g. customfield_10016) whose keys contain neither
// "estimate" nor "story point".
const LEAK_FIELD_PATTERN = /^(status|resolution|resolutiondate)$|estimate|story.?point/i;

function isLeakField(key: string, estimateFieldIds: ReadonlySet<string>): boolean {
  return estimateFieldIds.has(key) || LEAK_FIELD_PATTERN.test(key);
}

// A row without a provable created time cannot be proven <= the cutoff,
// so it must not be included — fail closed (throw), consistent with the
// changelog path above, instead of silently dropping it.
function atOrBefore(rows: Array<Record<string, unknown>> | undefined, cutoff: number): Array<Record<string, unknown>> {
  return (rows ?? []).filter((r) => {
    if (typeof r.created !== 'string' || Number.isNaN(Date.parse(r.created))) {
      throw new Error('snapshot: comment/attachment/link has a missing or invalid created date');
    }
    return Date.parse(r.created) <= cutoff;
  });
}

export function snapshot(issue: unknown, t: string): unknown {
  const cutoff = Date.parse(t);
  if (Number.isNaN(cutoff)) throw new Error('snapshot: t must be an ISO date string');
  if (typeof issue !== 'object' || issue === null) throw new Error('snapshot: issue must be an object');
  const input = issue as Partial<SnapshotIssue>;
  if (typeof input.key !== 'string' || input.key.length === 0) {
    throw new Error('snapshot: issue.key is required');
  }
  if (typeof input.fields !== 'object' || input.fields === null || Array.isArray(input.fields)) {
    throw new Error('snapshot: issue.fields must be an object');
  }
  const created = input.fields.created;
  if (typeof created === 'string' && Date.parse(created) > cutoff) {
    throw new Error('snapshot: issue was created after the cutoff');
  }
  const estimateFieldIds = new Set(input.estimateFieldIds ?? []);
  const state = structuredClone(input) as SnapshotIssue;

  // Replay changelog newest-first, reverting post-cutoff changes.
  const items = [...(state.changelog ?? [])].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  for (const item of items) {
    if (Number.isNaN(Date.parse(item.created))) {
      throw new Error('snapshot: changelog item has an invalid created date');
    }
    if (Date.parse(item.created) <= cutoff) continue;
    const field = item.fieldId ?? item.field;
    if (!field) continue;
    if (item.fromString === null || item.fromString === undefined) {
      delete state.fields[field];
    } else {
      state.fields[field] = item.fromString;
    }
  }

  // Drop leakage fields from the snapshot.
  for (const key of Object.keys(state.fields)) {
    if (isLeakField(key, estimateFieldIds)) delete state.fields[key];
  }

  // `updated` after the cutoff reveals post-t activity; neutralise it
  // with the canonical ISO form of the cutoff (the caller's raw string
  // may be non-canonical, e.g. with a +07:00 offset).
  if (typeof state.fields.updated === 'string' && Date.parse(state.fields.updated) > cutoff) {
    state.fields.updated = new Date(cutoff).toISOString();
  }

  // Filter dated collections to the cutoff; drop the changelog itself
  // (it contains post-t values and must never reach the estimator).
  state.comments = atOrBefore(state.comments, cutoff);
  if (state.attachments !== undefined) state.attachments = atOrBefore(state.attachments, cutoff);
  if (state.issuelinks !== undefined) state.issuelinks = atOrBefore(state.issuelinks, cutoff);
  delete state.changelog;
  return state;
}
