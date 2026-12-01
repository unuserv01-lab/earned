// Jira REST client via asApp() — the app acts with its own identity.
// No user credentials involved. Used by actions, triggers and the P0 smoke
// harness (which is removed before submission).
//
// NOTE on `route`: the @forge/api route tag rejects interpolated values that
// contain `/` or `?` (path-manipulation guard). Every call below therefore
// builds its route inline with literal segments; query strings go through
// URLSearchParams interpolation.
import api, { route } from '@forge/api';
import type { RequestInit as ForgeRequestInit, Response as ForgeResponse } from '@forge/api';

export interface JiraIssue {
  id: string;
  key: string;
  fields: Record<string, unknown>;
}

async function asJson(res: ForgeResponse): Promise<unknown> {
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Jira ${res.status}: ${t.slice(0, 500)}`);
  }
  return res.json() as Promise<unknown>;
}

async function call(
  method: string,
  url: unknown,
  body?: unknown,
): Promise<unknown> {
  const init: ForgeRequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const res = await api.asApp().requestJira(url as never, init);
  // Jira returns 204 No Content for successful PUT/POST writes (e.g. issue
  // update, transition) — there is no body to parse.
  if (res.status === 204) return { ok: true };
  return asJson(res);
}

export async function listProjects(): Promise<unknown> {
  const params = new URLSearchParams({ maxResults: '50' });
  return call('GET', route`/rest/api/3/project/search?${params}`);
}

export async function getIssue(issueKey: string): Promise<JiraIssue> {
  return call('GET', route`/rest/api/3/issue/${issueKey}`) as Promise<JiraIssue>;
}

export async function getChangelog(issueKey: string): Promise<unknown> {
  const params = new URLSearchParams({ maxResults: '100' });
  return call('GET', route`/rest/api/3/issue/${issueKey}/changelog?${params}`);
}

export async function listFields(query: string): Promise<unknown> {
  const params = new URLSearchParams({ query, maxResults: '50' });
  return call('GET', route`/rest/api/3/field/search?${params}`);
}

// JQL search (P2, plan §2c step 7): closed issues for the naive
// baseline. Uses the current `/rest/api/3/search/jql` endpoint (POST).
// UNVERIFIED against the live dev site until the §2g live run: the
// endpoint path, parameters, and response shape are per the public
// Atlassian docs, not yet proven on this site. Callers must treat a
// shape mismatch as a fail-closed error, never as empty history.
export interface JqlSearchResult {
  issues: Array<{ key: string; fields: Record<string, unknown> }>;
  total?: number;
}

export async function searchIssuesJql(
  jql: string,
  fields: string[],
  maxResults = 50,
): Promise<JqlSearchResult> {
  const res = (await call('POST', route`/rest/api/3/search/jql`, {
    jql,
    fields,
    maxResults,
  })) as { issues?: unknown; total?: unknown };
  if (!Array.isArray(res.issues)) {
    throw new Error('searchIssuesJql: unexpected response shape (no issues array)');
  }
  const issues = res.issues.map((raw) => {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error('searchIssuesJql: unexpected issue shape');
    }
    const issue = raw as { key?: unknown; fields?: unknown };
    if (typeof issue.key !== 'string' || typeof issue.fields !== 'object' || issue.fields === null) {
      throw new Error('searchIssuesJql: unexpected issue shape (key/fields)');
    }
    return { key: issue.key, fields: issue.fields as Record<string, unknown> };
  });
  return { issues, total: typeof res.total === 'number' ? res.total : undefined };
}

export async function listTransitions(issueKey: string): Promise<unknown> {
  return call('GET', route`/rest/api/3/issue/${issueKey}/transitions`);
}

export async function doTransition(issueKey: string, transitionId: string): Promise<unknown> {
  return call(
    'POST',
    route`/rest/api/3/issue/${issueKey}/transitions`,
    { transition: { id: transitionId } },
  );
}

export async function createIssue(projectKey: string, summary: string): Promise<unknown> {
  return call('POST', route`/rest/api/3/issue`, {
    fields: {
      project: { key: projectKey },
      summary,
      issuetype: { name: 'Task' },
    },
  });
}

export async function createTeamProject(key: string, name: string): Promise<unknown> {
  return call('POST', route`/rest/api/3/project`, {
    key,
    name,
    projectTypeKey: 'software',
    projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban',
  });
}

export async function setIssueField(
  issueKey: string,
  fieldId: string,
  value: unknown,
): Promise<unknown> {
  return call('PUT', route`/rest/api/3/issue/${issueKey}`, {
    fields: { [fieldId]: value },
  });
}
