// P0-ONLY smoke harness, exposed as a webtrigger.
// It exercises the app's asApp() Jira calls and KVS so gates S2–S5 can be
// proven from curl, without a browser. Guarded by a token set via
// `forge variables` (SMOKE_TOKEN, development environment) — the token is
// NEVER committed. This module is REMOVED before submission.
//
// Usage: GET <webtrigger-url>?token=...&check=<name>[&params...]
//   check=ping | projects | create-project | create-issue | issue |
//         changelog | fields | write | transitions | done |
//         trigger-markers | kvs-write | kvs-query | kvs-count
import type { WebTriggerRequest, WebTriggerResponse } from '@forge/api';
import kvs, { Sort } from '@forge/kvs';
import { defaultPolicy } from '../config/policy.default';
import {
  createIssue,
  createTeamProject,
  doTransition,
  getChangelog,
  getIssue,
  listFields,
  listProjects,
  listTransitions,
  setIssueField,
} from '../adapters/jira/client';
import { listForecastsByAgent, listSmokeMarkers, saveForecast } from '../adapters/storage/ledger';

type Params = Record<string, string[]>;

function qp(params: Params, name: string): string | undefined {
  const v = params[name];
  return v && v.length > 0 ? v[0] : undefined;
}

function json(statusCode: number, body: unknown): WebTriggerResponse {
  return {
    statusCode,
    body: JSON.stringify(body),
    headers: { 'Content-Type': ['application/json'] },
  };
}

const SCALE = defaultPolicy.category.scale as unknown as number[];

async function discoverEstimateField(
  issueKey: string,
): Promise<{ id: string; name: string; value: unknown } | null> {
  const issue = await getIssue(issueKey);
  const res = (await listFields('Story Point')) as {
    values?: Array<{ id: string; name: string }>;
  };
  for (const f of res.values ?? []) {
    if (Object.prototype.hasOwnProperty.call(issue.fields, f.id)) {
      return { id: f.id, name: f.name, value: issue.fields[f.id] };
    }
  }
  return null;
}

export async function smoke(req: WebTriggerRequest): Promise<WebTriggerResponse> {
  const params = (req.queryParameters ?? {}) as Params;
  const token = qp(params, 'token');
  if (!process.env.SMOKE_TOKEN || token !== process.env.SMOKE_TOKEN) {
    return json(403, { ok: false, error: 'forbidden' });
  }
  const check = qp(params, 'check') ?? 'ping';
  try {
    switch (check) {
      case 'ping':
        return json(200, { ok: true, app: 'earned', now: new Date().toISOString() });

      case 'projects': {
        const res = (await listProjects()) as {
          values?: Array<{ key: string; name: string; projectTypeKey: string }>;
        };
        return json(200, {
          ok: true,
          projects: (res.values ?? []).map((p) => ({
            key: p.key,
            name: p.name,
            projectTypeKey: p.projectTypeKey,
          })),
        });
      }

      case 'create-project': {
        const key = qp(params, 'key');
        const name = qp(params, 'name');
        if (!key || !name) return json(400, { ok: false, error: 'key and name required' });
        const created = await createTeamProject(key, name);
        return json(200, { ok: true, created });
      }

      case 'create-issue': {
        const projectKey = qp(params, 'projectKey');
        const summary = qp(params, 'summary') ?? 'EARNED smoke test issue';
        if (!projectKey) return json(400, { ok: false, error: 'projectKey required' });
        const created = (await createIssue(projectKey, summary)) as { key: string };
        return json(200, { ok: true, key: created.key });
      }

      case 'issue': {
        const issueKey = qp(params, 'issueKey');
        if (!issueKey) return json(400, { ok: false, error: 'issueKey required' });
        const issue = await getIssue(issueKey);
        const fields = issue.fields as Record<string, unknown>;
        const status = (fields.status as { name?: string })?.name;
        const estimateField = await discoverEstimateField(issueKey);
        return json(200, {
          ok: true,
          key: issue.key,
          summary: fields.summary,
          status,
          estimateField,
        });
      }

      case 'changelog': {
        const issueKey = qp(params, 'issueKey');
        if (!issueKey) return json(400, { ok: false, error: 'issueKey required' });
        const res = (await getChangelog(issueKey)) as {
          values?: Array<{
            created: string;
            author?: { displayName?: string; accountId?: string };
            items?: Array<{ field: string; fromString?: string; toString?: string }>;
          }>;
        };
        return json(200, {
          ok: true,
          items: (res.values ?? []).map((c) => ({
            created: c.created,
            author: c.author?.displayName,
            authorAccountId: c.author?.accountId,
            items: (c.items ?? []).map((i) => ({
              field: i.field,
              from: i.fromString ?? null,
              to: i.toString ?? null,
            })),
          })),
        });
      }

      case 'fields': {
        const res = (await listFields('Story Point')) as {
          values?: Array<{ id: string; name: string; custom?: boolean }>;
        };
        return json(200, {
          ok: true,
          fields: (res.values ?? []).map((f) => ({ id: f.id, name: f.name, custom: f.custom })),
        });
      }

      case 'write': {
        const issueKey = qp(params, 'issueKey');
        const points = Number(qp(params, 'points'));
        if (!issueKey || !Number.isFinite(points)) {
          return json(400, { ok: false, error: 'issueKey and numeric points required' });
        }
        const field = await discoverEstimateField(issueKey);
        if (!field) return json(200, { ok: false, error: 'no Story Point field on this issue' });
        await setIssueField(issueKey, field.id, points);
        const after = await getIssue(issueKey);
        const confirmed = (after.fields as Record<string, unknown>)[field.id];
        const changelog = (await getChangelog(issueKey)) as {
          values?: Array<{
            author?: { displayName?: string; accountId?: string };
            items?: Array<{ field: string; toString?: string }>;
          }>;
        };
        const change = (changelog.values ?? []).find((c) =>
          (c.items ?? []).some((i) => i.field === field.name || i.field === field.id),
        );
        return json(200, {
          ok: true,
          fieldId: field.id,
          fieldName: field.name,
          written: points,
          confirmed,
          changeAuthor: change?.author?.displayName ?? null,
          changeAuthorAccountId: change?.author?.accountId ?? null,
        });
      }

      case 'transitions': {
        const issueKey = qp(params, 'issueKey');
        if (!issueKey) return json(400, { ok: false, error: 'issueKey required' });
        const res = (await listTransitions(issueKey)) as {
          transitions?: Array<{
            id: string;
            name: string;
            to?: { name?: string; statusCategory?: { key?: string } };
          }>;
        };
        return json(200, {
          ok: true,
          transitions: (res.transitions ?? []).map((t) => ({
            id: t.id,
            name: t.name,
            to: t.to?.name,
            toCategory: t.to?.statusCategory?.key,
          })),
        });
      }

      case 'done': {
        const issueKey = qp(params, 'issueKey');
        if (!issueKey) return json(400, { ok: false, error: 'issueKey required' });
        const res = (await listTransitions(issueKey)) as {
          transitions?: Array<{
            id: string;
            name: string;
            to?: { name?: string; statusCategory?: { key?: string } };
          }>;
        };
        const done = (res.transitions ?? []).find((t) => t.to?.statusCategory?.key === 'done');
        if (!done) {
          return json(200, {
            ok: false,
            error: 'no transition to a Done-category status',
            transitions: res.transitions,
          });
        }
        await doTransition(issueKey, done.id);
        return json(200, { ok: true, transitionedVia: done.name, to: done.to?.name });
      }

      case 'trigger-markers': {
        const issueKey = qp(params, 'issueKey');
        const markers = await listSmokeMarkers('trigger', 100);
        const filtered = issueKey ? markers.filter((m) => m.ref === issueKey) : markers;
        return json(200, { ok: true, markers: filtered });
      }

      case 'kvs-write': {
        const rows = Number(qp(params, 'rows') ?? '100');
        const offset = Number(qp(params, 'offset') ?? '0');
        const agent = qp(params, 'agent') ?? 's5-agent';
        const t0 = Date.now();
        for (let i = 0; i < rows; i++) {
          const n = offset + i;
          await saveForecast(`s5-${agent}-${n}`, {
            agentLabel: agent,
            issueKey: `S5-${n}`,
            points: SCALE[n % SCALE.length],
            confidence: 0.6 + ((n % 30) / 100),
            status: 'PENDING',
            created: Date.now() + n,
          });
        }
        return json(200, { ok: true, written: rows, offset, ms: Date.now() - t0 });
      }

      case 'kvs-query': {
        const agent = qp(params, 'agent') ?? 's5-agent';
        const limit = Number(qp(params, 'limit') ?? '100');
        const t0 = Date.now();
        const rows = await listForecastsByAgent(agent, limit);
        return json(200, {
          ok: true,
          count: rows.length,
          ms: Date.now() - t0,
          sampleKeys: rows.slice(0, 3).map((r) => r.issueKey),
        });
      }

      case 'kvs-count': {
        const agent = qp(params, 'agent') ?? 's5-agent';
        let count = 0;
        let cursor: string | undefined;
        const t0 = Date.now();
        do {
          let q = kvs
            .entity('forecast')
            .query()
            .index('by-agent', { partition: [agent] })
            .sort(Sort.ASC)
            .limit(100);
          if (cursor) q = q.cursor(cursor);
          const page = await q.getMany();
          count += page.results.length;
          cursor = page.nextCursor;
        } while (cursor && count < 5000);
        return json(200, { ok: true, count, ms: Date.now() - t0 });
      }

      default:
        return json(400, { ok: false, error: `unknown check: ${check}` });
    }
  } catch (e) {
    return json(200, { ok: false, error: (e as Error).message.slice(0, 1000) });
  }
}
