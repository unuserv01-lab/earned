// JQL builder for "closed issues before a cutoff" (P2, plan §2c step 7).
// Pure function, no Forge imports: shared by the trigger's live naive
// baseline search and the Jira backfill source.
//
// The date-time literal is minute-precision ("YYYY-MM-DD HH:mm") — the
// truncation is CONSERVATIVE: it excludes up to 59 s of history before
// the cutoff and can never include post-cutoff data (Lebrel trigger-flow
// review, BLOCKER 1 — verified fail-safe, kept). Project key and issue
// type are quoted and escaped: an issue type name with a space or a
// quote (e.g. `Bug "Fix"`) must not break the query (review, MAJOR).
export function buildClosedFinalsJql(
  projectKey: string,
  issueType: string,
  beforeMs: number,
): string {
  const before = new Date(beforeMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const jqlDate =
    `${before.getUTCFullYear()}-${pad(before.getUTCMonth() + 1)}-${pad(before.getUTCDate())} ` +
    `${pad(before.getUTCHours())}:${pad(before.getUTCMinutes())}`;
  const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return (
    `project = "${esc(projectKey)}" AND issuetype = "${esc(issueType)}" AND statusCategory = Done ` +
    `AND resolved <= "${jqlDate}" ORDER BY resolved DESC`
  );
}
