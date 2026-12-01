// Shared Jira field helpers (P2, plan §2c step 5).
// Extracted from actions.ts so the trigger and the action share one
// implementation. Return contract (changed by the Lebrel trigger-flow
// review, MAJOR — "not configured" vs "empty" were conflated):
// - `null` ONLY when no Story Point field is configured in the project
//   (`listFields` finds nothing). Callers DEFER on this, never void.
// - otherwise `{id, name, value}`; `value` is `undefined` when the
//   field is configured but empty on this issue. Callers void on an
//   empty/non-numeric value (NO_FINAL_VALUE).
import { listFields } from './client';
export async function findEstimateFieldId(issueFields: Record<string, unknown>): Promise<{
  id: string;
  name: string;
  value: unknown;
} | null> {
  const res = (await listFields('Story Point')) as { values?: Array<{ id: string; name: string }> };
  const values = res.values ?? [];
  for (const f of values) {
    if (Object.prototype.hasOwnProperty.call(issueFields, f.id)) {
      return { id: f.id, name: f.name, value: issueFields[f.id] };
    }
  }
  if (values.length > 0) {
    return { id: values[0].id, name: values[0].name, value: undefined };
  }
  return null;
}
